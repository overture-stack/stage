import { SESSION_ENDED, SESSION_ENDED_HEADER } from './constants';
import { classifyProxyFailure, explorerSubject } from './explorerAccess';

const headersOf = (headers: Record<string, string>) => (name: string) => headers[name.toLowerCase()];
const STAGE_UNAVAILABLE = { error: 'identity_provider_unavailable' };

describe('classifyProxyFailure', () => {
	it("is a session end for the proxy's own marked 401", () => {
		expect(classifyProxyFailure(401, headersOf({ [SESSION_ENDED_HEADER]: 'ended' }))).toBe('session-ended');
	});

	it("is a refusal for an upstream 401, which reaches the page only after the proxy's forced renewal", () => {
		expect(classifyProxyFailure(401, headersOf({}))).toBe('refused');
	});

	it('is a lack of access to the catalogue for a 403', () => {
		expect(classifyProxyFailure(403, headersOf({}))).toBe('forbidden');
	});

	it("is the identity provider being unavailable for Stage's own 503", () => {
		expect(classifyProxyFailure(503, headersOf({}), STAGE_UNAVAILABLE)).toBe('identity-unavailable');
	});

	it("is access that can't be confirmed for any other 503, such as the bridge's", () => {
		expect(classifyProxyFailure(503, headersOf({ 'retry-after': '5' }), 'Service Unavailable')).toBe('unconfirmed');
	});

	it('is nothing to act on for any other failure', () => {
		expect(classifyProxyFailure(500, headersOf({}))).toBe('other');
		expect(classifyProxyFailure(undefined, headersOf({}))).toBe('other');
	});
});

describe('explorerSubject', () => {
	it("is the signed-in person's id", () => {
		expect(explorerSubject({ user: { id: 'user-1' } }, 'authenticated')).toBe('user-1');
	});

	it('is the same value for every signed-out state', () => {
		expect(explorerSubject(null, 'unauthenticated')).toBe('signed-out');
		expect(explorerSubject({ error: SESSION_ENDED, user: { id: 'user-1' } }, 'authenticated')).toBe('signed-out');
	});

	it('is unknown while the session is loading', () => {
		expect(explorerSubject(null, 'loading')).toBeUndefined();
	});

	it('is unknown for a signed-in session without an id, so nothing is fetched for it', () => {
		expect(explorerSubject({ user: {} }, 'authenticated')).toBeUndefined();
	});
});
