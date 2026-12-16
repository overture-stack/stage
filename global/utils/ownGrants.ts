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

import { INTERNAL_API_PROXY, USER_PATH } from './constants';
import { managementSignInUrl } from './managementSignInUrl';
import { bodyOf, errorOf } from './proxyAnswerBody';
import { signOutIfSessionEnded as signOutWhenSessionEnded } from './signOutIfSessionEnded';

/** What a grant's role lets its holder use now, as Usher names it. */
export type OwnGrantCapability = { description: string; displayName: string; name: string };

/**
 * One of the signed-in person's grants, as Usher's Management API lists them in `GET /admin/me/grants`. `category` is
 * `null` for a grant on the whole resource, and `expiresAt` is `null` for one with no end. The granter is named by
 * name in this listing; a subject stands in where Usher answers with one.
 */
export type OwnGrant = {
	capabilities?: readonly OwnGrantCapability[];
	category: string | null;
	expiresAt: string | null;
	grantedAt: string;
	grantedBy: { name: string } | { subject: string };
	id: string;
	resource: string;
	role: string;
	state: string;
};

/**
 * The person's accepted grants, which Usher records as in force, and those waiting for their answer, each in Usher's
 * order. What the person can reach is decided by each data service, which can also weigh rules beyond these grants.
 */
export type GroupedOwnGrants = { accepted: OwnGrant[]; pending: OwnGrant[] };

/** What the profile can show of the person's grants. */
export type OwnGrantsResult =
	({ status: 'ready' } & GroupedOwnGrants) | { signInUrl: string; status: 'signInNeeded' } | { status: 'unavailable' };

/** One answer from Stage's protected proxy: its status, its parsed body, and a reader for its headers. */
export type ProxyAnswer = { body: unknown; header: (name: string) => string | null; status: number };

const OWN_GRANTS_PATH = `${INTERNAL_API_PROXY.PROTECTED_USHER_MANAGEMENT}/admin/me/grants`;
const PAGE_SIZE = 1000;
// A person's grants fit in far fewer pages; a listing still going past this is read as broken rather than followed.
const MAX_PAGES = 50;

/**
 * Groups the person's grants by what each means to them now: an `accepted` grant is in force, and a `pending` one
 * waits for their answer. A grant in any other state is neither, so it is left out.
 */
export const groupOwnGrants = (grants: readonly OwnGrant[]): GroupedOwnGrants => ({
	accepted: grants.filter(({ state }) => state === 'accepted'),
	pending: grants.filter(({ state }) => state === 'pending'),
});

const isString = (value: unknown): value is string => typeof value === 'string';

const membersOf = (value: unknown): Record<string, unknown> | undefined =>
	typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;

const isOwnGrant = (value: unknown): value is OwnGrant => {
	const grant = membersOf(value);
	return (
		grant !== undefined &&
		['grantedAt', 'id', 'resource', 'role', 'state'].every((member) => isString(grant[member])) &&
		(grant.capabilities === undefined || Array.isArray(grant.capabilities)) &&
		(grant.category === null || isString(grant.category)) &&
		(grant.expiresAt === null || isString(grant.expiresAt)) &&
		membersOf(grant.grantedBy) !== undefined
	);
};

const pageOf = (body: unknown): { grants: OwnGrant[]; next: string | undefined } | undefined => {
	const page = membersOf(body);
	const grants = page?.grants;
	const next = page?.next;
	const nextIsReadable = next === undefined || next === null || isString(next);
	return Array.isArray(grants) && grants.every(isOwnGrant) && nextIsReadable
		? { grants, next: isString(next) ? next : undefined }
		: undefined;
};

const pageUrl = (cursor: string | undefined): string => {
	const query = new URLSearchParams({ limit: String(PAGE_SIZE), ...(cursor === undefined ? {} : { cursor }) });
	return `${OWN_GRANTS_PATH}?${query.toString()}`;
};

type PagesRead =
	{ grants: readonly OwnGrant[]; kind: 'read' } | { kind: 'refused'; refusal: ProxyAnswer } | { kind: 'unreadable' };

const readPages = async (
	request: (url: string) => Promise<ProxyAnswer>,
	cursor: string | undefined,
	collected: readonly OwnGrant[],
	pagesRead: number,
): Promise<PagesRead> => {
	const answer = await request(pageUrl(cursor));
	if (answer.status >= 200 && answer.status < 300) {
		const page = pageOf(answer.body);
		const moves = page !== undefined && (page.next === undefined || (page.next !== cursor && pagesRead < MAX_PAGES));
		if (moves) {
			const grants = [...collected, ...page.grants];
			return page.next === undefined ? { grants, kind: 'read' } : readPages(request, page.next, grants, pagesRead + 1);
		}
		return { kind: 'unreadable' };
	}
	return { kind: 'refused', refusal: answer };
};

const requestThroughProxy = async (url: string): Promise<ProxyAnswer> => {
	const response = await fetch(url);
	return { body: await bodyOf(response), header: (name) => response.headers.get(name), status: response.status };
};

/**
 * Reads every page of the signed-in person's grants through Stage's protected proxy, which attaches their
 * management token, so the page never holds one. Without a management sign-in, the answer is a sign-in returning to
 * the profile. Any other refusal goes to the Stage session check, which signs the person out if their session has
 * ended, and leaves the grants unavailable, as does a proxy that cannot be reached or an answer that is not a page of
 * grants.
 *
 * @param request asks the proxy for one address; replaced in tests.
 * @param signOutIfSessionEnded signs out when a refusal says the Stage session has ended; replaced in tests.
 */
export const fetchOwnGrants = async ({
	request = requestThroughProxy,
	signOutIfSessionEnded = signOutWhenSessionEnded,
}: {
	request?: (url: string) => Promise<ProxyAnswer>;
	signOutIfSessionEnded?: (response: { headers: Pick<Headers, 'get'>; status: number }) => Promise<void>;
} = {}): Promise<OwnGrantsResult> => {
	try {
		const read = await readPages(request, undefined, [], 1);
		if (read.kind === 'read') {
			return { status: 'ready', ...groupOwnGrants(read.grants) };
		}
		if (read.kind === 'refused' && errorOf(read.refusal.body) === 'management_sign_in_required') {
			return { signInUrl: managementSignInUrl({ returnTo: USER_PATH }), status: 'signInNeeded' };
		}
		if (read.kind === 'refused') {
			await signOutIfSessionEnded({ headers: { get: read.refusal.header }, status: read.refusal.status });
		}
		return { status: 'unavailable' };
	} catch {
		return { status: 'unavailable' };
	}
};
