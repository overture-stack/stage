import { getServerSession } from 'next-auth/next';
import { PassThrough, Readable } from 'stream';

import { SESSION_ENDED } from './constants';
import { requestKeycloakTokens } from './keycloakUtils';
import {
	failProxyResponse,
	getProxyAuthorization,
	isFromPublicOrigin,
	isStepUpRefusal,
	readRequestBody,
	relayProxyResponse,
	upstreamRequestHeaders,
} from './protectedProxyAuth';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('./keycloakUtils', () => ({
	endKeycloakSession: jest.fn(),
	requestKeycloakTokens: jest.fn(),
}));

const mockedGetServerSession = getServerSession as jest.MockedFunction<typeof getServerSession>;
const mockedRequestTokens = requestKeycloakTokens as jest.MockedFunction<typeof requestKeycloakTokens>;

const nowSeconds = () => Math.floor(Date.now() / 1000);

// Reads the session the way NextAuth does: the jwt callback first, then the session callback.
const sessionReadFrom = (token: unknown) =>
	(async (_req: unknown, _res: unknown, options: any) => {
		const current = await options.callbacks.jwt({ token });
		return options.callbacks.session({ session: { expires: '', user: {} }, token: current });
	}) as any;

const keycloakToken = (refreshToken: string, expiresIn: number) => ({
	account: {
		access_token: 'access-current',
		expires_at: nowSeconds() + expiresIn,
		provider: 'keycloak',
		refresh_token: refreshToken,
	},
	profile: {},
	sub: 'user-1',
});

const request = () => ({ cookies: {}, headers: {} }) as any;
const response = () => ({}) as any;

beforeEach(() => {
	jest.clearAllMocks();
});

afterEach(() => {
	jest.restoreAllMocks();
});

describe('getProxyAuthorization', () => {
	it("forwards a current Keycloak session's access token as a bearer token", async () => {
		mockedGetServerSession.mockImplementation(sessionReadFrom(keycloakToken('refresh-proxy-1', 300)));

		const result = await getProxyAuthorization(request(), response());

		expect(result).toEqual({ authorization: 'Bearer access-current', status: 'forward' });
	});

	it('forwards the access token renewed while handling this request', async () => {
		mockedRequestTokens.mockResolvedValue({ ok: true, tokens: { access_token: 'access-renewed', expires_in: 300 } });
		mockedGetServerSession.mockImplementation(sessionReadFrom(keycloakToken('refresh-proxy-2', 30)));

		const result = await getProxyAuthorization(request(), response());

		expect(result).toEqual({ authorization: 'Bearer access-renewed', status: 'forward' });
	});

	it('refuses a request whose session has ended, so nothing is forwarded', async () => {
		mockedGetServerSession.mockImplementation(
			sessionReadFrom({ account: { provider: 'keycloak' }, error: SESSION_ENDED, profile: {}, sub: 'user-1' }),
		);

		const result = await getProxyAuthorization(request(), response());

		expect(result).toEqual({ status: 'refused' });
	});

	it('refuses a request whose session ends because Keycloak refuses the renewal during this request', async () => {
		mockedRequestTokens.mockResolvedValue({ ok: false, outcome: 'refused', reason: 'invalid_grant' });
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		mockedGetServerSession.mockImplementation(sessionReadFrom(keycloakToken('refresh-proxy-3', 30)));

		const result = await getProxyAuthorization(request(), response());

		expect(result).toEqual({ status: 'refused' });
	});

	it('forwards the existing access token while Keycloak is unavailable and the token has not expired', async () => {
		mockedRequestTokens.mockResolvedValue({ ok: false, outcome: 'unavailable', reason: 'http_503' });
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		mockedGetServerSession.mockImplementation(sessionReadFrom(keycloakToken('refresh-proxy-4', 30)));

		const result = await getProxyAuthorization(request(), response());

		expect(result).toEqual({ authorization: 'Bearer access-current', status: 'forward' });
	});

	it('answers that Keycloak is unavailable when the access token has expired and cannot be renewed', async () => {
		mockedRequestTokens.mockResolvedValue({ ok: false, outcome: 'unavailable', reason: 'http_503' });
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		mockedGetServerSession.mockImplementation(sessionReadFrom(keycloakToken('refresh-proxy-5', -10)));

		const result = await getProxyAuthorization(request(), response());

		expect(result).toEqual({ status: 'unavailable' });
	});

	it('refuses a Keycloak session whose access token cannot be found for this request', async () => {
		mockedGetServerSession.mockResolvedValue({ account: { provider: 'keycloak' }, expires: '', user: {} } as any);

		const result = await getProxyAuthorization(request(), response());

		expect(result).toEqual({ status: 'refused' });
	});

	it('forwards a request without a session with no authorization, as public data needs no sign-in', async () => {
		mockedGetServerSession.mockResolvedValue(null);

		const result = await getProxyAuthorization(request(), response());

		expect(result).toEqual({ status: 'forward' });
	});

	it('refuses a session left by a sign-in provider Stage no longer offers, forwarding nothing', async () => {
		mockedGetServerSession.mockImplementation(
			sessionReadFrom({ account: { accessToken: 'ego-token', provider: 'ego' }, profile: {}, sub: 'user-1' }),
		);

		const result = await getProxyAuthorization(request(), response());

		expect(result).toEqual({ status: 'refused' });
	});
});

