import { errors, generators } from 'openid-client';

import * as config from '@/global/config';

import {
	completeManagementSignIn,
	createPendingSignIns,
	isIssuedStateShape,
	ManagementOidcClient,
	MANAGEMENT_SIGN_IN_LIFETIME_MS,
	parseSignInRequest,
	safeReturnPath,
	signInMarkerCookie,
	startManagementSignIn,
	USHER_MANAGEMENT_SCOPE,
} from './managementSignIn';
import { MANAGEMENT_CALLBACK_PATH, MANAGEMENT_SIGN_IN_PATH } from './managementSignInUrl';

const ORIGIN = 'https://stage.example';
const REDIRECT_URI = `${ORIGIN}/api/auth/management/callback`;
const SESSION = { id: 'management-session-1', subject: 'user-1' };

const tokenSet = (overrides: { acr?: string; sub?: string; [field: string]: unknown } = {}) => {
	const { acr = 'signin', sub = 'user-1', ...fields } = overrides;
	return {
		access_token: 'management-access-1',
		claims: () => ({ acr, sub }),
		expires_in: 300,
		refresh_expires_in: 1800,
		refresh_token: 'management-refresh-1',
		...fields,
	};
};

const fakeClient = () => {
	const authorizationUrl = jest.fn((parameters: Record<string, string | undefined>) => {
		const url = new URL('https://keycloak.example/auth');
		Object.entries(parameters).forEach(([name, value]) => {
			if (value !== undefined) {
				url.searchParams.set(name, value);
			}
		});
		return url.href;
	});
	const callback = jest.fn().mockResolvedValue(tokenSet());
	return { authorizationUrl, callback, client: { authorizationUrl, callback } as ManagementOidcClient };
};

const fakeSessions = () => ({
	clearFailure: jest.fn(),
	current: jest.fn(),
	end: jest.fn(),
	hasRecentFailure: jest.fn(),
	hasTokens: jest.fn(),
	recordFailure: jest.fn(),
	replace: jest.fn(),
});

const setup = () => {
	const clock = { nowMs: 0 };
	const pending = createPendingSignIns({
		lifetimeMs: MANAGEMENT_SIGN_IN_LIFETIME_MS,
		maxPerSession: 5,
		nowMs: () => clock.nowMs,
	});
	const sessions = fakeSessions();
	const oidc = fakeClient();
	const start = (request: { acrValues?: 'confirmation' | 'signin'; maxAgeSeconds?: number } = {}) =>
		startManagementSignIn({
			client: oidc.client,
			managementSessionId: SESSION.id,
			pending,
			request: { returnTo: '/admin?tab=grants', ...request },
			silent: request.acrValues === undefined,
		});
	const complete = (
		state: string | undefined,
		extraQuery: Record<string, string> = { code: 'code-1' },
		overrides: Partial<Parameters<typeof completeManagementSignIn>[0]> = {},
	) =>
		completeManagementSignIn({
			client: oidc.client,
			hasStateMarker: (startedState) => startedState === state,
			managementSession: SESSION,
			nowMs: clock.nowMs,
			pending,
			query: { ...(state === undefined ? {} : { state }), ...extraQuery },
			redirectUri: REDIRECT_URI,
			sessions: sessions as any,
			...overrides,
		});
	return { clock, complete, oidc, pending, sessions, start };
};

const sentParameters = (authorizationUrl: string) => new URL(authorizationUrl).searchParams;

describe('safeReturnPath', () => {
	it.each([
		['/admin', '/admin'],
		['/admin/grants?resource=STUDY-1#pending', '/admin/grants?resource=STUDY-1#pending'],
		[`${ORIGIN}/admin`, '/admin'],
		// A browser reads a scheme matching the page's own, without slashes, as a path on the page's origin.
		['https:evil.example', '/evil.example'],
	])('keeps %s, a page on Stage, as %s', (returnTo, expected) => {
		expect(safeReturnPath(returnTo, ORIGIN)).toBe(expected);
	});

	it.each([
		['//evil.example/admin'],
		['/\\evil.example/admin'],
		['\\\\evil.example'],
		['https://evil.example/admin'],
		['javascript:alert(1)'],
		['http://stage.example/admin'],
		// Same-origin values whose path starts with `//`, which a browser reads as another host.
		['/.//evil.example'],
		['/x/..//evil.example'],
		[`${ORIGIN}//evil.example`],
	])('replaces %s, which names another origin, with /', (returnTo) => {
		expect(safeReturnPath(returnTo, ORIGIN)).toBe('/');
	});

	it('replaces a missing or repeated value with /', () => {
		expect(safeReturnPath(undefined, ORIGIN)).toBe('/');
		expect(safeReturnPath(['/a', '/b'], ORIGIN)).toBe('/');
	});
});

