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

import type { ManagementHost, ManagementRequest, ManagementResponse } from '@overture-stack/usher-management-ui';

import { INTERNAL_API_PROXY } from './constants';
import { managementSignInUrl } from './managementSignInUrl';
import { signOutIfSessionEnded } from './signOutIfSessionEnded';

const queryOf = (query: ManagementRequest['query']): string => {
	const search = new URLSearchParams(query ?? {}).toString();
	return search === '' ? '' : `?${search}`;
};

// An answer that is not JSON, such as a gateway's error page, still resolves, with no body: the package then reads its
// status alone.
const bodyOf = async (response: Response): Promise<unknown> => {
	const text = await response.text();
	try {
		return text === '' ? undefined : JSON.parse(text);
	} catch {
		return undefined;
	}
};

const errorOf = (body: unknown): unknown =>
	typeof body === 'object' && body !== null ? (body as Record<string, unknown>).error : undefined;

/** Where the browser is now, as a management sign-in's `returnTo`. */
const currentPage = (): string => `${window.location.pathname}${window.location.search}`;

/**
 * Stage's side of the management UI. Every Management API call goes through Stage's protected proxy, which attaches
 * the person's management token, so the page never holds one. A step-up signs the person in again at the level the
 * challenge names and returns to the same page. A 401 that is not a step-up signs in again for management, or signs
 * out of Stage when the Stage session has ended.
 *
 * @param draftOwner the key the person's step-up drafts are filed under, from the page's server-side props.
 * @param navigate sends the browser to an address on Stage; replaced in tests.
 */
export const createManagementHost = ({
	draftOwner,
	navigate = (url) => window.location.assign(url),
}: {
	draftOwner: string;
	navigate?: (url: string) => void;
}): ManagementHost => ({
	draftOwner: () => draftOwner,
	onSignedOut: (response: ManagementResponse) => {
		if (errorOf(response.body) === 'management_sign_in_required') {
			navigate(managementSignInUrl({ returnTo: currentPage() }));
			return;
		}
		signOutIfSessionEnded({ headers: { get: response.header }, status: response.status });
	},
	request: async (request) => {
		const response = await fetch(
			`${INTERNAL_API_PROXY.PROTECTED_USHER_MANAGEMENT}${request.path}${queryOf(request.query)}`,
			{
				body: request.body === undefined ? undefined : JSON.stringify(request.body),
				headers: request.body === undefined ? undefined : { 'Content-Type': 'application/json' },
				method: request.method,
				signal: request.signal,
			},
		);
		const body = await bodyOf(response);
		return { body, header: (name) => response.headers.get(name), status: response.status };
	},
	// The page leaves for Keycloak and never returns to this call; the package restores the form's draft on return.
	stepUp: (challenge) => {
		navigate(
			managementSignInUrl({
				acrValues: challenge.acrValues,
				maxAgeSeconds: challenge.maxAgeSeconds,
				returnTo: currentPage(),
			}),
		);
		return new Promise(() => undefined);
	},
});