describe('relayProxyResponse', () => {
	const uniqueSubject = (() => {
		const counter = { value: 0 };
		return () => `relay-user-${(counter.value += 1)}`;
	})();

	const keycloakSession = () => ({ ...keycloakToken(`refresh-${uniqueSubject()}`, 300), sub: uniqueSubject() });

	const upstreamResponse = (statusCode: number, headers: Record<string, unknown> = {}, body = 'upstream body') =>
		Object.assign(Readable.from([body]), { headers, statusCode }) as any;

	const pageResponse = () => {
		const headers: Record<string, unknown> = {};
		const res: any = Object.assign(new PassThrough(), {
			getHeader: (name: string) => headers[name.toLowerCase()],
			headers,
			setHeader: (name: string, value: unknown) => {
				headers[name.toLowerCase()] = value;
			},
			statusCode: 200,
		});
		res.status = (code: number) => {
			res.statusCode = code;
			return res;
		};
		res.json = (body: unknown) => {
			res.setHeader('content-type', 'application/json');
			res.end(JSON.stringify(body));
		};
		return res;
	};

	const bodyOf = async (res: PassThrough): Promise<string> => {
		const chunks: Buffer[] = [];
		for await (const chunk of res) {
			chunks.push(Buffer.from(chunk));
		}
		return Buffer.concat(chunks).toString();
	};

	const forwardedWithKeycloak = async () => {
		mockedGetServerSession.mockImplementation(sessionReadFrom(keycloakSession()));
		const req = request();
		const res = pageResponse();
		await getProxyAuthorization(req, res);
		return { req, res };
	};

	it("answers the proxy's own 401 session_ended when the forced renewal after an upstream 401 ends the session", async () => {
		mockedRequestTokens.mockResolvedValue({ ok: false, outcome: 'refused', reason: 'invalid_grant' });
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const { req, res } = await forwardedWithKeycloak();

		await relayProxyResponse(upstreamResponse(401, { 'x-upstream': 'yes' }), req, res);

		expect(res.statusCode).toBe(401);
		expect(res.headers).not.toHaveProperty('x-upstream');
		expect(res.headers['x-stage-session']).toBe('ended');
		expect(JSON.parse(await bodyOf(res))).toEqual({ error: 'session_ended' });
	});

	it('resends the request once with the renewed access token, answering the page nothing yet, when the forced renewal after an upstream 401 succeeds', async () => {
		mockedRequestTokens.mockResolvedValue({ ok: true, tokens: { access_token: 'access-renewed', expires_in: 300 } });
		const { req, res } = await forwardedWithKeycloak();
		const resend = jest.fn();

		await relayProxyResponse(upstreamResponse(401), req, res, resend);

		expect(mockedRequestTokens).toHaveBeenCalledTimes(1);
		expect(resend).toHaveBeenCalledTimes(1);
		expect(resend).toHaveBeenCalledWith('Bearer access-renewed');
		expect(res.statusCode).toBe(200);
		expect(res.writableEnded).toBe(false);
	});

	it("relays the resent request's answer as it comes, renewing no further, when the upstream refuses it again", async () => {
		mockedRequestTokens.mockResolvedValue({ ok: true, tokens: { access_token: 'access-renewed', expires_in: 300 } });
		const { req, res } = await forwardedWithKeycloak();
		const resend = jest.fn();
		await relayProxyResponse(upstreamResponse(401), req, res, resend);

		await relayProxyResponse(upstreamResponse(401, {}, 'refused again'), req, res, resend);

		expect(mockedRequestTokens).toHaveBeenCalledTimes(1);
		expect(resend).toHaveBeenCalledTimes(1);
		expect(res.statusCode).toBe(401);
		expect(await bodyOf(res)).toBe('refused again');
	});

	it("relays the upstream's first 401 after a successful renewal when the route sends requests once only", async () => {
		mockedRequestTokens.mockResolvedValue({ ok: true, tokens: { access_token: 'access-renewed', expires_in: 300 } });
		const { req, res } = await forwardedWithKeycloak();

		await relayProxyResponse(upstreamResponse(401), req, res);

		expect(mockedRequestTokens).toHaveBeenCalledTimes(1);
		expect(res.statusCode).toBe(401);
		expect(await bodyOf(res)).toBe('upstream body');
	});

	it("relays the upstream's 401 unchanged when no renewal happened, as when this person's forced renewal this minute is spent", async () => {
		mockedRequestTokens.mockResolvedValue({ ok: true, tokens: { access_token: 'access-renewed', expires_in: 300 } });
		const session = keycloakSession();
		mockedGetServerSession.mockImplementation(sessionReadFrom(session));
		const firstRequest = request();
		await getProxyAuthorization(firstRequest, pageResponse());
		await relayProxyResponse(upstreamResponse(401), firstRequest, pageResponse(), jest.fn());
		const req = request();
		const res = pageResponse();
		await getProxyAuthorization(req, res);
		const resend = jest.fn();

		await relayProxyResponse(upstreamResponse(401), req, res, resend);

		expect(mockedRequestTokens).toHaveBeenCalledTimes(1);
		expect(resend).not.toHaveBeenCalled();
		expect(res.statusCode).toBe(401);
		expect(await bodyOf(res)).toBe('upstream body');
	});

	it('relays an upstream success without renewing', async () => {
		const { req, res } = await forwardedWithKeycloak();

		await relayProxyResponse(upstreamResponse(200), req, res);

		expect(mockedRequestTokens).not.toHaveBeenCalled();
		expect(res.statusCode).toBe(200);
	});

	it('does not renew for an upstream 401 to a request sent without credentials', async () => {
		mockedGetServerSession.mockResolvedValue(null);
		const req = request();
		const res = pageResponse();
		await getProxyAuthorization(req, res);

		await relayProxyResponse(upstreamResponse(401), req, res);

		expect(mockedGetServerSession).toHaveBeenCalledTimes(1);
		expect(res.statusCode).toBe(401);
	});

	it('relays the upstream status, headers and body', async () => {
		mockedGetServerSession.mockResolvedValue(null);
		const req = request();
		const res = pageResponse();
		await getProxyAuthorization(req, res);

		await relayProxyResponse(upstreamResponse(201, { 'content-type': 'application/json' }, '{"id":1}'), req, res);

		expect(res.statusCode).toBe(201);
		expect(res.headers).toEqual({ 'content-type': 'application/json' });
		expect(await bodyOf(res)).toBe('{"id":1}');
	});

	it("relays none of the upstream's cookies, authentication challenges, cross-origin policy or connection-level headers", async () => {
		mockedGetServerSession.mockResolvedValue(null);
		const req = request();
		const res = pageResponse();
		await getProxyAuthorization(req, res);

		await relayProxyResponse(
			upstreamResponse(200, {
				connection: 'keep-alive, x-hop',
				'content-type': 'text/plain',
				'keep-alive': 'timeout=5',
				'proxy-authenticate': 'Basic',
				'set-cookie': ['upstream=1'],
				trailer: 'x-checksum',
				'transfer-encoding': 'chunked',
				upgrade: 'h2c',
				'www-authenticate': 'Basic realm="upstream"',
				'x-hop': 'only-for-this-connection',
				'x-stage-session': 'ended',
				'access-control-allow-credentials': 'true',
				'access-control-allow-origin': '*',
			}),
			req,
			res,
		);

		expect(res.headers).toEqual({ 'content-type': 'text/plain' });
	});

	it('withholds a Bearer challenge on a route that does not relay challenges', async () => {
		mockedGetServerSession.mockResolvedValue(null);
		const req = request();
		const res = pageResponse();
		await getProxyAuthorization(req, res);

		await relayProxyResponse(upstreamResponse(401, { 'www-authenticate': 'Bearer error="invalid_token"' }), req, res);

		expect(res.headers).not.toHaveProperty('www-authenticate');
	});

	it('relays a Bearer challenge, and only a Bearer one, on a route that relays challenges', async () => {
		mockedGetServerSession.mockResolvedValue(null);
		const bearerReq = request();
		const bearerRes = pageResponse();
		const basicReq = request();
		const basicRes = pageResponse();
		await getProxyAuthorization(bearerReq, bearerRes);
		await getProxyAuthorization(basicReq, basicRes);

		await relayProxyResponse(
			upstreamResponse(401, { 'www-authenticate': 'Bearer error="invalid_token"' }),
			bearerReq,
			bearerRes,
			undefined,
			{ relayBearerChallenge: true },
		);
		await relayProxyResponse(
			upstreamResponse(401, { 'www-authenticate': 'Basic realm="upstream"' }),
			basicReq,
			basicRes,
			undefined,
			{ relayBearerChallenge: true },
		);

		expect(bearerRes.headers['www-authenticate']).toBe('Bearer error="invalid_token"');
		expect(basicRes.headers).not.toHaveProperty('www-authenticate');
	});

	it('relays a step-up refusal at once, with its challenge, renewing nothing and resending nothing', async () => {
		const challenge = 'Bearer error="insufficient_user_authentication", acr_values="confirmation", max_age=300';
		const { req, res } = await forwardedWithKeycloak();
		const resend = jest.fn();

		await relayProxyResponse(upstreamResponse(401, { 'www-authenticate': challenge }), req, res, resend, {
			relayBearerChallenge: true,
		});

		expect(mockedRequestTokens).not.toHaveBeenCalled();
		expect(resend).not.toHaveBeenCalled();
		expect(res.statusCode).toBe(401);
		expect(res.headers['www-authenticate']).toBe(challenge);
	});

	it('still renews after a 401 whose challenge is not a step-up refusal', async () => {
		mockedRequestTokens.mockResolvedValue({ ok: true, tokens: { access_token: 'access-renewed', expires_in: 300 } });
		const { req, res } = await forwardedWithKeycloak();

		await relayProxyResponse(
			upstreamResponse(401, { 'www-authenticate': 'Bearer error="invalid_token"' }),
			req,
			res,
			undefined,
			{ relayBearerChallenge: true },
		);

		expect(mockedRequestTokens).toHaveBeenCalledTimes(1);
		expect(res.statusCode).toBe(401);
	});

	it('closes the page response when the upstream fails partway through its body', async () => {
		mockedGetServerSession.mockResolvedValue(null);
		const errorLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const req = request();
		const res = pageResponse();
		await getProxyAuthorization(req, res);
		const failing = Object.assign(
			new Readable({
				read() {
					this.push('partial');
					this.destroy(new Error('socket hang up'));
				},
			}),
			{ headers: {}, statusCode: 200 },
		) as any;

		await relayProxyResponse(failing, req, res);
		await new Promise((resolve) => res.on('close', resolve));

		expect(res.destroyed).toBe(true);
		expect(errorLog.mock.calls.map(([line]) => JSON.parse(line))).toContainEqual(
			expect.objectContaining({ event: 'proxy.relay_interrupted', outcome: 'failure' }),
		);
	});
});

