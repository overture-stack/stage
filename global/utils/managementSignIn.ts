/*
 *
 * Copyright (c) 2026 The Ontario Institute for Cancer Research. All rights reserved
 *
 *  This program and the accompanying materials are made available under the terms of
 *  the GNU Affero General Public License v3.0. You should have received a copy of the
 *  GNU Affero General Public License along with this program.
 *   If not, see <http://www.gnu.org/licenses/>.
 *
 *  THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY
 *  EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES
 *  OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT
 *  SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT,
 *  INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED
 *  TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS;
 *  OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER
 *  IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN
 *  ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 *
 */

import { errors, generators, Issuer } from 'openid-client';

import { getConfig } from '@/global/config';
import { KEYCLOAK_URL_ISSUER } from '@/global/utils/constants';

import type { RequestManagementSession } from './authOptions';
import type { ManagementSessionStore } from './managementSessions';
import { tokensFromResponse } from './managementSessions';
import {
	MANAGEMENT_CALLBACK_PATH,
	MANAGEMENT_SIGN_IN_LEVELS,
	MANAGEMENT_SIGN_IN_ROUTES_PATH,
	ManagementSignInLevel,
} from './managementSignInUrl';
import { processWide } from './processWide';

/**
 * The scope a management sign-in requests. In Keycloak it is an optional client scope that adds Usher's Controller
 * as the token's audience.
 */
export const USHER_MANAGEMENT_SCOPE = 'usher-management-api';

/** How long a management sign-in may take, from leaving Stage to returning, before its return is refused. */
export const MANAGEMENT_SIGN_IN_LIFETIME_MS = 10 * 60 * 1000;

/** How many management sign-ins one management session may have in progress at once. */
export const MAX_PENDING_SIGN_INS_PER_SESSION = 5;

// Keycloak's errors when a silent sign-in needs the person's input. On one of these, the sign-in restarts once,
// allowed to prompt.
const SILENT_SIGN_IN_ERRORS = ['consent_required', 'interaction_required', 'login_required'];

/** The parts of an OpenID Connect client a management sign-in uses, as openid-client's `Client` provides them. */
export type ManagementOidcClient = {
	authorizationUrl: (parameters: Record<string, string | undefined>) => string;
	callback: (
		redirectUri: string,
		parameters: Record<string, string | undefined>,
		checks: { code_verifier: string; max_age?: number; nonce: string; response_type: 'code'; state: string },
	) => Promise<{
		access_token?: string;
		claims: () => { acr?: unknown; sub: string };
		expires_in?: number;
		refresh_expires_in?: unknown;
		refresh_token?: string;
	}>;
};

/** What a management sign-in asks Keycloak for, and where the person returns afterwards. */
export type ManagementSignInRequest = {
	acrValues?: ManagementSignInLevel;
	maxAgeSeconds?: number;
	returnTo: string;
};

type PendingSignIn = ManagementSignInRequest & {
	codeVerifier: string;
	managementSessionId: string;
	nonce: string;
	silent: boolean;
	startedAtMs: number;
};

/**
 * Creates the per-process record of management sign-ins in progress, each kept under its `state` for `lifetimeMs`
 * and given back once. A management session keeps at most `maxPerSession` in progress, its oldest dropped first, so
 * one browser cannot fill the record.
 */
export const createPendingSignIns = ({
	lifetimeMs,
	maxPerSession,
	nowMs,
}: {
	lifetimeMs: number;
	maxPerSession: number;
	nowMs: () => number;
}) => {
	const pending = new Map<string, PendingSignIn>();

	const forgetExpired = (now: number): void => {
		pending.forEach((signIn, state) => {
			if (now - signIn.startedAtMs >= lifetimeMs) {
				pending.delete(state);
			}
		});
	};

	// The record keeps insertion order, so a session's first entries are its oldest.
	const forgetOldestBeyondLimit = (managementSessionId: string): void => {
		const sessionStates = [...pending.entries()]
			.filter(([, signIn]) => signIn.managementSessionId === managementSessionId)
			.map(([state]) => state);
		sessionStates.slice(0, Math.max(0, sessionStates.length - maxPerSession)).forEach((state) => pending.delete(state));
	};

	return {
		add: (state: string, signIn: Omit<PendingSignIn, 'startedAtMs'>): void => {
			forgetExpired(nowMs());
			pending.set(state, { ...signIn, startedAtMs: nowMs() });
			forgetOldestBeyondLimit(signIn.managementSessionId);
		},
		/** The sign-in started under `state`, removed so it cannot be completed twice; absent once expired. */
		take: (state: string): PendingSignIn | undefined => {
			forgetExpired(nowMs());
			const signIn = pending.get(state);
			pending.delete(state);
			return signIn;
		},
	};
};