describe('isIssuedStateShape', () => {
	it('accepts the state Stage issues', () => {
		expect(isIssuedStateShape(generators.state())).toBe(true);
	});

	it.each([
		['a cookie attribute', 'abcdefghijklmnop;Path=/'],
		['a line break', 'abcdefghijklmnop\r\nX-Injected: 1'],
		['a value too short to be issued', 'abc'],
		['a repeated value', ['abcdefghijklmnop', 'qrstuvwxyzabcdef']],
		['no value', undefined],
	])('refuses %s', (_, state) => {
		expect(isIssuedStateShape(state)).toBe(false);
	});
});

describe('parseSignInRequest', () => {
	it('reads a step-up request', () => {
		expect(parseSignInRequest({ acr_values: 'confirmation', max_age: '300', returnTo: '/admin' }, ORIGIN)).toEqual({
			ok: true,
			request: { acrValues: 'confirmation', maxAgeSeconds: 300, returnTo: '/admin' },
		});
	});

	it('reads a first sign-in, which names no level', () => {
		expect(parseSignInRequest({ returnTo: '/admin' }, ORIGIN)).toEqual({
			ok: true,
			request: { acrValues: undefined, maxAgeSeconds: undefined, returnTo: '/admin' },
		});
	});

	it('refuses a level the realm does not define', () => {
		expect(parseSignInRequest({ acr_values: 'confirmation signin' }, ORIGIN)).toEqual({
			ok: false,
			reason: 'unknown_sign_in_level',
		});
	});

	it.each([['-1'], ['1.5'], ['300&prompt=none'], ['']])('refuses a max_age of %s', (maxAge) => {
		expect(parseSignInRequest({ max_age: maxAge }, ORIGIN)).toEqual({ ok: false, reason: 'malformed_max_age' });
	});

	it('sends an unsafe returnTo to /', () => {
		expect(parseSignInRequest({ returnTo: '/\\evil.example' }, ORIGIN)).toMatchObject({ request: { returnTo: '/' } });
	});
});

describe('startManagementSignIn', () => {
	it('asks Keycloak for a code with an S256 PKCE challenge, a nonce, its state and the Management API scope', () => {
		const { start } = setup();

		const { authorizationUrl, state } = start();
		const parameters = sentParameters(authorizationUrl);

		expect(parameters.get('response_type')).toBe('code');
		expect(parameters.get('code_challenge_method')).toBe('S256');
		expect(parameters.get('code_challenge')).toMatch(/^[\w-]{43}$/);
		expect(parameters.get('nonce')).toMatch(/^[\w-]{20,}$/);
		expect(parameters.get('state')).toBe(state);
		expect(parameters.get('scope')).toBe(`openid ${USHER_MANAGEMENT_SCOPE}`);
	});

	it('signs in silently when no level is asked for', () => {
		const { start } = setup();

		expect(sentParameters(start().authorizationUrl).get('prompt')).toBe('none');
	});

	it('passes a step-up level and max_age on, and lets Keycloak ask the person', () => {
		const { start } = setup();

		const parameters = sentParameters(start({ acrValues: 'confirmation', maxAgeSeconds: 0 }).authorizationUrl);

		expect(parameters.get('acr_values')).toBe('confirmation');
		expect(parameters.get('max_age')).toBe('0');
		expect(parameters.has('prompt')).toBe(false);
	});

	it('gives every sign-in its own state', () => {
		const { start } = setup();

		expect(start().state).not.toBe(start().state);
	});
});

