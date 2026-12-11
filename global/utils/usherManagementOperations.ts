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

import { MANAGEMENT_UI_OPERATIONS } from '@overture-stack/usher-management-ui';

/** One Management API operation: its path, each `{name}` segment a path parameter, and the methods it accepts. */
type ManagementOperation = { readonly methods: readonly string[]; readonly path: string };

/**
 * Management API operations called by Stage's own pages, beyond those called by Usher's management UI package: the
 * profile's listing of the person's own grants.
 */
const STAGE_MANAGEMENT_OPERATIONS: readonly ManagementOperation[] = [{ methods: ['GET'], path: '/admin/me/grants' }];

/**
 * The Management API operations forwarded by Stage to Usher's Controller: those called by Usher's management UI
 * package, as the package exports them, and Stage's own. Only these reach Usher, so a request names an operation
 * from this list rather than telling the proxy where to go, and a script in a Stage page reaches, through the proxy,
 * only the Management API operations used by the management screens.
 */
export const USHER_MANAGEMENT_OPERATIONS: readonly ManagementOperation[] = [
	...MANAGEMENT_UI_OPERATIONS,
	...STAGE_MANAGEMENT_OPERATIONS,
];

/** Whether a path may be forwarded with a method, and if not, how the proxy answers. */
export type OperationCheck =
	{ allowed: true } | { allowed: false; status: 404 } | { allowed: false; methods: string[]; status: 405 };

// A dot segment, in any encoding, is judged by its decoded value, since a URL normalizer between Stage and Usher
// could resolve it into a different path than the one checked here. A segment that cannot be decoded counts too,
// since nothing downstream can be relied on to read it as this check did.
const isDotSegment = (segment: string): boolean => {
	try {
		const decoded = decodeURIComponent(segment);
		return decoded === '.' || decoded === '..';
	} catch {
		return true;
	}
};

const matchesPath = (segments: string[], path: string): boolean => {
	const pathSegments = path.split('/');
	return (
		pathSegments.length === segments.length &&
		pathSegments.every((part, index) => (part.startsWith('{') ? segments[index].length > 0 : part === segments[index]))
	);
};

/**
 * Checks a path and method against the Management API operations. The path is matched as it arrived, still
 * percent-encoded, so a parameter holding an encoded `/` stays one segment, as Usher's Controller reads it. A path
 * with a dot segment, a segment that cannot be decoded, or naming no operation, is refused as not found.
 *
 * Relies on every proxy in front of Stage and the Controller passing an encoded `/` through unchanged; see
 * `docs/deployment.md`.
 */
export const checkManagementOperation = (pathWithQuery: string, method: string | undefined): OperationCheck => {
	const path = pathWithQuery.split('?')[0];
	// The proxy hands over the path below its prefix, which may arrive without its leading slash.
	const segments = (path.startsWith('/') ? path : `/${path}`).split('/');
	const operation = segments.some(isDotSegment)
		? undefined
		: USHER_MANAGEMENT_OPERATIONS.find((candidate) => matchesPath(segments, candidate.path));
	return !operation
		? { allowed: false, status: 404 }
		: operation.methods.includes(method ?? '')
			? { allowed: true }
			: { allowed: false, methods: [...operation.methods], status: 405 };
};