/** A record of management sign-ins in progress. */
export type PendingSignIns = ReturnType<typeof createPendingSignIns>;

/**
 * The path, query and fragment of `returnTo` when it names a page on Stage's own origin, else `/`. Parsed as a
 * browser would, so any value a browser would resolve to another origin, however spelled, is never followed. The
 * path returned is checked the same way, since a path can itself name another origin (`//host` is one).
 */
export const safeReturnPath = (returnTo: unknown, publicOrigin: string): string => {
	if (typeof returnTo !== 'string') {
		return '/';
	}
	try {
		const url = new URL(returnTo, publicOrigin);
		const path = `${url.pathname}${url.search}${url.hash}`;
		const stays = url.origin === publicOrigin && new URL(path, publicOrigin).origin === publicOrigin;
		return stays ? path : '/';
	} catch {
		return '/';
	}
};

/** The `state` values Stage itself issues: openid-client's `generators.state()` output, base64url. */
const STATE_SHAPE = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * Whether a callback's `state` has the shape Stage issues. Anything else is refused before it names a cookie,
 * since it would otherwise be written into a `Set-Cookie` header.
 */
export const isIssuedStateShape = (state: unknown): state is string =>
	typeof state === 'string' && STATE_SHAPE.test(state);

const singleValue = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

const isSignInLevel = (value: string): value is ManagementSignInLevel =>
	(MANAGEMENT_SIGN_IN_LEVELS as readonly string[]).includes(value);

/**
 * Reads a browser's request for a management sign-in. Only the realm's sign-in levels and a whole number of
 * seconds are passed on to Keycloak; anything else is refused, so a page cannot add its own parameters to the
 * sign-in. An unsafe `returnTo` becomes `/`.
 */
export const parseSignInRequest = (
	query: Partial<Record<string, string | string[]>>,
	publicOrigin: string,
): { ok: true; request: ManagementSignInRequest } | { ok: false; reason: string } => {
	const acrValues = singleValue(query.acr_values);
	const maxAge = singleValue(query.max_age);
	if (acrValues !== undefined && !isSignInLevel(acrValues)) {
		return { ok: false, reason: 'unknown_sign_in_level' };
	}
	if (maxAge !== undefined && !/^\d{1,9}$/.test(maxAge)) {
		return { ok: false, reason: 'malformed_max_age' };
	}
	return {
		ok: true,
		request: {
			acrValues,
			maxAgeSeconds: maxAge === undefined ? undefined : Number(maxAge),
			returnTo: safeReturnPath(singleValue(query.returnTo), publicOrigin),
		},
	};
};

/**
 * Starts a management sign-in: records it under a fresh `state` with its PKCE verifier and nonce, and gives the
 * Keycloak address to send the browser to. A sign-in asking for no level is silent, so Keycloak answers without
 * asking the person anything when its own session allows.
 */
