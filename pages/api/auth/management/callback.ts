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

import type { NextApiRequest, NextApiResponse } from 'next';
import { getServerSession } from 'next-auth/next';

import { getConfig } from '@/global/config';
import { appendSetCookie } from '@/global/utils/appendSetCookie';
import { getAuthOptions, getRequestManagementSession } from '@/global/utils/authOptions';
import { managementSessions } from '@/global/utils/managementSessions';
import {
	completeManagementSignIn,
	getManagementOidcClient,
	isIssuedStateShape,
	logManagementSignInEvent,
	managementRedirectUri,
	pendingSignIns,
	signInMarkerCookie,
	signInMarkerCookieName,
	startManagementSignIn,
} from '@/global/utils/managementSignIn';

/**
 * Where Keycloak returns a management sign-in. A completed or failed sign-in returns the person to the page it
 * started from; a return that cannot be matched to a sign-in this browser started is refused with nothing stored.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
	if (!getConfig().NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED) {
		return res.status(404).end();
	}
	if (req.method !== 'GET') {
		res.setHeader('Allow', 'GET');
		return res.status(405).end();
	}
	const { state } = req.query;
	if (!isIssuedStateShape(state)) {
		logManagementSignInEvent({ event: 'management.sign_in_failed', outcome: 'failure', reason: 'malformed_state' });
		return res.status(400).json({ error: 'sign_in_not_completed' });
	}
	await getServerSession(req, res, getAuthOptions(req));
	const managementSession = getRequestManagementSession(req);

	const client = await getManagementOidcClient().catch(() => undefined);
	if (!client) {
		return res.status(503).json({ error: 'identity_provider_unavailable' });
	}
	const outcome = await completeManagementSignIn({
		client,
		hasStateMarker: (startedState) => req.cookies[signInMarkerCookieName(startedState)] === '1',
		managementSession,
		nowMs: Date.now(),
		pending: pendingSignIns,
		query: req.query,
		redirectUri: managementRedirectUri(),
		sessions: managementSessions,
	});
	const clearMarker = signInMarkerCookie(state, 'clear');

	if (outcome.status === 'completed') {
		logManagementSignInEvent({
			event: 'management.sign_in_completed',
			outcome: 'success',
			subject: managementSession?.subject,
		});
		appendSetCookie(res, [clearMarker]);
		return res.redirect(302, outcome.returnTo);
	}
	if (outcome.status === 'restart' && managementSession) {
		const restarted = startManagementSignIn({
			client,
			managementSessionId: managementSession.id,
			pending: pendingSignIns,
			request: outcome.request,
			silent: false,
		});
		appendSetCookie(res, [clearMarker, signInMarkerCookie(restarted.state, 'set')]);
		return res.redirect(302, restarted.authorizationUrl);
	}

	const reason = outcome.status === 'restart' ? 'restart_without_session' : outcome.reason;
	logManagementSignInEvent({
		event: 'management.sign_in_failed',
		outcome: 'failure',
		reason,
		subject: managementSession?.subject,
	});
	appendSetCookie(res, [clearMarker]);
	return outcome.status === 'failed'
		? res.redirect(302, outcome.returnTo)
		: res.status(400).json({ error: 'sign_in_not_completed' });
}
