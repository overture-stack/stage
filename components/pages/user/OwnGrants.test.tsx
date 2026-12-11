/** @jest-environment jsdom */
import { ThemeProvider } from '@emotion/react';
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';

import type { OwnGrant, OwnGrantsResult } from '@/global/utils/ownGrants';

import defaultTheme from '../../theme';
import { OwnGrantsView } from './OwnGrants';

(global as any).IS_REACT_ACT_ENVIRONMENT = true;

const grant = (overrides: Partial<OwnGrant> & Pick<OwnGrant, 'id' | 'state'>): OwnGrant => ({
	capabilities: [
		{ description: 'Count the records', displayName: 'Count records', name: 'count' },
		{ description: 'Read the records', displayName: 'View records', name: 'view' },
	],
	category: null,
	expiresAt: null,
	grantedAt: '2026-12-01T15:04:05Z',
	grantedBy: { name: 'Ada Lovelace' },
	resource: 'STUDY-A1',
	role: 'viewer',
	...overrides,
});

describe('OwnGrantsView', () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		container = document.createElement('div');
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	const render = (result: OwnGrantsResult | undefined) =>
		act(() =>
			root.render(
				<ThemeProvider theme={defaultTheme}>
					<OwnGrantsView result={result} />
				</ThemeProvider>,
			),
		);

	const rowsOf = (table: Element | null): string[][] =>
		Array.from(table?.querySelectorAll('tbody tr') ?? []).map((row) =>
			Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent ?? ''),
		);

	it('lists the grants waiting for an answer above the accepted ones', () => {
		render({
			accepted: [grant({ id: 'g-1', resource: 'STUDY-A1', state: 'accepted' })],
			pending: [grant({ id: 'g-2', resource: 'STUDY-B2', state: 'pending' })],
			status: 'ready',
		});

		const [waiting, accepted] = Array.from(container.querySelectorAll('table'));
		expect(container.textContent?.indexOf('Waiting for your answer')).toBeLessThan(
			container.textContent?.indexOf('Accepted') ?? -1,
		);
		expect(rowsOf(waiting).map(([resource]) => resource)).toEqual(['STUDY-B2']);
		expect(rowsOf(accepted).map(([resource]) => resource)).toEqual(['STUDY-A1']);
	});

	it('shows each grant with its records, what it allows, its granter and its dates', () => {
		render({
			accepted: [
				grant({ id: 'g-1', state: 'accepted' }),
				grant({
					category: 'global.controlled',
					expiresAt: '2027-03-31T23:59:59Z',
					grantedBy: { name: 'Grace Hopper' },
					id: 'g-2',
					resource: 'STUDY-B2',
					role: 'curator',
					state: 'accepted',
				}),
			],
			pending: [],
			status: 'ready',
		});

		expect(rowsOf(container.querySelector('table'))).toEqual([
			['STUDY-A1', 'viewer', 'All records', 'Count records, View records', 'Ada Lovelace', '2026-12-01', 'No end date'],
			[
				'STUDY-B2',
				'curator',
				'global.controlled',
				'Count records, View records',
				'Grace Hopper',
				'2026-12-01',
				'2027-03-31',
			],
		]);
	});

	it('leaves out the waiting list when nothing waits, and says so when the person has accepted no grants', () => {
		render({ accepted: [], pending: [], status: 'ready' });

		expect(container.textContent).not.toContain('Waiting for your answer');
		expect(container.textContent).toContain('You have accepted no grants.');
		expect(container.querySelector('table')).toBeNull();
	});

	it('offers the management sign-in when the person has none', () => {
		render({ signInUrl: '/api/auth/management/signin?returnTo=%2Fuser', status: 'signInNeeded' });

		const link = container.querySelector('a');
		expect(link?.getAttribute('href')).toBe('/api/auth/management/signin?returnTo=%2Fuser');
		expect(link?.textContent).toBe('Show my grants');
	});

	it('says the grants cannot be shown when they are unavailable', () => {
		render({ status: 'unavailable' });

		expect(container.textContent).toContain("Your grants can't be shown right now.");
		expect(container.querySelector('table')).toBeNull();
	});

	it('shows no grants while they load', () => {
		render(undefined);

		expect(container.querySelector('table')).toBeNull();
		expect(container.textContent).toContain('Loading your grants');
	});
});
