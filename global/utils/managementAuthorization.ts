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

import type { IncomingMessage, ServerResponse } from 'http';
import type { NextApiRequest, NextApiResponse } from 'next';
import { getServerSession } from 'next-auth/next';

import { AUTH_PROVIDER, SESSION_ENDED } from '@/global/utils/constants';

import { getAuthOptions, getRequestManagementSession } from './authOptions';
import { managementSessions } from './managementSessions';
import { managementSignInUrl } from './managementSignInUrl';
import type { ProxyAuthorization } from './protectedProxyAuth';

/**
 * What the protected proxy does with a Management API request: the same outcomes as any protected route (forward,
 * refused, unavailable), plus `signInRequired` when the person has no management sign-in yet.
 */
export type ManagementAuthorization = ProxyAuthorization | { status: 'signInRequired' };

/**
 * The credential the protected proxy sends to Usher's Management API for the signed-in person: the access token of
 * their management sign-in, renewed if due. Only the Management API receives it; the Stage session's own token
 * never goes there.
 *
 * A request without a Keycloak session, or with an ended one, is refused, since the Management API acts only for
 * a person. A session with no management sign-in, or whose management tokens Keycloak no longer renews, needs one.
 * When Keycloak cannot be reached to renew an expired management token, the proxy answers that the service is
 * unavailable rather than forwarding anything.
 */
export const getManagementAuthorization = async (
	req: NextApiRequest,
	res: NextApiResponse,
): Promise<ManagementAuthorization> => {
	const session: any = await getServerSession(req, res, getAuthOptions(req));
	const managementSession = getRequestManagementSession(req);
	if (session?.error === SESSION_ENDED || session?.account?.provider !== AUTH_PROVIDER.KEYCLOAK || !managementSession) {
		return { status: 'refused' };
	}
	const access = await managementSessions.current(managementSession.id);
	return access.status === 'current'
		? { authorization: `Bearer ${access.accessToken}`, status: 'forward' }
		: access.status === 'missing'
			? { status: 'signInRequired' }
			: { status: 'unavailable' };
};

/** What a page mounting the management UI does before rendering. */
export type ManagementSignInState =
	/** Render the management UI. */
	| { status: 'ready' }
	/** Offer `signInUrl` behind a button after a recent failed sign-in, so a refused sign-in never repeats by itself. */
	| { signInUrl: string; status: 'failed' }
	/** Send the browser to `signInUrl`; the sign-in is silent when Keycloak allows. */
	| { signInUrl: string; status: 'signInNeeded' }
	/** Send a person who is not signed in to sign in to Stage first. */
	| { status: 'signedOut' };

/** The management sign-in state of the request's session, for a page at `returnTo` mounting the management UI. */
export const getManagementSignInState = async (
	req: NextApiRequest | (IncomingMessage & { cookies: Partial<Record<string, string>> }),
	res: NextApiResponse | ServerResponse,
	returnTo: string,
): Promise<ManagementSignInState> => {
	const session: any = await getServerSession(req as NextApiRequest, res as NextApiResponse, getAuthOptions(req));
	const managementSession = getRequestManagementSession(req);
	if (session?.error === SESSION_ENDED || session?.account?.provider !== AUTH_PROVIDER.KEYCLOAK || !managementSession) {
		return { status: 'signedOut' };
	}
	const signInUrl = managementSignInUrl({ returnTo });
	return managementSessions.hasTokens(managementSession.id)
		? { status: 'ready' }
		: managementSessions.hasRecentFailure(managementSession.id)
			? { signInUrl, status: 'failed' }
			: { signInUrl, status: 'signInNeeded' };
};
