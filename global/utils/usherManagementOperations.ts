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

/**
 * The Management API operations Stage forwards to Usher's Controller: every `/admin` path in the Controller's
 * contract, with the methods it accepts there. A `{name}` segment is a path parameter. Only these reach Usher, so a
 * request names an operation from this list rather than telling the proxy where to go.
 *
 * A copy of the Controller's contract, so it drifts when the contract changes.
 */
export const USHER_MANAGEMENT_OPERATIONS: ReadonlyArray<{ methods: string[]; template: string }> = [
	{ methods: ['GET'], template: '/admin/administrators' },
	{ methods: ['DELETE'], template: '/admin/administrators/{subject}' },
	{ methods: ['POST'], template: '/admin/applications' },
	{ methods: ['GET'], template: '/admin/applications/{applicationId}' },
	{ methods: ['POST'], template: '/admin/applications/{applicationId}/keys' },
	{ methods: ['DELETE'], template: '/admin/applications/{applicationId}/keys/{keyId}' },
	{ methods: ['GET'], template: '/admin/audit' },
	{ methods: ['GET', 'POST'], template: '/admin/categories' },
	{ methods: ['PATCH'], template: '/admin/categories/{scopedName}' },
	{ methods: ['GET'], template: '/admin/grant-requests' },
	{ methods: ['POST'], template: '/admin/grant-requests/{grantRequestId}/decisions' },
	{ methods: ['POST'], template: '/admin/grants' },
	{ methods: ['POST'], template: '/admin/grants/self' },
	{ methods: ['DELETE', 'PATCH'], template: '/admin/grants/{grantId}' },
	{ methods: ['POST'], template: '/admin/grants/{grantId}/decisions' },
	{ methods: ['POST'], template: '/admin/imports/ego' },
	{ methods: ['GET'], template: '/admin/me/grants' },
	{ methods: ['GET'], template: '/admin/me/nominations' },
	{ methods: ['GET', 'POST'], template: '/admin/nominations' },
	{ methods: ['DELETE'], template: '/admin/nominations/{nominationId}' },
	{ methods: ['POST'], template: '/admin/nominations/{nominationId}/decisions' },
	{ methods: ['POST'], template: '/admin/people/grants' },
	{ methods: ['POST'], template: '/admin/people/revocations' },
	{ methods: ['POST'], template: '/admin/people/revocations/lifts' },
	{ methods: ['GET', 'POST'], template: '/admin/resource-fields' },
	{ methods: ['GET', 'POST'], template: '/admin/resources' },
	{ methods: ['DELETE', 'GET', 'PATCH'], template: '/admin/resources/{externalId}' },
	{ methods: ['DELETE', 'PUT'], template: '/admin/resources/{externalId}/applications/{applicationId}' },
	{ methods: ['GET'], template: '/admin/resources/{externalId}/grants' },
	{ methods: ['POST'], template: '/admin/resources/{externalId}/restoration' },
	{ methods: ['POST'], template: '/admin/resources/{externalId}/retirement' },
	{ methods: ['POST'], template: '/admin/resources/{externalId}/revocations' },
	{ methods: ['POST'], template: '/admin/resources/{externalId}/submitters/removal' },
	{ methods: ['POST'], template: '/admin/resources/{externalId}/suppression' },
	{ methods: ['PUT'], template: '/admin/roles/{roleName}/capabilities' },
	{ methods: ['GET', 'PATCH'], template: '/admin/settings' },
	{ methods: ['GET', 'PUT'], template: '/admin/settings/grant-rules' },
	{ methods: ['POST'], template: '/admin/sign-outs' },
];

/** Whether a path may be forwarded with a method, and if not, how the proxy answers. */
export type OperationCheck =
	{ allowed: true } | { allowed: false; status: 404 } | { allowed: false; methods: string[]; status: 405 };

// A dot segment, in any encoding, is judged by its decoded value, since a URL normalizer between Stage and Usher
// could resolve it into a different path than the one checked here. A segment that cannot be decoded counts too,
// since nothing downstream can be relied on to read it the way this check did.
const isDotSegment = (segment: string): boolean => {
	try {
		const decoded = decodeURIComponent(segment);
		return decoded === '.' || decoded === '..';
	} catch {
		return true;
	}
};

const matchesTemplate = (segments: string[], template: string): boolean => {
	const templateSegments = template.split('/');
	return (
		templateSegments.length === segments.length &&
		templateSegments.every((part, index) =>
			part.startsWith('{') ? segments[index].length > 0 : part === segments[index],
		)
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
		: USHER_MANAGEMENT_OPERATIONS.find(({ template }) => matchesTemplate(segments, template));
	return !operation
		? { allowed: false, status: 404 }
		: operation.methods.includes(method ?? '')
			? { allowed: true }
			: { allowed: false, methods: operation.methods, status: 405 };
};
