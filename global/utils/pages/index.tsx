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

import { PageConfigProps, PageWithConfig } from './types';
import Error404 from '../../../components/pages/404';
import { getConfig } from '../../config';

type CreatePageConfigs = {
	getInitialProps?: PageConfigProps['getInitialProps'];
	isPublic?: boolean;
	/** With sign-in off, the page answers 404 and renders the not-found page instead of itself. */
	notFoundWithSignInOff?: boolean;
};

const NOT_FOUND_PROP = 'isNotFound';

export const createPage =
	<P extends {} = any>({ getInitialProps, isPublic = false, notFoundWithSignInOff = false }: CreatePageConfigs) =>
	(
		page: React.ComponentType<P> & CreatePageConfigs = () => <div>Here's a page</div>,
	): PageWithConfig => {
		const loadProps = getInitialProps || (async () => []);
		if (!notFoundWithSignInOff) {
			page.getInitialProps = loadProps;
			page.isPublic = isPublic;
			return page as PageWithConfig;
		}

		const Page = page;
		const SignInPage = (props: P & { [NOT_FOUND_PROP]?: boolean }) =>
			props[NOT_FOUND_PROP] ? <Error404 /> : <Page {...props} />;
		return Object.assign(SignInPage, {
			// Decided per request: one image is configured differently by each deployment.
			getInitialProps: async (context: Parameters<PageConfigProps['getInitialProps']>[0]) => {
				if (getConfig().NEXT_PUBLIC_AUTH_PROVIDER) {
					return loadProps(context);
				}
				if (context.res) {
					context.res.statusCode = 404;
				}
				return { [NOT_FOUND_PROP]: true };
			},
			isPublic,
		});
	};
