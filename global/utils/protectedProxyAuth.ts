import type { IncomingHttpHeaders, IncomingMessage } from 'http';
import type { NextApiRequest, NextApiResponse } from 'next';
import { getServerSession } from 'next-auth/next';
import { pipeline } from 'stream';

import { AUTH_PROVIDER, SESSION_ENDED, SESSION_ENDED_HEADER } from '@/global/utils/constants';

import { getAuthOptions, getRequestKeycloakAuth, requestForcedRenewal } from './authOptions';

/**
 * Whether the protected proxy forwards a request, and with which `Authorization` header if any; refuses it; or
 * cannot decide because Keycloak is unavailable to renew an expired access token.
 */
export type ProxyAuthorization =
	| { authorization?: string; status: 'forward' }
	| { status: 'refused' }
	| { status: 'unavailable' };

const bearer = (accessToken: string): ProxyAuthorization => ({
	authorization: `Bearer ${accessToken}`, // the person's own credential, sent upstream as the Authorization header
	status: 'forward', // the upstream, not Stage, decides what this token may see
});

const keycloakForwardedTokens = new WeakMap<object, string>();

const resentRequests = new WeakSet<object>();

const keycloakAuthorization = (req: NextApiRequest): ProxyAuthorization => {
	const keycloakAuth = getRequestKeycloakAuth(req);
	if (keycloakAuth?.status === 'current') {
		keycloakForwardedTokens.set(req, keycloakAuth.accessToken);
		return bearer(keycloakAuth.accessToken);
	}
	return keycloakAuth?.status === 'unavailable' ? { status: 'unavailable' } : { status: 'refused' };
};

/**
 * Reads the request's session, renewing it if due, and decides what the protected proxy forwards. A Keycloak
 * session is forwarded only with its current access token, never as anonymous: an ended session, or one whose
 * token cannot be found, is refused. Requests without a session are forwarded without credentials.
 */
export const getProxyAuthorization = async (req: NextApiRequest, res: NextApiResponse): Promise<ProxyAuthorization> => {
	const session: any = await getServerSession(req, res, getAuthOptions(req));
	if (session?.error === SESSION_ENDED) {
		return { status: 'refused' };
	}
	if (session?.account?.provider === AUTH_PROVIDER.KEYCLOAK) {
		return keycloakAuthorization(req);
	}

	return { status: 'forward' };
};

/**
 * The headers sent upstream for a page's request: the page's own, without its cookies or any authorization it
 * sent, plus `authorization` when Stage forwards a credential. Incoming header names are lowercase, so removing
 * the page's `authorization` matters: a capitalized `Authorization` set beside it would not replace it.
 */
export const upstreamRequestHeaders = (
	headers: IncomingHttpHeaders,
	authorization: string | undefined,
): IncomingHttpHeaders => {
	const kept = Object.fromEntries(
		Object.entries(headers).filter(([name]) => !['authorization', 'cookie'].includes(name.toLowerCase())),
	);
	return authorization ? { ...kept, authorization } : kept;
};

const originOf = (url: string): string | undefined => {
	try {
		return new URL(url).origin;
	} catch {
		return undefined;
	}
};

const hasBody = (headers: IncomingHttpHeaders): boolean =>
	headers['transfer-encoding'] !== undefined || Number(headers['content-length'] ?? 0) > 0;

/**
 * Whether a request may go through the protected proxy as far as its origin is concerned. A request with a body,
 * or any method other than GET and HEAD, must carry an `Origin` equal to the origin of Stage's public URL, so
 * another site cannot have a signed-in person's browser make it. Without a readable public URL, no such request
 * passes.
 */
export const isFromPublicOrigin = (
	method: string | undefined,
	headers: IncomingHttpHeaders,
	publicUrl: string,
): boolean => {
	const needsCheck = !['GET', 'HEAD'].includes(method ?? '') || hasBody(headers);
	if (!needsCheck) {
		return true;
	}
	const publicOrigin = originOf(publicUrl);
	return publicOrigin !== undefined && headers.origin === publicOrigin;
};

/**
 * Reads a request body whole, so the request can be sent upstream a second time. Resolves to undefined when the
 * body is larger than `limitBytes`, having read it to the end so the connection can still carry an answer.
 */
export const readRequestBody = async (
	body: AsyncIterable<Buffer | string>,
	limitBytes: number,
): Promise<Buffer | undefined> => {
	const chunks: Buffer[] = [];
	const size = { bytes: 0 };
	for await (const chunk of body) {
		const buffer = Buffer.from(chunk);
		size.bytes += buffer.length;
		if (size.bytes <= limitBytes) {
			chunks.push(buffer);
		}
	}
	return size.bytes <= limitBytes ? Buffer.concat(chunks) : undefined;
};

/** Logs one protected-proxy event to the server log as structured JSON, with a timestamp. */
export const logProxyEvent = (fields: { event: string; outcome: string; reason: string }): void => {
	console.error(JSON.stringify({ ...fields, timestamp: new Date().toISOString() }));
};

const describeError = (error: unknown): string =>
	typeof (error as { code?: unknown })?.code === 'string'
		? (error as { code: string }).code
		: error instanceof Error
			? error.message
			: String(error);

/**
 * Ends the page's response after a proxy failure: a fixed 502 when nothing has been sent yet, otherwise the
 * connection is closed. The failure's detail goes to the server log only.
 */
export const failProxyResponse = (res: NextApiResponse, error: unknown, event: string): void => {
	logProxyEvent({ event, outcome: 'failure', reason: describeError(error) });
	if (res.headersSent) {
		res.destroy();
	} else {
		// Upstream headers already copied would contradict the 502; the session cookie must still reach the browser.
		res
			.getHeaderNames()
			.filter((name) => name.toLowerCase() !== 'set-cookie')
			.forEach((name) => res.removeHeader(name));
		res.status(502).json({ error: 'upstream_failed' });
	}
};

