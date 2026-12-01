import { processWide } from './processWide';

describe('processWide', () => {
	it('creates the value once and returns it to every later caller', () => {
		const create = jest.fn(() => ({ entries: [] }));

		const first = processWide('test.createsOnce', create);
		const second = processWide('test.createsOnce', create);

		expect(second).toBe(first);
		expect(create).toHaveBeenCalledTimes(1);
	});

	it('keeps values with different names apart', () => {
		expect(processWide('test.first', () => ({}))).not.toBe(processWide('test.second', () => ({})));
	});

	// Two isolated module registries stand in for two Next.js server bundles each holding its own copy of a module.
	it('shares the management sessions and pending sign-ins between separate copies of their modules', () => {
		const loadCopy = () => {
			const copy: { pending?: unknown; sessions?: unknown } = {};
			jest.isolateModules(() => {
				copy.sessions = require('./managementSessions').managementSessions;
				copy.pending = require('./managementSignIn').pendingSignIns;
			});
			return copy;
		};

		const firstCopy = loadCopy();
		const secondCopy = loadCopy();

		expect(secondCopy.sessions).toBe(firstCopy.sessions);
		expect(secondCopy.pending).toBe(firstCopy.pending);
	});
});
