/*
 *
 * Copyright (c) 2022 The Ontario Institute for Cancer Research. All rights reserved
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

import urlJoin from 'url-join';
import ajax from './ajax';
import { INTERNAL_API_PROXY } from '@/global/utils/constants';
import { AccessProblem, classifyProxyFailure, isFinalAccessProblem } from '@/global/utils/explorerAccess';

/**
 * Creates the explorer's Arranger fetcher for one catalogue, proxy route and person. `cataloguePath`, from
 * `cataloguePathOf`, places the catalogue under Arranger's root; it is empty for an Arranger serving one catalogue.
 * Once Arranger refuses the person, or the session has ended, the fetcher sends nothing more: a 401 reaches the page
 * only after the proxy's forced renewal, so it is final for that access token, and retrying would only repeat it.
 */
const createArrangerFetcher = ({
	cataloguePath = '',
	defaultHeaders = {},
	onAccessProblem = () => undefined,
	onAnswer = () => undefined,
	onError = (err: any) => Promise.reject(err),
	onLimitedResults = () => undefined,
	proxyPath = INTERNAL_API_PROXY.ARRANGER,
}: {
	cataloguePath?: string;
	defaultHeaders?: Record<string, string>;
	onAccessProblem?: (problem: AccessProblem) => void;
	/** Called when any request settles, successfully or not. */
	onAnswer?: () => void;
	onError?: (err: any) => any;
	onLimitedResults?: (isLimited: boolean) => void;
	proxyPath?: string;
} = {}) => {
	const cache = new Map();
	const stopped: { problem?: AccessProblem } = {};

	const handleFailure = (err: any) => {
		const problem = classifyProxyFailure(
			err?.response?.status,
			(name) => err?.response?.headers?.[name],
			err?.response?.data,
		);
		if (problem !== 'other') {
			stopped.problem = stopped.problem ?? (isFinalAccessProblem(problem) ? problem : undefined);
			onAccessProblem(problem);
		}
		// After the problem is reported, so a page never sees the request settled without its outcome.
		onAnswer();
		return onError(err);
	};

	return async (args: {
		body?: Record<string, unknown> | string | null;
		endpoint?: string;
		endpointTag?: string;
		headers?: Record<string, string>;
	}) => {
		const key = JSON.stringify(args);

		if (cache.has(key)) return cache.get(key);
		// TODO: max cache size
		if (stopped.problem) {
			return Promise.reject(new Error(`Arranger request not sent: ${stopped.problem}`));
		}

		const { body = {}, endpoint = '/graphql', endpointTag = '', headers = {} } = args;
		// The request's destination comes from this app's own config alone, never from whatever
		// `url` DataProvider happens to call this with: the browser must go through this app's own
		// proxy, never the real Arranger host directly.
		const uri = urlJoin(proxyPath, cataloguePath, endpoint, endpointTag);
		const response = await ajax
			.post(uri, body, {
				headers: {
					'Content-Type': 'application/json',
					...(defaultHeaders || {}),
					...headers,
				},
			})
			.then((response: { data: any; headers?: Record<string, string> }) => {
				onLimitedResults(response.headers?.['usher-suspended'] === 'true');
				onAnswer();
				return response.data;
			})
			.catch(handleFailure);

		cache.set(key, response);

		return response;
	};
};

export default createArrangerFetcher;
