import { isSignInOn } from './isSignInOn';

let mockConfig: Record<string, string> = {};
jest.mock('../config', () => ({
	getConfig: () => mockConfig,
}));

const keycloakSettings = {
	NEXT_PUBLIC_KEYCLOAK_CLIENT_ID: 'webclient',
	NEXT_PUBLIC_KEYCLOAK_HOST: 'https://keycloak.example.org',
	NEXT_PUBLIC_KEYCLOAK_REALM: 'overture',
};

describe('isSignInOn', () => {
	it('is on when the Keycloak host, realm and client id are all present', () => {
		mockConfig = { ...keycloakSettings };

		expect(isSignInOn()).toBe(true);
	});

	it('is off when none of the Keycloak settings is present', () => {
		mockConfig = {
			NEXT_PUBLIC_KEYCLOAK_CLIENT_ID: '',
			NEXT_PUBLIC_KEYCLOAK_HOST: '',
			NEXT_PUBLIC_KEYCLOAK_REALM: '',
		};

		expect(isSignInOn()).toBe(false);
	});

	it.each(Object.keys(keycloakSettings))('is off when %s is missing', (name) => {
		mockConfig = { ...keycloakSettings, [name]: '' };

		expect(isSignInOn()).toBe(false);
	});

	it('does not depend on any sign-in provider setting', () => {
		mockConfig = { NEXT_PUBLIC_AUTH_PROVIDER: 'keycloak' };

		expect(isSignInOn()).toBe(false);
	});
});
