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
	getManagementOidcClient,
	parseSignInRequest,
	pendingSignIns,
	publicOrigin,
	signInMarkerCookie,
	startManagementSignIn,
} from '@/global/utils/managementSignIn';

/**
 * Starts a management sign-in for the signed-in person and sends the browser to Keycloak, marking the browser so
 * only it can complete the sign-in. A person not signed in to Stage is sent to sign in first.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
	if (!getConfig().NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED) {
		return res.status(404).end();
	}
	if (req.method !== 'GET') {
		res.setHeader('Allow', 'GET');
		return res.status(405).end();
	}
	await getServerSession(req, res, getAuthOptions(req));
	const managementSession = getRequestManagementSession(req);
	if (!managementSession) {
		return res.redirect(302, '/login');
	}
	const parsed = parseSignInRequest(req.query, publicOrigin());
	if (!parsed.ok) {
		return res.status(400).json({ error: parsed.reason });
	}

	const client = await getManagementOidcClient().catch(() => undefined);
	if (!client) {
		return res.status(503).json({ error: 'identity_provider_unavailable' });
	}
	managementSessions.clearFailure(managementSession.id);
	const { authorizationUrl, state } = startManagementSignIn({
		client,
		managementSessionId: managementSession.id,
		pending: pendingSignIns,
		request: parsed.request,
		silent: parsed.request.acrValues === undefined,
	});
	appendSetCookie(res, [signInMarkerCookie(state, 'set')]);
	return res.redirect(302, authorizationUrl);
}
