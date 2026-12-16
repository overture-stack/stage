import { fetchOwnGrants, groupOwnGrants, OwnGrant, ProxyAnswer } from './ownGrants';

const grant = (overrides: Partial<OwnGrant> & Pick<OwnGrant, 'id' | 'state'>): OwnGrant => ({
	capabilities: [{ description: 'Read the records', displayName: 'View records', name: 'view' }],
	category: null,
	expiresAt: null,
	grantedAt: '2026-12-01T15:04:05Z',
	grantedBy: { name: 'Ada Lovelace' },
	resource: 'STUDY-A1',
	role: 'viewer',
	...overrides,
});

const answer = (status: number, body: unknown, headers: Record<string, string> = {}): ProxyAnswer => ({
	body,
	header: (name) => headers[name.toLowerCase()] ?? null,
	status,
});

const GRANTS_URL = '/api/protected/usher-management/admin/me/grants';

describe('groupOwnGrants', () => {
	it('keeps accepted grants and those waiting for an answer, leaving out every other state', () => {
		const states = ['accepted', 'pending', 'declined', 'expired', 'lapsed', 'revoked'];
		const grants = states.map((state, index) => grant({ id: `g-${index}`, state }));

		expect(groupOwnGrants(grants)).toEqual({ accepted: [grants[0]], pending: [grants[1]] });
	});

	it("keeps each group in Usher's order", () => {
		const grants = [
			grant({ id: 'g-1', resource: 'STUDY-B2', state: 'accepted' }),
			grant({ id: 'g-2', resource: 'STUDY-A1', state: 'accepted' }),
		];

		expect(groupOwnGrants(grants).accepted.map(({ id }) => id)).toEqual(['g-1', 'g-2']);
	});
});

describe('fetchOwnGrants', () => {
	it('reads every page, asking for 1000 at a time and sending each cursor encoded', async () => {
		const first = grant({ id: 'g-1', state: 'accepted' });
		const second = grant({ id: 'g-2', state: 'pending' });
		const request = jest
			.fn()
			.mockResolvedValueOnce(answer(200, { grants: [first], next: 'a+b/c=' }))
			.mockResolvedValueOnce(answer(200, { grants: [second], next: null }));

		const result = await fetchOwnGrants({ request, signOutIfSessionEnded: jest.fn() });

		expect(request.mock.calls.map(([url]) => url)).toEqual([
			`${GRANTS_URL}?limit=1000`,
			`${GRANTS_URL}?limit=1000&cursor=a%2Bb%2Fc%3D`,
		]);
		expect(result).toEqual({ accepted: [first], pending: [second], status: 'ready' });
	});

	it('takes a page with no next cursor as the last', async () => {
		const request = jest.fn().mockResolvedValue(answer(200, { grants: [] }));

		const result = await fetchOwnGrants({ request, signOutIfSessionEnded: jest.fn() });

		expect(request).toHaveBeenCalledTimes(1);
		expect(result).toEqual({ accepted: [], pending: [], status: 'ready' });
	});

	it('offers a management sign-in that returns to the profile when the person has none', async () => {
		const signOutIfSessionEnded = jest.fn();
		const request = jest.fn().mockResolvedValue(answer(401, { error: 'management_sign_in_required' }));

		const result = await fetchOwnGrants({ request, signOutIfSessionEnded });

		expect(result).toEqual({ signInUrl: '/api/auth/management/signin?returnTo=%2Fuser', status: 'signInNeeded' });
		expect(signOutIfSessionEnded).not.toHaveBeenCalled();
	});

	it('hands any other refusal to the Stage session check, and reports the grants unavailable', async () => {
		const signOutIfSessionEnded = jest.fn();
		const request = jest.fn().mockResolvedValue(answer(401, {}, { 'x-stage-session': 'ended' }));

		const result = await fetchOwnGrants({ request, signOutIfSessionEnded });

		expect(result).toEqual({ status: 'unavailable' });
		expect(signOutIfSessionEnded).toHaveBeenCalledTimes(1);
		const [refusal] = signOutIfSessionEnded.mock.calls[0];
		expect(refusal.status).toBe(401);
		expect(refusal.headers.get('X-Stage-Session')).toBe('ended');
	});

	it('accepts a grant listed without its capabilities', async () => {
		const { capabilities, ...withoutCapabilities } = grant({ id: 'g-1', state: 'accepted' });
		const request = jest.fn().mockResolvedValue(answer(200, { grants: [withoutCapabilities] }));

		const result = await fetchOwnGrants({ request, signOutIfSessionEnded: jest.fn() });

		expect(capabilities).toHaveLength(1);
		expect(result).toEqual({ accepted: [withoutCapabilities], pending: [], status: 'ready' });
	});

	it('reports the grants unavailable when the proxy cannot be reached', async () => {
		const request = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));

		expect(await fetchOwnGrants({ request, signOutIfSessionEnded: jest.fn() })).toEqual({ status: 'unavailable' });
	});

	it('reports the grants unavailable when an answer is not a page of grants', async () => {
		const notPages = [undefined, { grants: 'none' }, { grants: [{ id: 'g-1' }] }];

		const results = await Promise.all(
			notPages.map((body) =>
				fetchOwnGrants({ request: jest.fn().mockResolvedValue(answer(200, body)), signOutIfSessionEnded: jest.fn() }),
			),
		);

		expect(results).toEqual(notPages.map(() => ({ status: 'unavailable' })));
	});

	it('stops following a listing that never ends, after 50 pages, and reports the grants unavailable', async () => {
		const request = jest
			.fn()
			.mockImplementation(async () => answer(200, { grants: [], next: `page-${request.mock.calls.length + 1}` }));

		const result = await fetchOwnGrants({ request, signOutIfSessionEnded: jest.fn() });

		expect(result).toEqual({ status: 'unavailable' });
		expect(request).toHaveBeenCalledTimes(50);
	});

	it('reports the grants unavailable, rather than asking again, when a page names the cursor it was asked for', async () => {
		const request = jest
			.fn()
			.mockResolvedValueOnce(answer(200, { grants: [], next: 'page-2' }))
			.mockResolvedValue(answer(200, { grants: [], next: 'page-2' }));

		const result = await fetchOwnGrants({ request, signOutIfSessionEnded: jest.fn() });

		expect(result).toEqual({ status: 'unavailable' });
		expect(request).toHaveBeenCalledTimes(2);
	});
});
