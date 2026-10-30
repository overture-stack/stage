import { SESSION_ENDED, SESSION_ENDED_HEADER } from './constants';

/**
 * What a failed protected-proxy answer means for the explorer: the session has ended; the person is refused (401),
 * which after the proxy's forced renewal is final for that access token; the person has no access to the catalogue
 * (403); Keycloak is unavailable to renew; or access can't be confirmed right now, as the bridge answers when it
 * cannot reach the access service.
 */
export type AccessProblem = 'forbidden' | 'identity-unavailable' | 'refused' | 'session-ended' | 'unconfirmed';

/** Whether the person has been refused access, so the app has nothing to show them but signing out. */
export const isAccessDenied = (problem: AccessProblem | undefined): boolean =>
	problem === 'forbidden' || problem === 'refused';

/** The problems after which the explorer sends nothing more for the same person. */
export const isFinalAccessProblem = (problem: AccessProblem): boolean =>
	problem === 'forbidden' || problem === 'refused' || problem === 'session-ended';

/** Classifies a failed Arranger answer from its status, headers and body. */
export const classifyProxyFailure = (
	status: number | undefined,
	header: (name: string) => string | undefined | null,
	body?: unknown,
): AccessProblem | 'other' => {
	if (status === 401) {
		return header(SESSION_ENDED_HEADER) === 'ended' ? 'session-ended' : 'refused';
	}
	if (status === 403) {
		return 'forbidden';
	}
	if (status === 503) {
		return (body as { error?: unknown })?.error === 'identity_provider_unavailable' ? 'identity-unavailable' : 'unconfirmed';
	}
	return 'other';
};

/**
 * Whose results the explorer shows: the signed-in person's id, `signed-out` for anyone not signed in, or undefined
 * while the session loads. Everything the explorer fetched is keyed to this, so it never outlives a change of person.
 */
export const explorerSubject = (session: any, status: string): string | undefined => {
	if (status === 'loading') {
		return undefined;
	}
	if (status !== 'authenticated' || session?.error === SESSION_ENDED) {
		return 'signed-out';
	}
	return session?.user?.id || undefined;
};