describe('upstreamRequestHeaders', () => {
	it("sends the session's access token as the only authorization, replacing one the page sent", () => {
		const headers = upstreamRequestHeaders({ authorization: 'Bearer page-token' }, 'Bearer access-current');

		expect(Object.entries(headers).filter(([name]) => name.toLowerCase() === 'authorization')).toEqual([
			['authorization', 'Bearer access-current'],
		]);
	});

	it('sends no authorization for a request without a session, even when the page sent one', () => {
		const headers = upstreamRequestHeaders({ authorization: 'Bearer page-token' }, undefined);

		expect(Object.keys(headers).map((name) => name.toLowerCase())).not.toContain('authorization');
	});

	it("sends none of the page's cookies upstream", () => {
		const headers = upstreamRequestHeaders({ cookie: 'next-auth.session-token=abc' }, 'Bearer access-current');

		expect(headers).not.toHaveProperty('cookie');
	});

	it("keeps the page's other headers", () => {
		const headers = upstreamRequestHeaders(
			{ accept: 'application/json', 'content-type': 'application/json' },
			'Bearer access-current',
		);

		expect(headers).toEqual({
			accept: 'application/json',
			authorization: 'Bearer access-current',
			'content-type': 'application/json',
		});
	});
});

describe('isFromPublicOrigin', () => {
	const publicUrl = 'https://stage.example/api/auth';

	it('accepts a GET without a body, whatever its Origin', () => {
		expect(isFromPublicOrigin('GET', {}, publicUrl)).toBe(true);
		expect(isFromPublicOrigin('GET', { origin: 'https://elsewhere.example' }, publicUrl)).toBe(true);
	});

	it("accepts a POST from Stage's public origin, whatever path the public URL carries", () => {
		expect(isFromPublicOrigin('POST', { origin: 'https://stage.example' }, publicUrl)).toBe(true);
	});

	it('refuses a POST from another origin', () => {
		expect(isFromPublicOrigin('POST', { origin: 'https://elsewhere.example' }, publicUrl)).toBe(false);
	});

	it('refuses a POST whose origin differs only in scheme or port', () => {
		expect(isFromPublicOrigin('POST', { origin: 'http://stage.example' }, publicUrl)).toBe(false);
		expect(isFromPublicOrigin('POST', { origin: 'https://stage.example:8443' }, publicUrl)).toBe(false);
	});

	it('refuses a POST with no Origin, or an Origin of null', () => {
		expect(isFromPublicOrigin('POST', {}, publicUrl)).toBe(false);
		expect(isFromPublicOrigin('POST', { origin: 'null' }, publicUrl)).toBe(false);
	});

	it('refuses a DELETE from another origin, though it has no body', () => {
		expect(isFromPublicOrigin('DELETE', { origin: 'https://elsewhere.example' }, publicUrl)).toBe(false);
	});

	it('refuses a GET carrying a body from another origin', () => {
		expect(
			isFromPublicOrigin('GET', { 'content-length': '12', origin: 'https://elsewhere.example' }, publicUrl),
		).toBe(false);
		expect(isFromPublicOrigin('GET', { 'transfer-encoding': 'chunked' }, publicUrl)).toBe(false);
	});

	it("refuses every request needing the check when Stage's public URL is unknown or unreadable", () => {
		expect(isFromPublicOrigin('POST', { origin: 'https://stage.example' }, '')).toBe(false);
		expect(isFromPublicOrigin('POST', { origin: 'https://stage.example' }, 'not a url')).toBe(false);
	});
});

