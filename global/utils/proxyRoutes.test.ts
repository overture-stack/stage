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