export const startManagementSignIn = ({
	client,
	managementSessionId,
	pending,
	request,
	silent,
}: {
	client: ManagementOidcClient;
	managementSessionId: string;
	pending: PendingSignIns;
	request: ManagementSignInRequest;
	silent: boolean;
}): { authorizationUrl: string; state: string } => {
	const state = generators.state();
	const nonce = generators.nonce();
	const codeVerifier = generators.codeVerifier();
	pending.add(state, { ...request, codeVerifier, managementSessionId, nonce, silent });
	return {
		authorizationUrl: client.authorizationUrl({
			acr_values: request.acrValues,
			code_challenge: generators.codeChallenge(codeVerifier),
			code_challenge_method: 'S256',
			max_age: request.maxAgeSeconds === undefined ? undefined : String(request.maxAgeSeconds),
			nonce,
			prompt: silent ? 'none' : undefined,
			response_type: 'code',
			scope: `openid ${USHER_MANAGEMENT_SCOPE}`,
			state,
		}),
		state,
	};
};

/**
 * How a management sign-in's return ends: refused outright, with nowhere trusted to return to; started again as
 * one that may ask the person; failed, returning the person to a page that offers to sign in again; or completed.
 */
export type ManagementSignInOutcome =
	| { reason: string; status: 'refused' }
	| { request: ManagementSignInRequest; status: 'restart' }
	| { reason: string; returnTo: string; status: 'failed' }
	| { returnTo: string; status: 'completed' };

const meetsLevel = (acr: unknown, required: ManagementSignInLevel): boolean =>
	typeof acr === 'string' &&
	isSignInLevel(acr) &&
	MANAGEMENT_SIGN_IN_LEVELS.indexOf(acr) >= MANAGEMENT_SIGN_IN_LEVELS.indexOf(required);

const callbackFailureReason = (error: unknown): string =>
	error instanceof errors.OPError ? (error.error ?? 'op_error') : 'response_not_valid';

/**
 * Completes a management sign-in on its return from Keycloak, accepting it only when:
 *
 * - the browser holds the marker cookie set when this `state`'s sign-in started;
 * - the sign-in is known, unexpired and unused;
 * - it was started for the Stage session reading it;
 * - Keycloak's answer passes openid-client's checks of the issuer, the PKCE verifier, and the ID token's signature,
 *   audience, nonce and `max_age`;
 * - the ID token names the Stage session's own subject;
 * - it reached any level asked for.
 *
 * Its tokens then replace the management session's.
 */
export const completeManagementSignIn = async ({
	client,
	hasStateMarker,
	managementSession,
	nowMs,
	pending,
	query,
	redirectUri,
	sessions,
}: {
	client: ManagementOidcClient;
	hasStateMarker: (state: string) => boolean;
	managementSession: RequestManagementSession | undefined;
	nowMs: number;
	pending: PendingSignIns;
	query: Partial<Record<string, string | string[]>>;
	redirectUri: string;
	sessions: ManagementSessionStore;
}): Promise<ManagementSignInOutcome> => {
	const state = singleValue(query.state);
	if (state === undefined || !hasStateMarker(state)) {
		return { reason: 'state_not_started_here', status: 'refused' };
	}
	const signIn = pending.take(state);
	if (!signIn) {
		return { reason: 'unknown_or_expired_state', status: 'refused' };
	}

	const fail = (reason: string): ManagementSignInOutcome => {
		if (managementSession) {
			sessions.recordFailure(managementSession.id);
		}
		return { reason, returnTo: signIn.returnTo, status: 'failed' };
	};
	const request: ManagementSignInRequest = {
		acrValues: signIn.acrValues,
		maxAgeSeconds: signIn.maxAgeSeconds,
		returnTo: signIn.returnTo,
	};

	if (managementSession?.id !== signIn.managementSessionId) {
		return fail('started_by_another_session');
	}
	const error = singleValue(query.error);
	if (error !== undefined) {
		return signIn.silent && SILENT_SIGN_IN_ERRORS.includes(error) ? { request, status: 'restart' } : fail(error);
	}

	const parameters = Object.fromEntries(
		Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
	);
	const tokens = await client
		.callback(redirectUri, parameters, {
			code_verifier: signIn.codeVerifier,
			max_age: signIn.maxAgeSeconds,
			nonce: signIn.nonce,
			response_type: 'code',
			state,
		})
		.then((tokenSet) => ({ ok: true as const, tokenSet }))
		.catch((callbackError: unknown) => ({ ok: false as const, reason: callbackFailureReason(callbackError) }));
	if (!tokens.ok) {
		return fail(tokens.reason);
	}

	const { access_token, expires_in, refresh_expires_in, refresh_token } = tokens.tokenSet;
	const claims = tokens.tokenSet.claims();
	if (claims.sub !== managementSession.subject) {
		return fail('signed_in_as_another_person');
	}
	if (signIn.acrValues !== undefined && !meetsLevel(claims.acr, signIn.acrValues)) {
		return fail('sign_in_level_not_reached');
	}
	if (!access_token || !refresh_token || typeof expires_in !== 'number') {
		return fail('tokens_incomplete');
	}

	sessions.replace(
		managementSession.id,
		tokensFromResponse(
			{
				access_token,
				expires_in,
				refresh_expires_in: typeof refresh_expires_in === 'number' ? refresh_expires_in : undefined,
				refresh_token,
			},
			managementSession.subject,
			nowMs,
		),
	);
	return { returnTo: signIn.returnTo, status: 'completed' };
};