describe('readRequestBody', () => {
	it('returns the whole body when it fits within the limit', async () => {
		const body = await readRequestBody(Readable.from([Buffer.from('{"query":'), Buffer.from('"{}"}')]), 64);

		expect(body?.toString()).toBe('{"query":"{}"}');
	});

	it('returns an empty body for a request that sends none', async () => {
		const body = await readRequestBody(Readable.from([]), 64);

		expect(body?.length).toBe(0);
	});

	it('returns nothing for a body larger than the limit, after reading it to the end', async () => {
		const stream = Readable.from([Buffer.alloc(40), Buffer.alloc(40)]);

		const body = await readRequestBody(stream, 64);

		expect(body).toBeUndefined();
		expect(stream.readableEnded).toBe(true);
	});
});

describe('failProxyResponse', () => {
	const failingResponse = (headersSent: boolean, headers: Record<string, unknown> = {}) => {
		const res: any = {
			destroy: jest.fn(),
			getHeaderNames: () => Object.keys(headers),
			headers,
			headersSent,
			removeHeader: (name: string) => {
				delete headers[name];
			},
		};
		res.status = jest.fn(() => res);
		res.json = jest.fn();
		return res;
	};

	it("drops upstream headers already set, keeping Stage's session cookie, before answering 502", () => {
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const res = failingResponse(false, {
			'content-length': '512',
			'content-type': 'text/html',
			'set-cookie': ['next-auth.session-token=renewed'],
		});

		failProxyResponse(res, new Error('failed while copying headers'), 'proxy.relay_failed');

		expect(res.headers).toEqual({ 'set-cookie': ['next-auth.session-token=renewed'] });
		expect(res.status).toHaveBeenCalledWith(502);
	});

	it('answers a fixed 502 with no detail of the failure when nothing has been sent yet', () => {
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const res = failingResponse(false);
		const error = Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:8080'), {
			address: '10.0.0.5',
			code: 'ECONNREFUSED',
			port: 8080,
		});

		failProxyResponse(res, error, 'proxy.upstream_unreachable');

		expect(res.status).toHaveBeenCalledWith(502);
		expect(res.json).toHaveBeenCalledWith({ error: 'upstream_failed' });
		expect(JSON.stringify(res.json.mock.calls)).not.toContain('10.0.0.5');
	});

	it('closes the response when headers have already been sent', () => {
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const res = failingResponse(true);

		failProxyResponse(res, new Error('late failure'), 'proxy.relay_failed');

		expect(res.destroy).toHaveBeenCalled();
		expect(res.status).not.toHaveBeenCalled();
	});

	it('logs the failure detail as a structured event on the server', () => {
		const errorLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);

		failProxyResponse(failingResponse(false), Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }), 'proxy.upstream_unreachable');

		expect(errorLog.mock.calls.map(([line]) => JSON.parse(line))).toContainEqual(
			expect.objectContaining({ event: 'proxy.upstream_unreachable', outcome: 'failure', reason: 'ECONNREFUSED' }),
		);
	});
});

describe('isStepUpRefusal', () => {
	it('recognizes a 401 whose Bearer challenge asks for a higher sign-in level', () => {
		expect(
			isStepUpRefusal(401, { 'www-authenticate': 'Bearer error="insufficient_user_authentication", max_age=0' }),
		).toBe(true);
	});

	it('recognizes nothing else as one', () => {
		expect(isStepUpRefusal(401, { 'www-authenticate': 'Bearer error="invalid_token"' })).toBe(false);
		expect(isStepUpRefusal(403, { 'www-authenticate': 'Bearer error="insufficient_user_authentication"' })).toBe(false);
		expect(isStepUpRefusal(401, { 'www-authenticate': 'Basic error="insufficient_user_authentication"' })).toBe(false);
		expect(isStepUpRefusal(401, {})).toBe(false);
	});
});
