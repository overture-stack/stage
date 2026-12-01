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

import { getConfig } from '@/global/config';

import type { KeycloakTokenResponse, TokenRequestResult } from './keycloakRenewal';
import { endKeycloakSession, requestKeycloakTokens, revokeKeycloakRefreshToken } from './keycloakUtils';
import { processWide } from './processWide';

/** The tokens of one management sign-in, kept on the server and sent only to Usher's Management API. */
export type ManagementTokens = {
	accessExpiresAtMs: number;
	accessToken: string;
	refreshToken: string;
	/** Absent when Keycloak gave the refresh token no expiry of its own. */
	refreshExpiresAtMs?: number;
	/** The Keycloak subject the management sign-in was made as, always the Stage session's own. */
	subject: string;
};

/** Whether a management session has an access token to send now, needs a management sign-in, or cannot tell. */
export type ManagementAccess =
	{ accessToken: string; status: 'current' } | { status: 'missing' } | { status: 'unavailable' };

type StoredSession = ManagementTokens & { lastUsedMs: number };

type KeycloakResult = { ok: true } | { ok: false; reason: string };

/** What a store needs from outside it, injected so tests can drive time and Keycloak. */
export type ManagementSessionStoreDependencies = {
	/** Ends the Keycloak session a refresh token belongs to, as signing out does. */
	endSession: (refreshToken: string) => Promise<KeycloakResult>;
	/** How long a failed management sign-in keeps a page from starting another by itself. */
	failureLifetimeMs: number;
	/** How long a session may go unused before it is forgotten, matching Stage's own idle limit. */
	idleLimitMs: number;
	nowMs: () => number;
	/** How long before the access token's expiry it is renewed. */
	renewalMarginMs: number;
	renew: (refreshToken: string) => Promise<TokenRequestResult>;
	/** Revokes a refresh token without ending the Keycloak session, for a token a newer sign-in replaced. */
	revoke: (refreshToken: string) => Promise<KeycloakResult>;
};

const logManagementSessionEvent = (fields: {
	event: string;
	outcome: string;
	reason: string;
	subject?: string;
}): void => {
	console.error(JSON.stringify({ ...fields, timestamp: new Date().toISOString() }));
};

/**
 * A management session's tokens from a Keycloak token response, with expiries counted from `nowMs`.
 */
export const tokensFromResponse = (
	tokens: KeycloakTokenResponse & { refresh_token: string },
	subject: string,
	nowMs: number,
): ManagementTokens => ({
	accessExpiresAtMs: nowMs + tokens.expires_in * 1000,
	accessToken: tokens.access_token,
	refreshToken: tokens.refresh_token,
	// Keycloak answers 0 for a refresh token whose life is bound only to the session.
	refreshExpiresAtMs: tokens.refresh_expires_in ? nowMs + tokens.refresh_expires_in * 1000 : undefined,
	subject,
});

/**
 * Creates the per-process store of management sessions, each keyed by the random id a Stage session carries and
 * holding that session's management tokens. Nothing here reaches a browser.
 *
 * Renewals are serialized per management session, and separately from the Stage session's own renewals, so each
 * refresh token is presented once, as a realm rotating refresh tokens requires. A renewal may not keep a step-up's
 * sign-in level or time. If Keycloak lowers `acr` on refresh, the Controller asks for another step-up: the person
 * pays a sign-in and gains no access.
 *
 * The store is per process, so a deployment of several copies has to keep each person on one copy, as
 * `docs/deployment.md` describes. A restart empties it, so the person's next management call needs a new
 * management sign-in.
 */
