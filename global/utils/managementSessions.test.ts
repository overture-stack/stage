import type { TokenRequestResult } from './keycloakRenewal';
import { createManagementSessionStore, ManagementTokens } from './managementSessions';

const MINUTE_MS = 60 * 1000;

const tokens = (overrides: Partial<ManagementTokens> = {}): ManagementTokens => ({
	accessExpiresAtMs: 10 * MINUTE_MS,
	accessToken: 'management-access-1',
	refreshToken: 'management-refresh-1',
	refreshExpiresAtMs: 30 * MINUTE_MS,
	subject: 'user-1',
	...overrides,
});

const renewed = (overrides: Record<string, unknown> = {}): TokenRequestResult => ({
	ok: true,
	tokens: {
		access_token: 'management-access-2',
		expires_in: 300,
		refresh_expires_in: 1800,
		refresh_token: 'management-refresh-2',
		...overrides,
	},
});

const deferred = <T>() => {
	const handlers: { resolve?: (value: T) => void } = {};
	const promise = new Promise<T>((resolve) => {
		handlers.resolve = resolve;
	});
	return { promise, resolve: (value: T) => handlers.resolve?.(value) };
};

const setup = () => {
	const clock = { nowMs: 0 };
	const endSession = jest.fn().mockResolvedValue({ ok: true });
	const renew = jest.fn<Promise<TokenRequestResult>, [string]>();
	const revoke = jest.fn().mockResolvedValue({ ok: true });
	const store = createManagementSessionStore({
		endSession,
		failureLifetimeMs: 15 * MINUTE_MS,
		idleLimitMs: 30 * MINUTE_MS,
		nowMs: () => clock.nowMs,
		renew,
		renewalMarginMs: MINUTE_MS,
		revoke,
	});
	return { clock, endSession, renew, revoke, store };
};

let errorSpy: jest.SpyInstance;

beforeEach(() => {
	errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
	jest.restoreAllMocks();
});

