import { getConfig } from '../config';

/**
 * Whether Stage offers sign-in: true when the Keycloak host, realm and client id are all present. Startup refuses
 * partial Keycloak settings, so a running Stage has all of them or none, and this holds in the browser as well as
 * on the server. Reads only the public runtime config, never the client secret.
 */
export const isSignInOn = (): boolean => {
	const { NEXT_PUBLIC_KEYCLOAK_CLIENT_ID, NEXT_PUBLIC_KEYCLOAK_HOST, NEXT_PUBLIC_KEYCLOAK_REALM } = getConfig();
	return Boolean(NEXT_PUBLIC_KEYCLOAK_CLIENT_ID && NEXT_PUBLIC_KEYCLOAK_HOST && NEXT_PUBLIC_KEYCLOAK_REALM);
};
