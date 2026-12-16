import { INTERNAL_API_PROXY } from './constants';
import { buildProxyRoutes, findProxyRoute, isMethodAllowed } from './proxyRoutes';

const routes = buildProxyRoutes({ arrangerApi: 'http://arranger.test' });

describe('findProxyRoute', () => {
	it('sends Arranger requests to the configured Arranger, resent once after a renewal', () => {
		const route = findProxyRoute(`${INTERNAL_API_PROXY.PROTECTED_ARRANGER}/graphql`, routes);

		expect(route?.target).toBe('http://arranger.test');
		expect(route?.resend).toBe('safe');
	});

	it('sends every request outside Arranger once only', () => {
		const others = routes.filter((route) => route.prefix !== INTERNAL_API_PROXY.PROTECTED_ARRANGER);

		expect(others.length).toBeGreaterThan(0);
		expect(others.every((route) => route.resend === 'never')).toBe(true);
	});

	it("routes no request to Keycloak's token endpoint", () => {
		expect(findProxyRoute('/api/protected/keycloak/token', routes)).toBeUndefined();
	});

	it('routes no path outside the declared prefixes', () => {
		expect(findProxyRoute('/api/protected/elsewhere', routes)).toBeUndefined();
		expect(findProxyRoute(undefined, routes)).toBeUndefined();
	});
});

describe('isMethodAllowed', () => {
	const keycloakApiKeys = findProxyRoute(INTERNAL_API_PROXY.PROTECTED_KEYCLOAK_APIKEY_ENDPOINT, routes);

	it('forwards listing and revoking of Keycloak API keys', () => {
		expect(keycloakApiKeys && isMethodAllowed(keycloakApiKeys, 'GET')).toBe(true);
		expect(keycloakApiKeys && isMethodAllowed(keycloakApiKeys, 'DELETE')).toBe(true);
	});

	it('refuses creating a Keycloak API key', () => {
		expect(keycloakApiKeys && isMethodAllowed(keycloakApiKeys, 'POST')).toBe(false);
	});

	it('forwards every method on a route that declares no methods', () => {
		const arranger = findProxyRoute(INTERNAL_API_PROXY.PROTECTED_ARRANGER, routes);

		expect(arranger && isMethodAllowed(arranger, 'POST')).toBe(true);
	});
});

describe('the Usher Management API route', () => {
	const withManagement = buildProxyRoutes({
		arrangerApi: 'http://arranger.test',
		isManagementOn: true,
		usherManagementApi: 'http://controller.test',
	});
	const management = findProxyRoute(`${INTERNAL_API_PROXY.PROTECTED_USHER_MANAGEMENT}/admin/audit`, withManagement);

	it('exists when management is on and the Management API address is configured', () => {
		expect(management?.target).toBe('http://controller.test');
	});

	it('is absent when management is on without a Management API address', () => {
		const withoutAddress = buildProxyRoutes({ arrangerApi: 'http://arranger.test', isManagementOn: true });

		expect(
			findProxyRoute(`${INTERNAL_API_PROXY.PROTECTED_USHER_MANAGEMENT}/admin/audit`, withoutAddress),
		).toBeUndefined();
	});

	it('is absent when management is off, even with a Management API address configured', () => {
		const managementOff = buildProxyRoutes({
			arrangerApi: 'http://arranger.test',
			isManagementOn: false,
			usherManagementApi: 'http://controller.test',
		});

		expect(
			findProxyRoute(`${INTERNAL_API_PROXY.PROTECTED_USHER_MANAGEMENT}/admin/audit`, managementOff),
		).toBeUndefined();
	});

	it('sends each request once, with the management credential, and lets a Bearer challenge reach the page', () => {
		expect(management?.resend).toBe('never');
		expect(management?.credential).toBe('management');
		expect(management?.relayBearerChallenge).toBe(true);
	});

	it('checks each request against the operations called by the management UI', () => {
		expect(management?.checkOperation?.('admin/resources', 'GET')).toEqual({ allowed: true });
		expect(management?.checkOperation?.('admin/audit', 'GET')).toEqual({ allowed: false, status: 404 });
		expect(management?.checkOperation?.('exchange', 'POST')).toEqual({ allowed: false, status: 404 });
	});

	it('leaves the other routes on the session credential, with no challenge relayed', () => {
		const others = withManagement.filter((route) => route !== management);

		expect(others.every((route) => route.credential === 'session' && !route.relayBearerChallenge)).toBe(true);
	});
});