/** Answers that the session has ended, marked so the page can tell this answer from any upstream's. */
export const answerSessionEnded = (res: NextApiResponse): void => {
	res.setHeader(SESSION_ENDED_HEADER, 'ended');
	res.status(401).json({ error: 'session_ended' });
};

// Connection-level headers belong to the hop between the proxy and the upstream. Cookies and authentication
// challenges are withheld because Stage's own session is the page's credential: an upstream cookie could replace
// it, and a challenge could make the browser prompt for a password on Stage's origin. Cross-origin policy is
// Stage's own to set, so an upstream's Access-Control-* headers are withheld too.
const WITHHELD_HEADERS = [
	'connection',
	'keep-alive',
	'proxy-authenticate',
	'proxy-authorization',
	'set-cookie',
	'te',
	'trailer',
	'transfer-encoding',
	'upgrade',
	'www-authenticate',
	SESSION_ENDED_HEADER,
];

// A Bearer challenge, which no browser answers with a sign-in prompt of its own, unlike a Basic or Digest one.
const isBearerChallenge = (value: string | string[] | undefined): boolean =>
	typeof value === 'string' && /^bearer(\s|$)/i.test(value.trim());

/**
 * Whether an upstream answer is a step-up refusal: a 401 whose Bearer challenge carries RFC 9470's
 * `insufficient_user_authentication`. Renewing the session cannot answer it, since a renewed token keeps the
 * level the person signed in at.
 */
export const isStepUpRefusal = (statusCode: number | undefined, headers: IncomingHttpHeaders): boolean =>
	statusCode === 401 &&
	isBearerChallenge(headers['www-authenticate']) &&
	/error\s*=\s*"?insufficient_user_authentication"?/i.test(String(headers['www-authenticate']));

const relayableHeaders = (
	headers: IncomingHttpHeaders,
	relayBearerChallenge: boolean,
): Array<[string, string | string[]]> => {
	const namedByConnection = String(headers.connection ?? '')
		.split(',')
		.map((name) => name.trim().toLowerCase())
		.filter((name) => name.length > 0);
	const withheld = new Set([...WITHHELD_HEADERS, ...namedByConnection]);
	if (relayBearerChallenge && isBearerChallenge(headers['www-authenticate'])) {
		withheld.delete('www-authenticate');
	}
	return Object.entries(headers).filter(
		(entry): entry is [string, string | string[]] =>
			entry[1] !== undefined && // a header with no value has nothing to relay, and setHeader rejects undefined
			!withheld.has(entry[0].toLowerCase()) && // listed above, or named by the upstream's own Connection header
			!entry[0].toLowerCase().startsWith('access-control-'), // cross-origin policy is Stage's own to set
	);
};

const renewAfterRejection = async (req: NextApiRequest, res: NextApiResponse): Promise<boolean> => {
	requestForcedRenewal(req);
	const session: any = await getServerSession(req, res, getAuthOptions(req)).catch(() => null);
	return session?.error === SESSION_ENDED;
};

const renewedAuthorization = (req: NextApiRequest, sentAccessToken: string | undefined): string | undefined => {
	const keycloakAuth = getRequestKeycloakAuth(req);
	return keycloakAuth?.status === 'current' && keycloakAuth.accessToken !== sentAccessToken
		? `Bearer ${keycloakAuth.accessToken}`
		: undefined;
};

/**
 * Relays an upstream response to the page, without connection-level headers, cookies or authentication
 * challenges; with `relayBearerChallenge`, an upstream Bearer challenge reaches the page. When the upstream
 * answers 401 to a request sent with a Keycloak access token, the session is renewed first, so Keycloak decides
 * at once whether it goes on. If Keycloak has ended it, the page gets the proxy's own 401 `session_ended` instead
 * of the upstream's answer. If the renewal gave a new access token, the request is sent once more with it through
 * `resend`, and whatever the upstream answers that time is relayed. A step-up refusal is relayed at once, since no
 * renewal can answer it.
 */
export const relayProxyResponse = async (
	proxyResponse: IncomingMessage,
	req: NextApiRequest,
	res: NextApiResponse,
	resend?: (authorization: string) => void,
	{ relayBearerChallenge = false }: { relayBearerChallenge?: boolean } = {},
): Promise<void> => {
	const sentAccessToken = keycloakForwardedTokens.get(req);
	const isUpstreamRejection =
		proxyResponse.statusCode === 401 &&
		sentAccessToken !== undefined &&
		!resentRequests.has(req) &&
		!isStepUpRefusal(proxyResponse.statusCode, proxyResponse.headers);
	const hasSessionEnded = isUpstreamRejection && (await renewAfterRejection(req, res));
	if (hasSessionEnded) {
		proxyResponse.resume();
		answerSessionEnded(res);
		return;
	}
	const authorization = isUpstreamRejection ? renewedAuthorization(req, sentAccessToken) : undefined;
	if (authorization && resend) {
		proxyResponse.resume();
		resentRequests.add(req);
		resend(authorization);
		return;
	}

	res.statusCode = proxyResponse.statusCode ?? 502;
	relayableHeaders(proxyResponse.headers, relayBearerChallenge).forEach(([name, value]) => res.setHeader(name, value));
	pipeline(proxyResponse, res, (error) => {
		if (error) {
			logProxyEvent({ event: 'proxy.relay_interrupted', outcome: 'failure', reason: describeError(error) });
		}
	});
};