/** Where Keycloak returns a management sign-in, on Stage's public origin. */
export const managementRedirectUri = (): string =>
	new URL(MANAGEMENT_CALLBACK_PATH, getConfig().NEXTAUTH_PUBLIC_URL).href;

let discoveredClient: Promise<ManagementOidcClient> | undefined;

/**
 * Stage's client at Keycloak for management sign-ins, from the realm's discovery document, discovered once per
 * process. A failed discovery is not kept, so the next sign-in tries again.
 */
export const getManagementOidcClient = (): Promise<ManagementOidcClient> => {
	if (!discoveredClient) {
		const { KEYCLOAK_CLIENT_SECRET, NEXT_PUBLIC_KEYCLOAK_CLIENT_ID } = getConfig();
		discoveredClient = Issuer.discover(KEYCLOAK_URL_ISSUER)
			.then(
				(issuer) =>
					new issuer.Client({
						client_id: NEXT_PUBLIC_KEYCLOAK_CLIENT_ID,
						client_secret: KEYCLOAK_CLIENT_SECRET,
						redirect_uris: [managementRedirectUri()],
						response_types: ['code'],
					}),
			)
			.catch((error) => {
				discoveredClient = undefined;
				throw error;
			});
	}
	return discoveredClient;
};

/** This process's management sign-ins in progress. */
export const pendingSignIns: PendingSignIns = processWide('pendingSignIns', () =>
	createPendingSignIns({
		lifetimeMs: MANAGEMENT_SIGN_IN_LIFETIME_MS,
		maxPerSession: MAX_PENDING_SIGN_INS_PER_SESSION,
		nowMs: () => Date.now(),
	}),
);

/** Stage's public origin, which every `returnTo` must name. */
export const publicOrigin = (): string => new URL(getConfig().NEXTAUTH_PUBLIC_URL).origin;

/** The name of the cookie marking the browser that started the management sign-in under `state`. */
export const signInMarkerCookieName = (state: string): string => `stage-management-signin-${state}`;

/**
 * The `Set-Cookie` value setting or clearing the marker of the browser that started a sign-in. Only the
 * management sign-in routes receive it, scripts cannot read it, and it expires with the sign-in.
 */
export const signInMarkerCookie = (state: string, action: 'clear' | 'set'): string =>
	[
		`${signInMarkerCookieName(state)}=${action === 'set' ? '1' : ''}`,
		'HttpOnly',
		`Max-Age=${action === 'set' ? MANAGEMENT_SIGN_IN_LIFETIME_MS / 1000 : 0}`,
		`Path=${MANAGEMENT_SIGN_IN_ROUTES_PATH}`,
		'SameSite=Lax',
		...(publicOrigin().startsWith('https:') ? ['Secure'] : []),
	].join('; ');

/** Writes a management sign-in event as one line of JSON, never with a token. */
export const logManagementSignInEvent = (fields: {
	event: string;
	outcome: string;
	reason?: string;
	subject?: string;
}): void => {
	console.error(JSON.stringify({ ...fields, timestamp: new Date().toISOString() }));
};
