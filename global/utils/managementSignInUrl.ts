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
 * The path under which both management sign-in routes live. Under `/api/auth`, beside NextAuth's catch-all: a
 * route file takes precedence over a catch-all in the pages router. The sign-in marker cookie is scoped to it,
 * so both routes must stay under it.
 */
export const MANAGEMENT_SIGN_IN_ROUTES_PATH = '/api/auth/management';

/** The route a browser is sent to for a management sign-in. */
export const MANAGEMENT_SIGN_IN_PATH = `${MANAGEMENT_SIGN_IN_ROUTES_PATH}/signin`;

/** The route Keycloak returns a management sign-in to, registered as a redirect URI on Stage's Keycloak client. */
export const MANAGEMENT_CALLBACK_PATH = `${MANAGEMENT_SIGN_IN_ROUTES_PATH}/callback`;

/** The sign-in levels a management sign-in may ask for, lowest first, as the realm defines them. */
export const MANAGEMENT_SIGN_IN_LEVELS = ['signin', 'confirmation'] as const;

/** A sign-in level a management sign-in may ask for. */
export type ManagementSignInLevel = (typeof MANAGEMENT_SIGN_IN_LEVELS)[number];

/**
 * The address of a management sign-in returning to `returnTo`, a path on Stage. With `acrValues`, as a step-up
 * challenge gives it, the person signs in again at that level; `maxAgeSeconds` limits how long ago they last
 * authenticated. Without `acrValues`, Keycloak signs them in without asking when it can.
 */
export const managementSignInUrl = ({
	acrValues,
	maxAgeSeconds,
	returnTo,
}: {
	acrValues?: string;
	maxAgeSeconds?: number;
	returnTo: string;
}): string => {
	const query = new URLSearchParams({
		...(acrValues === undefined ? {} : { acr_values: acrValues }),
		...(maxAgeSeconds === undefined ? {} : { max_age: String(maxAgeSeconds) }),
		returnTo,
	});
	return `${MANAGEMENT_SIGN_IN_PATH}?${query.toString()}`;
};