describe('createPendingSignIns', () => {
	const signIn = (managementSessionId: string) => ({
		codeVerifier: 'verifier',
		managementSessionId,
		nonce: 'nonce',
		returnTo: '/',
		silent: true,
	});

	it("keeps at most the limit in progress for one session, dropping that session's oldest", () => {
		const pending = createPendingSignIns({
			lifetimeMs: MANAGEMENT_SIGN_IN_LIFETIME_MS,
			maxPerSession: 2,
			nowMs: () => 0,
		});

		['state-1', 'state-2', 'state-3'].forEach((state) => pending.add(state, signIn('session-1')));

		expect(pending.take('state-1')).toBeUndefined();
		expect(pending.take('state-2')).toBeDefined();
		expect(pending.take('state-3')).toBeDefined();
	});

	it("leaves other sessions' sign-ins alone when one session reaches the limit", () => {
		const pending = createPendingSignIns({
			lifetimeMs: MANAGEMENT_SIGN_IN_LIFETIME_MS,
			maxPerSession: 1,
			nowMs: () => 0,
		});
		pending.add('other-state', signIn('session-2'));

		['state-1', 'state-2'].forEach((state) => pending.add(state, signIn('session-1')));

		expect(pending.take('other-state')).toBeDefined();
		expect(pending.take('state-2')).toBeDefined();
	});
});

