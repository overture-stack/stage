import { getServerSession } from 'next-auth/next';

import { SESSION_ENDED } from './constants';
import { getManagementAuthorization, getManagementSignInState } from './managementAuthorization';
import { managementSessions } from './managementSessions';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('./keycloakUtils', () => ({ endKeycloakSession: jest.fn(), requestKeycloakTokens: jest.fn() }));
jest.mock('./managementSessions', () => ({
	managementSessions: { current: jest.fn(), end: jest.fn(), hasRecentFailure: jest.fn(), hasTokens: jest.fn() },
}));

const mockedGetServerSession = getServerSession as jest.MockedFunction<typeof getServerSession>;
const mockedSessions = managementSessions as jest.Mocked<typeof managementSessions>;

const nowSeconds = () => Math.floor(Date.now() / 1000);

// Reads the session the way NextAuth does: the jwt callback first, then the session callback.
const sessionReadFrom = (token: unknown) =>
	(async (_req: unknown, _res: unknown, options: any) => {
		const current = await options.callbacks.jwt({ token });
		return options.callbacks.session({ session: { expires: '', user: {} }, token: current });
	}) as any;

const keycloakSession = () => ({
	account: {
		access_token: 'session-access-token',
		expires_at: nowSeconds() + 300,
		provider: 'keycloak',
		refresh_token: 'session-refresh-token',
	},
	managementSessionId: 'management-1',
	profile: {},
	sub: 'user-1',
});

const request = () => ({ cookies: {}, headers: {} }) as any;
const response = () => ({}) as any;

beforeEach(() => {
	jest.clearAllMocks();
});

describe('getManagementAuthorization', () => {
	describe('given a current Keycloak session', () => {
		beforeEach(() => {
			mockedGetServerSession.mockImplementation(sessionReadFrom(keycloakSession()));
		});

		it("forwards the management sign-in's access token, never the session's own", async () => {
			mockedSessions.current.mockResolvedValue({ accessToken: 'management-access-token', status: 'current' });

			const result = await getManagementAuthorization(request(), response());

			expect(mockedSessions.current).toHaveBeenCalledWith('management-1');
			expect(result).toEqual({ authorization: 'Bearer management-access-token', status: 'forward' });
		});

		it('needs a management sign-in when the session holds no management tokens', async () => {
			mockedSessions.current.mockResolvedValue({ status: 'missing' });

			expect(await getManagementAuthorization(request(), response())).toEqual({ status: 'signInRequired' });
		});

		it('answers that the service is unavailable when an expired management token cannot be renewed', async () => {
			mockedSessions.current.mockResolvedValue({ status: 'unavailable' });

			expect(await getManagementAuthorization(request(), response())).toEqual({ status: 'unavailable' });
		});
	});

	it('refuses a request without a session, since the Management API acts only for a person', async () => {
		mockedGetServerSession.mockResolvedValue(null);

		expect(await getManagementAuthorization(request(), response())).toEqual({ status: 'refused' });
		expect(mockedSessions.current).not.toHaveBeenCalled();
	});

	it('refuses a request with an ended session', async () => {
		mockedGetServerSession.mockImplementation(sessionReadFrom({ ...keycloakSession(), error: SESSION_ENDED }));

		expect(await getManagementAuthorization(request(), response())).toEqual({ status: 'refused' });
		expect(mockedSessions.current).not.toHaveBeenCalled();
	});
});

describe('getManagementSignInState', () => {
	beforeEach(() => {
		mockedGetServerSession.mockImplementation(sessionReadFrom(keycloakSession()));
	});

	it('is ready when the session holds management tokens', async () => {
		mockedSessions.hasTokens.mockReturnValue(true);

		expect(await getManagementSignInState(request(), response(), '/admin')).toEqual({ status: 'ready' });
	});

	it('sends the page to a management sign-in returning to it when the session holds none', async () => {
		mockedSessions.hasTokens.mockReturnValue(false);
		mockedSessions.hasRecentFailure.mockReturnValue(false);

		expect(await getManagementSignInState(request(), response(), '/admin?tab=grants')).toEqual({
			signInUrl: '/api/auth/management/signin?returnTo=%2Fadmin%3Ftab%3Dgrants',
			status: 'signInNeeded',
		});
	});

	it('offers a sign-in rather than starting one after a recent failure, so a refused sign-in never repeats by itself', async () => {
		mockedSessions.hasTokens.mockReturnValue(false);
		mockedSessions.hasRecentFailure.mockReturnValue(true);

		expect(await getManagementSignInState(request(), response(), '/admin')).toEqual({
			signInUrl: '/api/auth/management/signin?returnTo=%2Fadmin',
			status: 'failed',
		});
	});

	it('sends a person without a session to sign in to Stage first', async () => {
		mockedGetServerSession.mockResolvedValue(null);

		expect(await getManagementSignInState(request(), response(), '/admin')).toEqual({ status: 'signedOut' });
	});
});
