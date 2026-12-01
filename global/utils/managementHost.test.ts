/** @jest-environment jsdom */
import { signOut } from 'next-auth/react';

import { createManagementHost } from './managementHost';

jest.mock('next-auth/react', () => ({ signOut: jest.fn() }));

const mockedSignOut = signOut as jest.MockedFunction<typeof signOut>;
const fetchMock = jest.fn();

const answer = (status: number, text: string, headers: Record<string, string> = {}) => ({
	headers: new Headers(headers),
	status,
	text: async () => text,
});

const managementResponse = (status: number, body: unknown, headers: Record<string, string> = {}) => ({
	body,
	header: (name: string) => new Headers(headers).get(name),
	status,
});

beforeEach(() => {
	jest.clearAllMocks();
	(global as any).fetch = fetchMock;
	window.history.replaceState({}, '', '/manage/STUDY-1?page=2');
});

describe('createManagementHost', () => {
	describe('request', () => {
		it("sends the call through Stage's protected proxy, keeping the package's encoded path and adding the query", async () => {
			fetchMock.mockResolvedValue(answer(200, '{"items":[]}'));
			const { request } = createManagementHost({ draftOwner: 'owner-key' });

			await request({ method: 'GET', path: '/admin/resources/a%2Fb/grants', query: { cursor: 'c 1' } });

			expect(fetchMock.mock.calls[0][0]).toBe(
				'/api/protected/usher-management/admin/resources/a%2Fb/grants?cursor=c+1',
			);
		});

		it('sends a body as JSON, and passes the abort signal on', async () => {
			fetchMock.mockResolvedValue(answer(201, '{}'));
			const signal = new AbortController().signal;
			const { request } = createManagementHost({ draftOwner: 'owner-key' });

			await request({ body: { role: 'viewer' }, method: 'POST', path: '/admin/grants', signal });

			expect(fetchMock.mock.calls[0][1]).toMatchObject({
				body: '{"role":"viewer"}',
				headers: { 'Content-Type': 'application/json' },
				method: 'POST',
				signal,
			});
		});

		it("gives back Usher's answer: status, parsed body and headers", async () => {
			fetchMock.mockResolvedValue(answer(401, '{"code":"stepUpRequired"}', { 'WWW-Authenticate': 'Bearer x' }));
			const { request } = createManagementHost({ draftOwner: 'owner-key' });

			const response = await request({ method: 'GET', path: '/admin/resources' });

			expect(response.status).toBe(401);
			expect(response.body).toEqual({ code: 'stepUpRequired' });
			expect(response.header('www-authenticate')).toBe('Bearer x');
		});

		it('resolves with no body for an empty answer or one that is not JSON', async () => {
			const { request } = createManagementHost({ draftOwner: 'owner-key' });
			fetchMock.mockResolvedValueOnce(answer(204, ''));
			fetchMock.mockResolvedValueOnce(answer(502, '<html>Bad gateway</html>'));

			expect((await request({ method: 'DELETE', path: '/admin/grants/g1' })).body).toBeUndefined();
			expect((await request({ method: 'GET', path: '/admin/resources' })).body).toBeUndefined();
		});
	});

	describe('stepUp', () => {
		it('signs in again at the level and age the challenge names, returning to this page, and never resolves', async () => {
			const navigate = jest.fn();
			const { stepUp } = createManagementHost({ draftOwner: 'owner-key', navigate });
			const settled = jest.fn();

			stepUp({ acrValues: 'confirmation', maxAgeSeconds: 300 }).then(settled);
			await new Promise((resolve) => setTimeout(resolve, 0));

			expect(navigate).toHaveBeenCalledWith(
				'/api/auth/management/signin?acr_values=confirmation&max_age=300&returnTo=%2Fmanage%2FSTUDY-1%3Fpage%3D2',
			);
			expect(settled).not.toHaveBeenCalled();
		});
	});

	describe('onSignedOut', () => {
		it('signs in again for management, returning to this page, when the management sign-in is missing', () => {
			const navigate = jest.fn();
			const { onSignedOut } = createManagementHost({ draftOwner: 'owner-key', navigate });

			onSignedOut?.(managementResponse(401, { error: 'management_sign_in_required' }));

			expect(navigate).toHaveBeenCalledWith('/api/auth/management/signin?returnTo=%2Fmanage%2FSTUDY-1%3Fpage%3D2');
			expect(mockedSignOut).not.toHaveBeenCalled();
		});

		it('signs out of Stage when the proxy says the Stage session has ended', () => {
			const navigate = jest.fn();
			const { onSignedOut } = createManagementHost({ draftOwner: 'owner-key', navigate });

			onSignedOut?.(managementResponse(401, { error: 'session_ended' }, { 'x-stage-session': 'ended' }));

			expect(mockedSignOut).toHaveBeenCalled();
			expect(navigate).not.toHaveBeenCalled();
		});

		it("leaves both alone for any other 401, such as Usher's own refusal", () => {
			const navigate = jest.fn();
			const { onSignedOut } = createManagementHost({ draftOwner: 'owner-key', navigate });

			onSignedOut?.(managementResponse(401, { code: 'unauthorized' }));

			expect(mockedSignOut).not.toHaveBeenCalled();
			expect(navigate).not.toHaveBeenCalled();
		});
	});

	it("files drafts under the page's draft owner key", () => {
		expect(createManagementHost({ draftOwner: 'owner-key' }).draftOwner?.()).toBe('owner-key');
	});
});