describe('completeManagementSignIn', () => {
	describe('refuses, storing nothing and returning nowhere', () => {
		it('a return to a browser without the marker its start set', async () => {
			const { complete, sessions, start } = setup();
			const { state } = start();

			expect(await complete(state, { code: 'code-1' }, { hasStateMarker: () => false })).toEqual({
				reason: 'state_not_started_here',
				status: 'refused',
			});
			expect(sessions.replace).not.toHaveBeenCalled();
		});

		it('a return without a state', async () => {
			const { complete } = setup();

			expect(await complete(undefined)).toMatchObject({ status: 'refused' });
		});

		it('a state no sign-in was started under', async () => {
			const { complete } = setup();

			expect(await complete('made-up-state')).toEqual({ reason: 'unknown_or_expired_state', status: 'refused' });
		});

		it('a second return under the same state', async () => {
			const { complete, start } = setup();
			const { state } = start();
			await complete(state);

			expect(await complete(state)).toEqual({ reason: 'unknown_or_expired_state', status: 'refused' });
		});

		it('a return after the sign-in expired', async () => {
			const { clock, complete, start } = setup();
			const { state } = start();
			clock.nowMs = MANAGEMENT_SIGN_IN_LIFETIME_MS;

			expect(await complete(state)).toEqual({ reason: 'unknown_or_expired_state', status: 'refused' });
		});
	});

	describe('fails, recording the failure so the page asks before signing in again', () => {
		const expectFailed = async (
			outcome: Promise<unknown>,
			reason: string,
			sessions: ReturnType<typeof fakeSessions>,
		) => {
			expect(await outcome).toEqual({ reason, returnTo: '/admin?tab=grants', status: 'failed' });
			expect(sessions.recordFailure).toHaveBeenCalledWith(SESSION.id);
			expect(sessions.replace).not.toHaveBeenCalled();
		};

		it('when another Stage session reads the return', async () => {
			const { complete, sessions, start } = setup();
			const { state } = start();
			const outcome = complete(state, { code: 'code-1' }, { managementSession: { id: 'other', subject: 'user-1' } });

			expect(await outcome).toMatchObject({ reason: 'started_by_another_session', status: 'failed' });
			expect(sessions.recordFailure).toHaveBeenCalledWith('other');
		});

		it('when no Stage session reads the return', async () => {
			const { complete, sessions, start } = setup();
			const { state } = start();

			expect(await complete(state, { code: 'code-1' }, { managementSession: undefined })).toMatchObject({
				reason: 'started_by_another_session',
				status: 'failed',
			});
			expect(sessions.replace).not.toHaveBeenCalled();
		});

		it('when the person denies the sign-in', async () => {
			const { complete, sessions, start } = setup();
			const { state } = start();

			await expectFailed(complete(state, { error: 'access_denied' }), 'access_denied', sessions);
		});

		it('when a sign-in that may ask the person still needs to', async () => {
			const { complete, sessions, start } = setup();
			const { state } = start({ acrValues: 'confirmation' });

			await expectFailed(complete(state, { error: 'login_required' }), 'login_required', sessions);
		});

		it("when openid-client rejects Keycloak's answer", async () => {
			const { complete, oidc, sessions, start } = setup();
			const { state } = start();
			oidc.callback.mockRejectedValue(new errors.RPError('nonce mismatch'));

			await expectFailed(complete(state), 'response_not_valid', sessions);
		});

		it('when Keycloak refuses the code', async () => {
			const { complete, oidc, sessions, start } = setup();
			const { state } = start();
			oidc.callback.mockRejectedValue(new errors.OPError({ error: 'invalid_grant' }));

			await expectFailed(complete(state), 'invalid_grant', sessions);
		});

		it('when the person signed in as someone other than the Stage session', async () => {
			const { complete, oidc, sessions, start } = setup();
			const { state } = start();
			oidc.callback.mockResolvedValue(tokenSet({ sub: 'user-2' }));

			await expectFailed(complete(state), 'signed_in_as_another_person', sessions);
		});

		it('when the sign-in did not reach the level asked for', async () => {
			const { complete, oidc, sessions, start } = setup();
			const { state } = start({ acrValues: 'confirmation' });
			oidc.callback.mockResolvedValue(tokenSet({ acr: 'signin' }));

			await expectFailed(complete(state), 'sign_in_level_not_reached', sessions);
		});

		it('when Keycloak gives no refresh token', async () => {
			const { complete, oidc, sessions, start } = setup();
			const { state } = start();
			oidc.callback.mockResolvedValue(tokenSet({ refresh_token: undefined }));

			await expectFailed(complete(state), 'tokens_incomplete', sessions);
		});
	});

	it('starts a silent sign-in again as one that may ask the person, once Keycloak says it must', async () => {
		const { complete, sessions, start } = setup();
		const { state } = start();

		expect(await complete(state, { error: 'login_required' })).toEqual({
			request: { acrValues: undefined, maxAgeSeconds: undefined, returnTo: '/admin?tab=grants' },
			status: 'restart',
		});
		expect(sessions.recordFailure).not.toHaveBeenCalled();
	});

	it("has openid-client check Keycloak's answer against the sign-in's verifier, nonce, state and max_age", async () => {
		const { complete, oidc, start } = setup();
		const { authorizationUrl, state } = start({ acrValues: 'confirmation', maxAgeSeconds: 300 });
		oidc.callback.mockResolvedValue(tokenSet({ acr: 'confirmation' }));

		await complete(state, { code: 'code-1', iss: 'https://keycloak.example/realms/overture' });

		const [redirectUri, parameters, checks] = oidc.callback.mock.calls[0];
		expect(redirectUri).toBe(REDIRECT_URI);
		expect(parameters).toEqual({ code: 'code-1', iss: 'https://keycloak.example/realms/overture', state });
		expect(checks).toMatchObject({
			max_age: 300,
			nonce: sentParameters(authorizationUrl).get('nonce'),
			response_type: 'code',
			state,
		});
		expect(checks.code_verifier).toMatch(/^[\w-]{43,}$/);
	});

	it("stores the sign-in's tokens for the Stage session and returns the person where they started", async () => {
		const { complete, sessions, start } = setup();
		const { state } = start();

		expect(await complete(state)).toEqual({ returnTo: '/admin?tab=grants', status: 'completed' });
		expect(sessions.replace).toHaveBeenCalledWith(SESSION.id, {
			accessExpiresAtMs: 300 * 1000,
			accessToken: 'management-access-1',
			refreshExpiresAtMs: 1800 * 1000,
			refreshToken: 'management-refresh-1',
			subject: 'user-1',
		});
	});

	it('accepts a higher level than the one asked for', async () => {
		const { complete, oidc, start } = setup();
		const { state } = start({ acrValues: 'signin' });
		oidc.callback.mockResolvedValue(tokenSet({ acr: 'confirmation' }));

		expect(await complete(state)).toMatchObject({ status: 'completed' });
	});
});

describe('signInMarkerCookie', () => {
	beforeEach(() => {
		jest
			.spyOn(config, 'getConfig')
			.mockReturnValue({ NEXTAUTH_PUBLIC_URL: ORIGIN } as ReturnType<typeof config.getConfig>);
	});
	afterEach(() => jest.restoreAllMocks());

	it('reaches both management sign-in routes, so the callback can find the browser that started the sign-in', () => {
		const cookiePath = signInMarkerCookie('state-1', 'set')
			.split('; ')
			.find((attribute) => attribute.startsWith('Path='))
			?.slice('Path='.length);

		expect(cookiePath).toBeDefined();
		[MANAGEMENT_SIGN_IN_PATH, MANAGEMENT_CALLBACK_PATH].forEach((route) =>
			expect(route.startsWith(`${cookiePath}/`)).toBe(true),
		);
	});
});
