import getNextConfig from 'next/config';

import { getConfig } from './config';

const { findManagementProblems } = require('./utils/authSecrets');

jest.mock('next/config', () => ({ __esModule: true, default: jest.fn() }));

const configuredWith = (flag: string | undefined) =>
	(getNextConfig as jest.Mock).mockReturnValue({ publicRuntimeConfig: { NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: flag } });

describe('getConfig management flag', () => {
	it.each([
		['true', true],
		['TRUE', true],
		[' true', true],
		['1', true],
	])('reads %p as on', (flag, expected) => {
		configuredWith(flag);

		expect(getConfig().NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED).toBe(expected);
	});

	it.each([['false'], ['0'], [''], [undefined], ['yes'], ['on'], ['ture']])('reads %p as off', (flag) => {
		configuredWith(flag);

		expect(getConfig().NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED).toBe(false);
	});

	it.each([['true'], ['TRUE'], [' true'], ['1'], ['false'], ['0'], [''], [undefined], ['yes'], ['on'], ['ture']])(
		'reads %p as the startup check does',
		(flag) => {
			configuredWith(flag);
			const startupTreatsAsOn = findManagementProblems({ NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: flag }).length > 0;

			expect(getConfig().NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED).toBe(startupTreatsAsOn);
		},
	);
});