export const createManagementSessionStore = ({
	endSession,
	failureLifetimeMs,
	idleLimitMs,
	nowMs,
	renew,
	renewalMarginMs,
	revoke,
}: ManagementSessionStoreDependencies) => {
	const sessions = new Map<string, StoredSession>();
	const renewals = new Map<string, Promise<ManagementAccess>>();
	const failures = new Map<string, number>();

	const isExpired = (session: StoredSession, now: number): boolean =>
		now - session.lastUsedMs > idleLimitMs ||
		(session.refreshExpiresAtMs !== undefined && now >= session.refreshExpiresAtMs);

	const forgetExpired = (now: number): void => {
		sessions.forEach((session, id) => {
			if (isExpired(session, now)) {
				sessions.delete(id);
			}
		});
		failures.forEach((atMs, id) => {
			if (now - atMs >= failureLifetimeMs) {
				failures.delete(id);
			}
		});
	};

	const settleKeycloakCall = (call: Promise<KeycloakResult>, event: string, subject: string): void => {
		call
			.catch((): KeycloakResult => ({ ok: false, reason: 'request_failed' }))
			.then((result) => {
				if (!result.ok) {
					logManagementSessionEvent({ event, outcome: 'failure', reason: result.reason, subject });
				}
			});
	};

	const renewSession = async (id: string, session: StoredSession): Promise<ManagementAccess> => {
		const result = await renew(session.refreshToken).catch((): TokenRequestResult => ({
			ok: false,
			outcome: 'unavailable',
			reason: 'request_failed',
		}));
		// A sign-out, or a newer sign-in, may have replaced the session while Keycloak answered; neither is undone.
		const isStillStored = sessions.get(id) === session;
		if (result.ok && isStillStored) {
			const renewed = tokensFromResponse(
				{ ...result.tokens, refresh_token: result.tokens.refresh_token ?? session.refreshToken },
				session.subject,
				nowMs(),
			);
			sessions.set(id, { ...renewed, lastUsedMs: session.lastUsedMs });
			return { accessToken: renewed.accessToken, status: 'current' };
		}
		if (result.ok) {
			return { status: 'missing' };
		}
		if (result.outcome === 'refused') {
			logManagementSessionEvent({
				event: 'management.renewal_refused',
				outcome: 'failure',
				reason: result.reason,
				subject: session.subject,
			});
			if (isStillStored) {
				sessions.delete(id);
			}
			return { status: 'missing' };
		}
		logManagementSessionEvent({
			event: 'management.renewal_unavailable',
			outcome: 'failure',
			reason: result.reason,
			subject: session.subject,
		});
		return nowMs() < session.accessExpiresAtMs
			? { accessToken: session.accessToken, status: 'current' }
			: { status: 'unavailable' };
	};

	const startRenewal = (id: string, session: StoredSession): Promise<ManagementAccess> => {
		const renewal = renewSession(id, session).finally(() => renewals.delete(id));
		renewals.set(id, renewal);
		return renewal;
	};

	return {
		/** Clears a recorded failure, as starting a sign-in the person asked for does. */
		clearFailure: (id: string): void => {
			failures.delete(id);
		},

		/** The access token to send for a management session now, renewing it first when due. */
		current: (id: string): Promise<ManagementAccess> => {
			const now = nowMs();
			forgetExpired(now);
			const session = sessions.get(id);
			if (!session) {
				return Promise.resolve({ status: 'missing' });
			}
			session.lastUsedMs = now;
			if (now < session.accessExpiresAtMs - renewalMarginMs) {
				return Promise.resolve({ accessToken: session.accessToken, status: 'current' });
			}
			return renewals.get(id) ?? startRenewal(id, session);
		},

		/** Ends a management session, as signing out of Stage or a Stage session ending does. */
		end: (id: string): void => {
			const session = sessions.get(id);
			sessions.delete(id);
			failures.delete(id);
			if (session) {
				settleKeycloakCall(endSession(session.refreshToken), 'management.logout_failed', session.subject);
			}
		},

		/** Whether a management sign-in for the session failed recently, so a page asks before starting another. */
		hasRecentFailure: (id: string): boolean => {
			forgetExpired(nowMs());
			return failures.has(id);
		},

		/** Whether the session holds management tokens, without renewing them. */
		hasTokens: (id: string): boolean => {
			forgetExpired(nowMs());
			return sessions.has(id);
		},

		/** Records that a management sign-in for the session failed. */
		recordFailure: (id: string): void => {
			failures.set(id, nowMs());
		},

		/**
		 * Stores the tokens of a completed management sign-in, replacing any the session held, and revokes the
		 * replaced refresh token, so only the newest sign-in's tokens can be used or renewed.
		 */
		replace: (id: string, tokens: ManagementTokens): void => {
			const replaced = sessions.get(id);
			sessions.set(id, { ...tokens, lastUsedMs: nowMs() });
			failures.delete(id);
			if (replaced && replaced.refreshToken !== tokens.refreshToken) {
				settleKeycloakCall(revoke(replaced.refreshToken), 'management.revocation_failed', replaced.subject);
			}
		},
	};
};

/** A store of management sessions. */
export type ManagementSessionStore = ReturnType<typeof createManagementSessionStore>;

const MANAGEMENT_SIGN_IN_FAILURE_LIFETIME_MS = 15 * 60 * 1000;
const MANAGEMENT_RENEWAL_MARGIN_MS = 60 * 1000;

/** This process's management sessions. */
export const managementSessions: ManagementSessionStore = processWide('managementSessions', () =>
	createManagementSessionStore({
		endSession: endKeycloakSession,
		failureLifetimeMs: MANAGEMENT_SIGN_IN_FAILURE_LIFETIME_MS,
		idleLimitMs: getConfig().SESSION_IDLE_TIMEOUT_SECONDS * 1000,
		nowMs: () => Date.now(),
		renew: requestKeycloakTokens,
		renewalMarginMs: MANAGEMENT_RENEWAL_MARGIN_MS,
		revoke: revokeKeycloakRefreshToken,
	}),
);
