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
import { ReactElement, useEffect, useState } from 'react';

import { getConfig } from '@/global/config';
import { fetchOwnGrants, OwnGrant, OwnGrantsResult } from '@/global/utils/ownGrants';

/** A date as the day it falls on, in UTC; a value that is not a date is shown as given. */
const dayOf = (instant: string): string =>
	Number.isFinite(Date.parse(instant)) ? new Date(instant).toISOString().slice(0, 10) : instant;

const granterOf = (grantedBy: OwnGrant['grantedBy']): string =>
	'name' in grantedBy ? grantedBy.name : grantedBy.subject;

const Heading = ({ children }: { children: string }): ReactElement => {
	const theme = useTheme();
	return (
		<h2
			css={css`
				${theme.typography.regular};
				font-size: 24px;
				line-height: 40px;
				color: ${theme.colors.accent_dark};
			`}
		>
			{children}
		</h2>
	);
};

const Note = ({ children }: { children: ReactElement | string | (ReactElement | string)[] }): ReactElement => {
	const theme = useTheme();
	return (
		<p
			css={css`
				${theme.typography.subheading};
				font-weight: normal;
				color: ${theme.colors.accent_dark};
				margin-bottom: 1rem;
			`}
		>
			{children}
		</p>
	);
};

const COLUMNS = ['Resource', 'Role', 'Records', 'Allows', 'Granted by', 'Since', 'Until'];

const GrantsTable = ({ grants }: { grants: readonly OwnGrant[] }): ReactElement => {
	const theme = useTheme();
	const cell = css`
		padding: 0.4rem 0.75rem 0.4rem 0;
		text-align: left;
		vertical-align: top;
		border-bottom: 1px solid ${theme.colors.grey_3};
	`;
	return (
		<table
			css={css`
				${theme.typography.data};
				color: ${theme.colors.accent_dark};
				border-collapse: collapse;
				width: 100%;
				margin-bottom: 1.5rem;
			`}
		>
			<thead>
				<tr>
					{COLUMNS.map((column) => (
						<th css={cell} key={column}>
							{column}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{grants.map((grant) => (
					<tr key={grant.id}>
						<td css={cell}>{grant.resource}</td>
						<td css={cell}>{grant.role}</td>
						<td css={cell}>{grant.category ?? 'All records'}</td>
						<td css={cell}>{(grant.capabilities ?? []).map(({ displayName }) => displayName).join(', ')}</td>
						<td css={cell}>{granterOf(grant.grantedBy)}</td>
						<td css={cell}>{dayOf(grant.grantedAt)}</td>
						<td css={cell}>{grant.expiresAt === null ? 'No end date' : dayOf(grant.expiresAt)}</td>
					</tr>
				))}
			</tbody>
		</table>
	);
};

/**
 * The signed-in person's grants on their profile: those waiting for their answer first, then those they have
 * accepted. Shows a management sign-in when the person has none, and says so when the grants cannot be read.
 *
 * @param result the grants as read, or `undefined` while they load.
 */
export const OwnGrantsView = ({ result }: { result: OwnGrantsResult | undefined }): ReactElement => {
	const theme = useTheme();
	if (result?.status === 'ready') {
		return (
			<section>
				{result.pending.length > 0 && (
					<>
						<Heading>Waiting for your answer</Heading>
						<Note>These come into force only once you accept them.</Note>
						<GrantsTable grants={result.pending} />
					</>
				)}
				<Heading>Accepted</Heading>
				{result.accepted.length > 0 ? (
					<GrantsTable grants={result.accepted} />
				) : (
					<Note>You have accepted no grants.</Note>
				)}
			</section>
		);
	}
	return (
		<section>
			<Heading>Your grants</Heading>
			{result === undefined && <Note>Loading your grants…</Note>}
			{result?.status === 'signInNeeded' && (
				<Note>
					{'Showing your grants needs a sign-in for access management. '}
					<a
						css={css`
							color: ${theme.colors.accent};
						`}
						href={result.signInUrl}
					>
						Show my grants
					</a>
				</Note>
			)}
			{result?.status === 'unavailable' && <Note>{"Your grants can't be shown right now."}</Note>}
		</section>
	);
};

/** The person's grants on their profile, read once the page opens, where Stage offers access management. */
const OwnGrants = (): ReactElement | null => {
	const { NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED } = getConfig();
	const [result, setResult] = useState<OwnGrantsResult>();
	useEffect(() => {
		if (NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED) {
			fetchOwnGrants().then(setResult);
		}
	}, [NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED]);
	return NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED ? <OwnGrantsView result={result} /> : null;
};

export default OwnGrants;
