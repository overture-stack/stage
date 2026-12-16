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

import { createHmac, hkdfSync } from 'crypto';
import type { GetServerSidePropsContext, GetServerSidePropsResult } from 'next';

import { getConfig } from '@/global/config';
import { LOGIN_PATH } from '@/global/utils/constants';

import { getRequestManagementSession } from './authOptions';
import { getManagementSignInState } from './managementAuthorization';

// Labels the key derived for draft owners, so it serves nothing else the session secret is used for.
const DRAFT_OWNER_KEY_LABEL = 'stage-management-draft-owner';

/**
 * The opaque key the management UI files a person's step-up drafts under: an HMAC of their subject, keyed by a key
 * derived from `secret` for this use alone. The same for one person and different between people, and not
 * matchable to a subject by anyone without the secret.
 */
export const draftOwnerKey = (subject: string, secret: string): string => {
	const key = Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), DRAFT_OWNER_KEY_LABEL, 32));
	return createHmac('sha256', key).update(subject).digest('base64url');
};

/** What a page mounting the management UI renders: the UI for a person, or the offer to sign in again. */
export type ManagementPageProps =
	/** The management UI, with the key it files the person's step-up drafts under. */
	| { draftOwner: string; status: 'ready' }
	/** The offer to sign in to manage, after a recent management sign-in failed. */
	| { signInUrl: string; status: 'failed' };

/**
 * Decides a management page before it renders. With management off the page is not found, before any session is
 * read. Otherwise a person not signed in goes to sign in to Stage, one without a
 * management sign-in goes to make one, and one whose last attempt failed is offered another rather than sent.
 */
export const getManagementPageProps = async ({
	req,
	res,
	resolvedUrl,
}: Pick<GetServerSidePropsContext, 'req' | 'res' | 'resolvedUrl'>): Promise<
	GetServerSidePropsResult<ManagementPageProps>
> => {
	const { NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED, SESSION_ENCRYPTION_SECRET } = getConfig();
	if (!NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED) {
		return { notFound: true };
	}
	const state = await getManagementSignInState(req, res, resolvedUrl);
	const subject = getRequestManagementSession(req)?.subject;
	if (state.status === 'ready' && subject) {
		return { props: { draftOwner: draftOwnerKey(subject, SESSION_ENCRYPTION_SECRET), status: 'ready' } };
	}
	if (state.status === 'failed') {
		return { props: { signInUrl: state.signInUrl, status: 'failed' } };
	}
	return state.status === 'signInNeeded'
		? { redirect: { destination: state.signInUrl, permanent: false } }
		: { redirect: { destination: LOGIN_PATH, permanent: false } };
};
