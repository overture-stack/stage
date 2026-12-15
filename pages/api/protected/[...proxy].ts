import type { NextApiRequest, NextApiResponse } from 'next';
import httpProxy from 'http-proxy';
import { Readable } from 'stream';

import { getConfig } from '@/global/config';
import {
	answerSessionEnded,
	failProxyResponse,
	getProxyAuthorization,
	isFromPublicOrigin,
	logProxyEvent,
	readRequestBody,
	relayProxyResponse,
	upstreamRequestHeaders,
} from '@/global/utils/protectedProxyAuth';
import { getManagementAuthorization } from '@/global/utils/managementAuthorization';
import { buildProxyRoutes, findProxyRoute, isMethodAllowed } from '@/global/utils/proxyRoutes';
import { removeFromPath, SSLSecured } from '@/global/utils/proxyUtils';

// Matches the limit Next.js puts on request bodies it parses itself.
const REQUEST_BODY_LIMIT_BYTES = 1024 * 1024;

const resends = new WeakMap<object, (authorization: string) => void>();
const challengeRelays = new WeakSet<object>();

const proxy = httpProxy.createProxyServer();
proxy.on('proxyRes', (proxyResponse, req, res) => {
	relayProxyResponse(proxyResponse, req as NextApiRequest, res as NextApiResponse, resends.get(req), {
		relayBearerChallenge: challengeRelays.has(req),
	}).catch((error) => failProxyResponse(res as NextApiResponse, error, 'proxy.relay_failed'));
});

// The body is read raw rather than parsed, so it reaches the upstream byte for byte, and can be sent again after
// a renewal.
export const config = {
	api: {
		bodyParser: false,
		// http-proxy writes the response after the handler returns.
		externalResolver: true,
	},
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
	// Configuration is read here, per request, never at import, so no setting is frozen into module state.
	const { NEXT_PUBLIC_ARRANGER_API, NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED, NEXTAUTH_PUBLIC_URL, USHER_MANAGEMENT_API_URL } =
		getConfig();
	const routes = buildProxyRoutes({
		arrangerApi: NEXT_PUBLIC_ARRANGER_API,
		isManagementOn: NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED,
		usherManagementApi: USHER_MANAGEMENT_API_URL,
	});
	const route = findProxyRoute(req.url, routes);
	if (!route) {
		return res.status(404).end();
	}
	const operation = route.checkOperation?.(removeFromPath(req.url ?? '', route.prefix), req.method);
	if (operation?.allowed === false && operation.status === 404) {
		return res.status(404).end();
	}
	const allowedMethods = operation?.allowed === false ? operation.methods : route.methods;
	if (operation?.allowed === false || !isMethodAllowed(route, req.method)) {
		res.setHeader('Allow', allowedMethods?.join(', ') ?? '');
		return res.status(405).json({ error: 'method_not_allowed' });
	}
	if (!isFromPublicOrigin(req.method, req.headers, NEXTAUTH_PUBLIC_URL)) {
		logProxyEvent({
			event: 'proxy.origin_refused',
			outcome: 'refused',
			reason: NEXTAUTH_PUBLIC_URL ? 'origin_mismatch' : 'public_url_missing',
		});
		return res.status(403).json({ error: 'origin_not_allowed' });
	}
	const path = removeFromPath(req.url ?? '', route.prefix);
	const target = route.target;
	req.url = path;

	const proxyAuthorization =
		route.credential === 'management'
			? await getManagementAuthorization(req, res)
			: await getProxyAuthorization(req, res);
	if (proxyAuthorization.status === 'refused') {
		return answerSessionEnded(res);
	}
	if (proxyAuthorization.status === 'signInRequired') {
		return res.status(401).json({ error: 'management_sign_in_required' });
	}
	if (proxyAuthorization.status === 'unavailable') {
		return res.status(503).json({ error: 'identity_provider_unavailable' });
	}

	const body = await readRequestBody(req, REQUEST_BODY_LIMIT_BYTES).catch((error) => {
		failProxyResponse(res, error, 'proxy.request_unreadable');
		return null;
	});
	if (body === null) {
		return;
	}
	if (body === undefined) {
		return res.status(413).json({ error: 'request_too_large' });
	}

	console.info(`protected proxy - proxing to target:${target} path:${path}`);

	const send = (authorization: string | undefined): void => {
		req.headers = upstreamRequestHeaders(req.headers, authorization);
		proxy.web(
			req,
			res,
			{
				buffer: Readable.from(body.length > 0 ? [body] : []),
				changeOrigin: true,
				secure: SSLSecured,
				selfHandleResponse: true,
				target,
			},
			(error) => failProxyResponse(res, error, 'proxy.upstream_unreachable'),
		);
	};
	if (route.resend === 'safe') {
		resends.set(req, send);
	}
	if (route.relayBearerChallenge) {
		challengeRelays.add(req);
	}
	send(proxyAuthorization.authorization);
}
