import { EGO_API_KEY_ENDPOINT, EGO_SCOPES_ENDPOINT, INTERNAL_API_PROXY, KEYCLOAK_API_KEY_ENDPOINT } from './constants';

/**
 * How the protected proxy handles requests under one path prefix. `resend` is `safe` only where sending a request
 * a second time changes nothing, since HTTP methods cannot tell: Arranger's GraphQL reads are POSTs, and so is
 * creating an API key. `methods`, when present, lists the only methods forwarded.
 */
export type ProxyRoute = {
	methods?: string[];
	prefix: string;
	resend: 'never' | 'safe';
	target: string;
};

/**
 * The protected proxy's routes. Keycloak's token endpoint has none: the page never obtains a token. Keycloak API
 * keys can be listed and revoked but not created, until API keys return with Usher's integration.
 */
export const buildProxyRoutes = ({ arrangerApi }: { arrangerApi: string }): ProxyRoute[] => [
	{ prefix: INTERNAL_API_PROXY.PROTECTED_ARRANGER, resend: 'safe', target: arrangerApi },
	{ prefix: INTERNAL_API_PROXY.PROTECTED_EGO_APIKEY_ENDPOINT, resend: 'never', target: EGO_API_KEY_ENDPOINT },
	{ prefix: INTERNAL_API_PROXY.PROTECTED_EGO_API_SCOPES_ENDPOINT, resend: 'never', target: EGO_SCOPES_ENDPOINT },
	{
		methods: ['DELETE', 'GET'],
		prefix: INTERNAL_API_PROXY.PROTECTED_KEYCLOAK_APIKEY_ENDPOINT,
		resend: 'never',
		target: KEYCLOAK_API_KEY_ENDPOINT,
	},
];

/** The route whose prefix starts `url`, or undefined when the proxy forwards nothing there. */
export const findProxyRoute = (url: string | undefined, routes: ProxyRoute[]): ProxyRoute | undefined =>
	routes.find((route) => url?.startsWith(route.prefix));

/** Whether `route` forwards requests made with `method`. */
export const isMethodAllowed = (route: ProxyRoute, method: string | undefined): boolean =>
	route.methods ? route.methods.includes(method ?? '') : true;
