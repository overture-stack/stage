import { INTERNAL_API_PROXY, KEYCLOAK_API_KEY_ENDPOINT } from './constants';
import { checkManagementOperation, OperationCheck } from './usherManagementOperations';

/**
 * How the protected proxy handles requests under one path prefix. `resend` is `safe` only where sending a request
 * a second time changes nothing, since HTTP methods cannot tell: Arranger's GraphQL reads are POSTs, and so is
 * creating an API key. `methods`, when present, lists the only methods forwarded.
 */
export type ProxyRoute = {
	/** Decides from the path below the prefix and the method together, in place of `methods`. */
	checkOperation?: (path: string, method: string | undefined) => OperationCheck;
	/** How the person's credential for the upstream is obtained. */
	credential: 'management' | 'session';
	methods?: string[];
	prefix: string;
	/** Lets the upstream's Bearer `WWW-Authenticate` challenge reach the page. */
	relayBearerChallenge?: boolean;
	resend: 'never' | 'safe';
	target: string;
};

/**
 * The protected proxy's routes. Keycloak's token endpoint has none: the page never obtains a token. Keycloak API
 * keys can be listed and revoked but not created. The Usher Management API route exists only when management is on
 * and `USHER_MANAGEMENT_API_URL` is set. It forwards only the operations called by Usher's management UI, and Stage's
 * own, and sends each request once.
 */
export const buildProxyRoutes = ({
	arrangerApi,
	isManagementOn = false,
	usherManagementApi = '',
}: {
	arrangerApi: string;
	isManagementOn?: boolean;
	usherManagementApi?: string;
}): ProxyRoute[] => [
	{ credential: 'session', prefix: INTERNAL_API_PROXY.PROTECTED_ARRANGER, resend: 'safe', target: arrangerApi },
	{
		credential: 'session',
		methods: ['DELETE', 'GET'],
		prefix: INTERNAL_API_PROXY.PROTECTED_KEYCLOAK_APIKEY_ENDPOINT,
		resend: 'never',
		target: KEYCLOAK_API_KEY_ENDPOINT,
	},
	...(isManagementOn && usherManagementApi
		? [
				{
					checkOperation: checkManagementOperation,
					credential: 'management' as const,
					prefix: INTERNAL_API_PROXY.PROTECTED_USHER_MANAGEMENT,
					relayBearerChallenge: true,
					resend: 'never' as const,
					target: usherManagementApi,
				},
			]
		: []),
];

/** The route whose prefix starts `url`, or undefined when the proxy forwards nothing there. */
export const findProxyRoute = (url: string | undefined, routes: ProxyRoute[]): ProxyRoute | undefined =>
	routes.find((route) => url?.startsWith(route.prefix));

/** Whether `route` forwards requests made with `method`. */
export const isMethodAllowed = (route: ProxyRoute, method: string | undefined): boolean =>
	route.methods ? route.methods.includes(method ?? '') : true;
