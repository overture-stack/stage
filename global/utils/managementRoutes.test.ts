// The management sign-in routes' tests live here rather than beside the routes: every file under `pages/` is
// served as a route, and Stage sets no `pageExtensions` that would exclude test files.
import type { NextApiRequest, NextApiResponse } from 'next';

import { getConfig } from '@/global/config';
import callbackHandler from '@/pages/api/auth/management/callback';
import signInHandler from '@/pages/api/auth/management/signin';

const ORIGIN = 'https://stage.example';
const SESSION = { id: 'management-session-1', subject: 'user-1' };
const RENEWED_SESSION_COOKIE = 'next-auth.session-token=renewed; Path=/; HttpOnly';

jest.mock('@/global/config', () => ({
	getConfig: jest.fn(() => ({
		NEXT_PUBLIC_KEYCLOAK_HOST: 'https://keycloak.example',
		NEXT_PUBLIC_KEYCLOAK_REALM: 'realm',
		NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: true,
		NEXTAUTH_PUBLIC_URL: 'https://stage.example',
	})),
}));
const mockedGetConfig = getConfig as jest.Mock;
const configWithManagementOn = mockedGetConfig.getMockImplementation();

// NextAuth renews the Stage session while reading it, writing the renewed session cookie to the response.
jest.mock('next-auth/next', () => ({
	getServerSession: jest.fn(async (_req: unknown, res: { setHeader: (name: string, value: string[]) => void }) => {
		res.setHeader('Set-Cookie', ['next-auth.session-token=renewed; Path=/; HttpOnly']);
		return { user: {} };
	}),
}));

jest.mock('@/global/utils/authOptions', () => ({
	getAuthOptions: () => ({}),
	getRequestManagementSession: () => ({ id: 'management-session-1', subject: 'user-1' }),
}));

const mockAuthorizationUrl = jest.fn(
	(parameters: Record<string, string | undefined>) =>
		`https://keycloak.example/auth?${new URLSearchParams(parameters as Record<string, string>).toString()}`,
);
const mockCallback = jest.fn();

jest.mock('@/global/utils/managementSignIn', () => ({
	...jest.requireActual('@/global/utils/managementSignIn'),
	getManagementOidcClient: () => Promise.resolve({ authorizationUrl: mockAuthorizationUrl, callback: mockCallback }),
}));

const fakeResponse = () => {
	const headers = new Map<string, unknown>();
	const sent: { body?: unknown; location?: string; status?: number } = {};
	const res = {
		end: () => res,
		getHeader: (name: string) => headers.get(name.toLowerCase()),
		json: (body: unknown) => {
			sent.body = body;
			return res;
		},
		redirect: (status: number, location: string) => {
			sent.status = status;
			sent.location = location;
			return res;
		},
		setHeader: (name: string, value: unknown) => {
			headers.set(name.toLowerCase(), value);
			return res;
		},
		status: (status: number) => {
			sent.status = status;
			return res;
		},
	};
	const cookies = () => ([] as unknown[]).concat(headers.get('set-cookie') ?? []).map(String);
	return { cookies, res: res as unknown as NextApiResponse, sent };
};

const fakeRequest = (query: Record<string, string | string[]>, cookies: Record<string, string> = {}) =>
	({ cookies, headers: {}, method: 'GET', query }) as unknown as NextApiRequest;

const signIn = async () => {
	const { cookies, res, sent } = fakeResponse();
	await signInHandler(fakeRequest({ returnTo: '/manage' }), res);
	const state = new URL(sent.location ?? '').searchParams.get('state') ?? '';
	return { cookies, sent, state };
};

describe('management sign-in routes', () => {
	let loggedEvents: string[] = [];

	beforeEach(() => {
		mockCallback.mockReset();
		loggedEvents = [];
		jest.spyOn(console, 'error').mockImplementation((line: string) => {
			loggedEvents.push(JSON.parse(line).event);
		});
	});
	afterEach(() => jest.restoreAllMocks());

	it('signin keeps the renewed session cookie alongside the marker it sets', async () => {
		const { cookies, sent, state } = await signIn();

		expect(sent.status).toBe(302);
		expect(cookies()).toEqual([RENEWED_SESSION_COOKIE, expect.stringContaining(`stage-management-signin-${state}=1`)]);
	});

	it('callback keeps the renewed session cookie alongside the marker it clears, when the sign-in completes', async () => {
		const { state } = await signIn();
		const nonce = new URL(mockAuthorizationUrl.mock.results.slice(-1)[0].value).searchParams.get('nonce');
		mockCallback.mockResolvedValue({
			access_token: 'management-access-1',
			claims: () => ({ acr: 'signin', nonce, sub: SESSION.subject }),
			expires_in: 300,
			refresh_expires_in: 1800,
			refresh_token: 'management-refresh-1',
		});
		const { cookies, res, sent } = fakeResponse();

		await callbackHandler(fakeRequest({ code: 'code-1', state }, { [`stage-management-signin-${state}`]: '1' }), res);

		expect(loggedEvents).toContain('management.sign_in_completed');
		expect(sent).toMatchObject({ location: '/manage', status: 302 });
		expect(cookies()).toEqual([RENEWED_SESSION_COOKIE, expect.stringContaining(`stage-management-signin-${state}=;`)]);
	});

	it('callback keeps the renewed session cookie when it refuses a sign-in this browser did not start', async () => {
		const { cookies, res, sent } = fakeResponse();

		await callbackHandler(fakeRequest({ code: 'code-1', state: 'unknownstate12345' }), res);

		expect(sent.status).toBe(400);
		expect(cookies()[0]).toBe(RENEWED_SESSION_COOKIE);
	});

	it.each([
		['a cookie attribute', 'abcdefghijklmnop;Path=/'],
		['a line break', 'abcdefghijklmnop\r\nX-Injected: 1'],
		['a repeated value', ['abcdefghijklmnop', 'qrstuvwxyzabcdef']],
		['no value', undefined],
	])('callback refuses a state carrying %s, setting no cookie', async (_, state) => {
		const { cookies, res, sent } = fakeResponse();

		await callbackHandler(fakeRequest(state === undefined ? { code: 'code-1' } : { code: 'code-1', state }), res);

		expect(sent).toMatchObject({ body: { error: 'sign_in_not_completed' }, status: 400 });
		expect(cookies()).toEqual([]);
	});
});

describe('management sign-in routes with management off', () => {
	const getServerSession = jest.requireMock('next-auth/next').getServerSession as jest.Mock;

	beforeEach(() => {
		getServerSession.mockClear();
		mockedGetConfig.mockImplementation(() => ({
			...configWithManagementOn?.(),
			NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: false,
		}));
	});
	afterEach(() => mockedGetConfig.mockImplementation(configWithManagementOn));

	it.each([
		['signin', signInHandler],
		['callback', callbackHandler],
	])('%s answers 404 before reading any session', async (_, handler) => {
		const { cookies, res, sent } = fakeResponse();

		await handler(fakeRequest({ returnTo: '/manage' }), res);

		expect(sent.status).toBe(404);
		expect(getServerSession).not.toHaveBeenCalled();
		expect(cookies()).toEqual([]);
	});

	it.each([
		['signin', signInHandler],
		['callback', callbackHandler],
	])('%s answers 404 rather than 405 to a method other than GET', async (_, handler) => {
		const { res, sent } = fakeResponse();

		await handler({ ...fakeRequest({}), method: 'POST' } as unknown as NextApiRequest, res);

		expect(sent.status).toBe(404);
	});
});