describe('createManagementSessionStore', () => {
	describe('current', () => {
		it('needs a sign-in for a session it holds no tokens for', async () => {
			const { store } = setup();

			expect(await store.current('session-1')).toEqual({ status: 'missing' });
		});

		it('gives the stored access token while it has more than the margin left, without renewing', async () => {
			const { renew, store } = setup();
			store.replace('session-1', tokens());

			expect(await store.current('session-1')).toEqual({ accessToken: 'management-access-1', status: 'current' });
			expect(renew).not.toHaveBeenCalled();
		});

		it('renews with the refresh token once within the margin, and gives the renewed access token', async () => {
			const { clock, renew, store } = setup();
			store.replace('session-1', tokens());
			clock.nowMs = 9.5 * MINUTE_MS;
			renew.mockResolvedValue(renewed());

			expect(await store.current('session-1')).toEqual({ accessToken: 'management-access-2', status: 'current' });
			expect(renew).toHaveBeenCalledWith('management-refresh-1');
		});

		it('presents each refresh token once, however many calls arrive while a renewal is in flight', async () => {
			const { clock, renew, store } = setup();
			store.replace('session-1', tokens());
			clock.nowMs = 9.5 * MINUTE_MS;
			const answer = deferred<TokenRequestResult>();
			renew.mockReturnValue(answer.promise);

			const first = store.current('session-1');
			const second = store.current('session-1');
			answer.resolve(renewed());

			expect(await first).toEqual(await second);
			expect(renew).toHaveBeenCalledTimes(1);
		});

		it('renews next time with the refresh token Keycloak rotated in', async () => {
			const { clock, renew, store } = setup();
			store.replace('session-1', tokens());
			clock.nowMs = 9.5 * MINUTE_MS;
			renew.mockResolvedValue(renewed());
			await store.current('session-1');
			clock.nowMs = 9.5 * MINUTE_MS + 300 * 1000;
			renew.mockResolvedValue(renewed({ access_token: 'management-access-3', refresh_token: 'management-refresh-3' }));

			await store.current('session-1');

			expect(renew).toHaveBeenLastCalledWith('management-refresh-2');
		});

		it('keeps the refresh token it renewed with when Keycloak returns none', async () => {
			const { clock, renew, store } = setup();
			store.replace('session-1', tokens());
			clock.nowMs = 9.5 * MINUTE_MS;
			renew.mockResolvedValue(renewed({ refresh_token: undefined }));
			await store.current('session-1');
			clock.nowMs = 9.5 * MINUTE_MS + 300 * 1000;

			await store.current('session-1');

			expect(renew).toHaveBeenLastCalledWith('management-refresh-1');
		});

		it('forgets the tokens and needs a sign-in when Keycloak refuses the renewal', async () => {
			const { clock, renew, store } = setup();
			store.replace('session-1', tokens());
			clock.nowMs = 9.5 * MINUTE_MS;
			renew.mockResolvedValue({ ok: false, outcome: 'refused', reason: 'invalid_grant' });

			expect(await store.current('session-1')).toEqual({ status: 'missing' });
			expect(store.hasTokens('session-1')).toBe(false);
		});

		it('keeps using the access token while it is still valid when Keycloak cannot be reached to renew it', async () => {
			const { clock, renew, store } = setup();
			store.replace('session-1', tokens());
			clock.nowMs = 9.5 * MINUTE_MS;
			renew.mockRejectedValue(new Error('connect ECONNREFUSED'));

			expect(await store.current('session-1')).toEqual({ accessToken: 'management-access-1', status: 'current' });
		});

		it('is unavailable once the access token has expired and Keycloak cannot renew it, keeping the tokens', async () => {
			const { clock, renew, store } = setup();
			store.replace('session-1', tokens());
			clock.nowMs = 11 * MINUTE_MS;
			renew.mockResolvedValue({ ok: false, outcome: 'unavailable', reason: 'http_503' });

			expect(await store.current('session-1')).toEqual({ status: 'unavailable' });
			expect(store.hasTokens('session-1')).toBe(true);
		});

		it('forgets a session unused for longer than the idle limit', async () => {
			const { clock, store } = setup();
			store.replace('session-1', tokens({ refreshExpiresAtMs: undefined }));
			clock.nowMs = 31 * MINUTE_MS;

			expect(await store.current('session-1')).toEqual({ status: 'missing' });
		});

		it('forgets a session once its refresh token has expired', async () => {
			const { clock, store } = setup();
			store.replace('session-1', tokens({ refreshExpiresAtMs: 5 * MINUTE_MS }));
			clock.nowMs = 5 * MINUTE_MS;

			expect(store.hasTokens('session-1')).toBe(false);
		});
	});

	describe('replace', () => {
		it("revokes the replaced sign-in's refresh token at Keycloak, so only the newest can be renewed", () => {
			const { revoke, store } = setup();
			store.replace('session-1', tokens());

			store.replace('session-1', tokens({ accessToken: 'stepped-up-access', refreshToken: 'stepped-up-refresh' }));

			expect(revoke).toHaveBeenCalledWith('management-refresh-1');
		});

		it('revokes nothing for a first sign-in', () => {
			const { revoke, store } = setup();

			store.replace('session-1', tokens());

			expect(revoke).not.toHaveBeenCalled();
		});

		it('clears a recorded failure', () => {
			const { store } = setup();
			store.recordFailure('session-1');

			store.replace('session-1', tokens());

			expect(store.hasRecentFailure('session-1')).toBe(false);
		});

		it('wins over a renewal of the tokens it replaced that Keycloak answers afterwards', async () => {
			const { clock, renew, store } = setup();
			store.replace('session-1', tokens());
			clock.nowMs = 9.5 * MINUTE_MS;
			const answer = deferred<TokenRequestResult>();
			renew.mockReturnValue(answer.promise);
			const renewal = store.current('session-1');

			store.replace('session-1', tokens({ accessExpiresAtMs: 20 * MINUTE_MS, accessToken: 'stepped-up-access' }));
			answer.resolve(renewed());
			await renewal;

			expect(await store.current('session-1')).toEqual({ accessToken: 'stepped-up-access', status: 'current' });
		});
	});

	describe('end', () => {
		it("forgets the tokens and ends the management sign-in's Keycloak session", async () => {
			const { endSession, store } = setup();
			store.replace('session-1', tokens());

			store.end('session-1');

			expect(endSession).toHaveBeenCalledWith('management-refresh-1');
			expect(await store.current('session-1')).toEqual({ status: 'missing' });
		});

		it('is not undone by a renewal Keycloak answers after the session ended', async () => {
			const { clock, renew, store } = setup();
			store.replace('session-1', tokens());
			clock.nowMs = 9.5 * MINUTE_MS;
			const answer = deferred<TokenRequestResult>();
			renew.mockReturnValue(answer.promise);
			const renewal = store.current('session-1');

			store.end('session-1');
			answer.resolve(renewed());

			expect(await renewal).toEqual({ status: 'missing' });
			expect(store.hasTokens('session-1')).toBe(false);
		});

		it('calls Keycloak for nothing when the session holds no tokens', () => {
			const { endSession, store } = setup();

			store.end('session-1');

			expect(endSession).not.toHaveBeenCalled();
		});
	});

	describe('failures', () => {
		it('remembers a failed sign-in for its lifetime, then forgets it', () => {
			const { clock, store } = setup();
			store.recordFailure('session-1');

			expect(store.hasRecentFailure('session-1')).toBe(true);
			clock.nowMs = 15 * MINUTE_MS;
			expect(store.hasRecentFailure('session-1')).toBe(false);
		});

		it('forgets a failure the person clears by starting a sign-in', () => {
			const { store } = setup();
			store.recordFailure('session-1');

			store.clearFailure('session-1');

			expect(store.hasRecentFailure('session-1')).toBe(false);
		});
	});

	it('never logs a token, whatever Keycloak answers', async () => {
		const { clock, endSession, renew, revoke, store } = setup();
		endSession.mockResolvedValue({ ok: false, reason: 'invalid_grant' });
		revoke.mockRejectedValue(new Error('connect ECONNREFUSED'));
		store.replace('session-1', tokens());
		clock.nowMs = 9.5 * MINUTE_MS;
		renew.mockResolvedValueOnce({ ok: false, outcome: 'unavailable', reason: 'http_503' });
		await store.current('session-1');
		renew.mockResolvedValueOnce({ ok: false, outcome: 'refused', reason: 'invalid_grant' });
		await store.current('session-1');
		store.replace('session-1', tokens({ refreshToken: 'management-refresh-9' }));
		store.replace('session-1', tokens());
		store.end('session-1');
		await new Promise((resolve) => setImmediate(resolve));

		const logged = errorSpy.mock.calls.map((call) => call.join(' ')).join('\n');
		expect(logged).not.toMatch(/management-(access|refresh)/);
		expect(errorSpy).toHaveBeenCalled();
	});
});
