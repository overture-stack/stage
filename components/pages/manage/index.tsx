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

import { css, useTheme } from '@emotion/react';
import {
	ManagementUiProvider as PackageManagementUiProvider,
	type ManagementUiProviderProps,
	ResourceGrantsScreen as PackageResourceGrantsScreen,
	type ResourceGrantsScreenProps,
	ResourcesScreen as PackageResourcesScreen,
	type ResourcesScreenProps,
	type RoleOption,
} from '@overture-stack/usher-management-ui';
import { type CSSProperties, useMemo } from 'react';

// The package types its components as returning ReactNode, which JSX accepts only from TypeScript 5.1 with React 19's
// types; Stage is on TypeScript 4.7 with React 18's. They render elements, so they are typed as such here until the
// package declares JSX.Element.
export const ManagementUiProvider = PackageManagementUiProvider as (props: ManagementUiProviderProps) => JSX.Element;
export const ResourceGrantsScreen = PackageResourceGrantsScreen as (props: ResourceGrantsScreenProps) => JSX.Element;
export const ResourcesScreen = PackageResourcesScreen as (props: ResourcesScreenProps) => JSX.Element;

import { MANAGE_PATH } from '@/global/utils/constants';
import { createManagementHost } from '@/global/utils/managementHost';
import type { ManagementPageProps } from '@/global/utils/managementPage';

import PageLayout from '../../PageLayout';

/** The roles a grant may give in this release; Usher's other roles are offered once an instance needs them. */
export const MANAGEMENT_ROLES: readonly RoleOption[] = [
	{ label: 'Owner', name: 'owner', takesCategories: false },
	{ label: 'Viewer', name: 'viewer', takesCategories: true },
];

/** The address of one resource's grants page. */
export const resourcePath = (externalId: string): string => `${MANAGE_PATH}/${encodeURIComponent(externalId)}`;

const SignInToManage = ({ signInUrl }: { signInUrl: string }) => (
	<div
		css={css`
			padding: 40px;
		`}
	>
		<p>Signing in to manage access did not complete.</p>
		<a href={signInUrl}>Sign in to manage access</a>
	</div>
);

/**
 * A page of Usher's management UI inside Stage's layout, themed from Stage's colours. Without a resource it lists
 * the resources the person may manage; with one, it shows that resource's grants.
 */
const ManagementPage = ({ externalId, page }: { externalId?: string; page: ManagementPageProps }) => {
	const theme = useTheme();
	const draftOwner = page.status === 'ready' ? page.draftOwner : '';
	const host = useMemo(() => createManagementHost({ draftOwner }), [draftOwner]);
	const usherTheme = {
		'--usher-color-accent': theme.colors.accent_light,
		'--usher-color-ink': theme.colors.black,
		'--usher-color-primary': theme.colors.accent,
		'--usher-color-primary-dark': theme.colors.accent_dark,
		'--usher-color-primary-light': theme.colors.accent_light,
	} as CSSProperties;

	return (
		<PageLayout subtitle="Manage access">
			<main
				css={css`
					padding: 24px 40px;
				`}
				style={usherTheme}
			>
				{page.status === 'failed' ? (
					<SignInToManage signInUrl={page.signInUrl} />
				) : (
					<ManagementUiProvider host={host} roles={MANAGEMENT_ROLES}>
						{externalId === undefined ? (
							<ResourcesScreen resourceHref={resourcePath} />
						) : (
							<ResourceGrantsScreen externalId={externalId} resourcesHref={MANAGE_PATH} />
						)}
					</ManagementUiProvider>
				)}
			</main>
		</PageLayout>
	);
};

export default ManagementPage;
