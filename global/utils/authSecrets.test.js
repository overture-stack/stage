const {
	PHASE_DEVELOPMENT_SERVER,
	PHASE_PRODUCTION_BUILD,
	PHASE_PRODUCTION_SERVER,
} = require('next/constants');

const {
	findAuthSecretProblems,
	findIgnoredBooleanSettings,
	findManagementProblems,
	findRetiredVariables,
} = require('./authSecrets');

const sessionSecretOfLength = (length) => 's'.repeat(length);

const keycloakSettings = {
	KEYCLOAK_CLIENT_SECRET: 'client-secret',
	NEXT_PUBLIC_KEYCLOAK_CLIENT_ID: 'webclient',
	NEXT_PUBLIC_KEYCLOAK_HOST: 'https://keycloak.example.org',
	NEXT_PUBLIC_KEYCLOAK_REALM: 'overture',
};

const signInSettings = {
	...keycloakSettings,
	SESSION_ENCRYPTION_SECRET: sessionSecretOfLength(32),
};

describe('findAuthSecretProblems', () => {
	it('names nothing when all four Keycloak settings and a valid session secret are set', () => {
		expect(findAuthSecretProblems(signInSettings)).toEqual([]);
	});

	it('names nothing when none of the Keycloak settings is set, whatever the session secret holds', () => {
		expect(findAuthSecretProblems({})).toEqual([]);
		expect(findAuthSecretProblems({ SESSION_ENCRYPTION_SECRET: sessionSecretOfLength(3) })).toEqual([]);
	});

	it('treats empty Keycloak settings as not set', () => {
		expect(
			findAuthSecretProblems({
				KEYCLOAK_CLIENT_SECRET: '',
				NEXT_PUBLIC_KEYCLOAK_CLIENT_ID: '',
				NEXT_PUBLIC_KEYCLOAK_HOST: '',
				NEXT_PUBLIC_KEYCLOAK_REALM: '',
			}),
		).toEqual([]);
	});

	it.each(Object.keys(keycloakSettings))('names %s when it is the only Keycloak setting missing', (name) => {
		expect(findAuthSecretProblems({ ...signInSettings, [name]: '' })).toEqual([`${name} is required`]);
	});

	it.each(Object.keys(keycloakSettings))('requires everything else when only %s is set', (name) => {
		const others = Object.keys(keycloakSettings).filter((other) => other !== name);

		const problems = findAuthSecretProblems({ [name]: keycloakSettings[name] });

		expect([...problems].sort()).toEqual(
			[...others.map((other) => `${other} is required`), 'SESSION_ENCRYPTION_SECRET is required'].sort(),
		);
	});

	it('names the session secret when it is missing with sign-in on', () => {
		expect(findAuthSecretProblems({ ...keycloakSettings })).toEqual(['SESSION_ENCRYPTION_SECRET is required']);
	});

	it('treats an empty session secret as missing', () => {
		expect(findAuthSecretProblems({ ...signInSettings, SESSION_ENCRYPTION_SECRET: '' })).toEqual([
			'SESSION_ENCRYPTION_SECRET is required',
		]);
	});

	it('refuses a session secret shorter than 32 characters, naming the requirement', () => {
		expect(findAuthSecretProblems({ ...signInSettings, SESSION_ENCRYPTION_SECRET: sessionSecretOfLength(31) })).toEqual(
			['SESSION_ENCRYPTION_SECRET must be at least 32 characters'],
		);
	});

	it('accepts a session secret of exactly 32 characters', () => {
		expect(findAuthSecretProblems({ ...signInSettings, SESSION_ENCRYPTION_SECRET: sessionSecretOfLength(32) })).toEqual(
			[],
		);
	});

	it('ignores NEXT_PUBLIC_AUTH_PROVIDER, whatever it holds', () => {
		expect(findAuthSecretProblems({ NEXT_PUBLIC_AUTH_PROVIDER: 'keycloak' })).toEqual([]);
		expect(findAuthSecretProblems({ ...signInSettings, NEXT_PUBLIC_AUTH_PROVIDER: 'ego' })).toEqual([]);
	});
});

const managementOn = {
	NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: 'true',
	USHER_MANAGEMENT_API_URL: 'http://controller.test',
};

describe('findManagementProblems', () => {
	it.each([[undefined], [''], [' '], ['false'], ['FALSE'], ['False'], ['0'], ['yes'], ['on'], ['ture']])(
		'names nothing when the management flag is %p, which leaves management off, whatever else is set',
		(flag) => {
			expect(findManagementProblems({ NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: flag })).toEqual([]);
			expect(
				findManagementProblems({
					NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: flag,
					USHER_MANAGEMENT_API_URL: 'http://controller.test',
				}),
			).toEqual([]);
		},
	);

	it.each([['true'], ['TRUE'], ['True'], [' true'], ['1']])('accepts the flag %p as on', (flag) => {
		expect(
			findManagementProblems({ ...signInSettings, ...managementOn, NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: flag }),
		).toEqual([]);
	});

	it('names the Management API address when management is on without it', () => {
		expect(findManagementProblems({ ...signInSettings, NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: 'true' })).toEqual([
			'USHER_MANAGEMENT_API_URL is required when NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED is on',
		]);
	});

	it('treats an empty Management API address as missing', () => {
		expect(
			findManagementProblems({
				...signInSettings,
				NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: 'true',
				USHER_MANAGEMENT_API_URL: '',
			}),
		).toEqual(['USHER_MANAGEMENT_API_URL is required when NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED is on']);
	});

	it('names the Keycloak settings when management is on with sign-in off', () => {
		expect(findManagementProblems(managementOn)).toEqual([
			'NEXT_PUBLIC_KEYCLOAK_HOST, NEXT_PUBLIC_KEYCLOAK_REALM, NEXT_PUBLIC_KEYCLOAK_CLIENT_ID and KEYCLOAK_CLIENT_SECRET are required when NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED is on, since management needs sign-in',
		]);
	});

	it('names both when management is on with neither the address nor sign-in', () => {
		expect(findManagementProblems({ NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: 'true' })).toHaveLength(2);
	});

	it('names nothing when management is on with sign-in on and the address set', () => {
		expect(findManagementProblems({ ...signInSettings, ...managementOn })).toEqual([]);
	});

	it.each([['1'], [' TRUE ']])('requires the address and sign-in when the flag is %p', (flag) => {
		expect(findManagementProblems({ NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: flag })).toHaveLength(2);
	});

	it('leaves partial Keycloak settings to the sign-in check', () => {
		expect(
			findManagementProblems({
				...managementOn,
				NEXT_PUBLIC_KEYCLOAK_HOST: keycloakSettings.NEXT_PUBLIC_KEYCLOAK_HOST,
			}),
		).toEqual([]);
	});
});

describe('findIgnoredBooleanSettings', () => {
	it.each([[undefined], [''], ['true'], ['FALSE'], ['1'], ['0'], [' true ']])(
		'names nothing for the flag %p',
		(flag) => {
			expect(findIgnoredBooleanSettings({ NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: flag })).toEqual([]);
		},
	);

	it.each([['yes'], ['on'], ['ture']])('names the management flag when it holds %p', (flag) => {
		expect(findIgnoredBooleanSettings({ NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: flag })).toEqual([
			'NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED',
		]);
	});
});

const retiredVariables = [
	'EGO_PUBLIC_KEY',
	'NEXT_PUBLIC_EGO_API_ROOT',
	'NEXT_PUBLIC_EGO_CLIENT_ID',
	'NEXT_PUBLIC_SSO_PROVIDERS',
];

describe('findRetiredVariables', () => {
	it.each(retiredVariables)('names %s when it holds a value', (name) => {
		expect(findRetiredVariables({ [name]: 'a-value' })).toEqual([name]);
	});

	it.each([[''], ['   '], ['\t\n'], [undefined]])('names nothing for a value of %p', (value) => {
		expect(findRetiredVariables(Object.fromEntries(retiredVariables.map((name) => [name, value])))).toEqual([]);
	});

	it('names every retired variable that holds a value, and no other', () => {
		expect(
			findRetiredVariables({
				...keycloakSettings,
				ACCESSTOKEN_ENCRYPTION_SECRET: 'never-released',
				EGO_PUBLIC_KEY: 'key',
				NEXT_PUBLIC_AUTH_PROVIDER: 'ego',
			}),
		).toEqual(['EGO_PUBLIC_KEY']);
	});
});

describe('Stage startup', () => {
	const managedVariables = [
		...retiredVariables,
		...Object.keys(keycloakSettings),
		'NEXT_PUBLIC_AUTH_PROVIDER',
		'NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED',
		'SESSION_ENCRYPTION_SECRET',
		'USHER_MANAGEMENT_API_URL',
	];
	const saved = Object.fromEntries(managedVariables.map((name) => [name, process.env[name]]));

	const loadConfigFor = (phase) => require('../../next.config.js')(phase, { defaultConfig: {} });

	beforeEach(() => {
		managedVariables.forEach((name) => delete process.env[name]);
	});

	afterAll(() => {
		managedVariables.forEach((name) =>
			saved[name] === undefined ? delete process.env[name] : (process.env[name] = saved[name]),
		);
	});

	it('starts the production server with sign-in off when no Keycloak setting is set', () => {
		expect(() => loadConfigFor(PHASE_PRODUCTION_SERVER)).not.toThrow();
	});

	it('starts the development server with sign-in off when no Keycloak setting is set', () => {
		expect(() => loadConfigFor(PHASE_DEVELOPMENT_SERVER)).not.toThrow();
	});

	it('starts the production server when all four Keycloak settings and the session secret are set', () => {
		Object.assign(process.env, signInSettings);

		expect(() => loadConfigFor(PHASE_PRODUCTION_SERVER)).not.toThrow();
	});

	it('refuses to start the production server with some but not all Keycloak settings, naming the missing ones', () => {
		Object.assign(process.env, {
			NEXT_PUBLIC_KEYCLOAK_HOST: keycloakSettings.NEXT_PUBLIC_KEYCLOAK_HOST,
			SESSION_ENCRYPTION_SECRET: signInSettings.SESSION_ENCRYPTION_SECRET,
		});

		expect(() => loadConfigFor(PHASE_PRODUCTION_SERVER)).toThrow(
			/Stage cannot start.*NEXT_PUBLIC_KEYCLOAK_REALM is required; NEXT_PUBLIC_KEYCLOAK_CLIENT_ID is required; KEYCLOAK_CLIENT_SECRET is required/,
		);
	});

	it('refuses to start the development server with some but not all Keycloak settings', () => {
		process.env.KEYCLOAK_CLIENT_SECRET = keycloakSettings.KEYCLOAK_CLIENT_SECRET;

		expect(() => loadConfigFor(PHASE_DEVELOPMENT_SERVER)).toThrow(/NEXT_PUBLIC_KEYCLOAK_HOST is required/);
	});

	it('refuses to start the production server with sign-in on and no session secret, naming it', () => {
		Object.assign(process.env, keycloakSettings);

		expect(() => loadConfigFor(PHASE_PRODUCTION_SERVER)).toThrow(/SESSION_ENCRYPTION_SECRET is required/);
	});

	it('refuses to start the production server with sign-in on and a placeholder session secret', () => {
		Object.assign(process.env, signInSettings, { SESSION_ENCRYPTION_SECRET: 'abc' });

		expect(() => loadConfigFor(PHASE_PRODUCTION_SERVER)).toThrow(/at least 32 characters/);
	});

	it('does not read NEXT_PUBLIC_AUTH_PROVIDER', () => {
		process.env.NEXT_PUBLIC_AUTH_PROVIDER = 'ego';

		expect(() => loadConfigFor(PHASE_PRODUCTION_SERVER)).not.toThrow();
	});

	it('starts the production server with management on, sign-in on and the Management API address set', () => {
		Object.assign(process.env, signInSettings, managementOn);

		expect(() => loadConfigFor(PHASE_PRODUCTION_SERVER)).not.toThrow();
	});

	it('starts the production server with management off and the Management API address set', () => {
		process.env.USHER_MANAGEMENT_API_URL = managementOn.USHER_MANAGEMENT_API_URL;

		expect(() => loadConfigFor(PHASE_PRODUCTION_SERVER)).not.toThrow();
	});

	it('starts the production server with the management flag false and nothing else about management', () => {
		process.env.NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED = 'False';

		expect(() => loadConfigFor(PHASE_PRODUCTION_SERVER)).not.toThrow();
	});

	it.each([['yes'], ['on'], ['ture']])(
		'starts the production server with management off when the flag holds %p, which it does not accept',
		(flag) => {
			Object.assign(process.env, { NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: flag });
			const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

			expect(() => loadConfigFor(PHASE_PRODUCTION_SERVER)).not.toThrow();
			warn.mockRestore();
		},
	);

	it('refuses to start the production server with the flag 1 and no Management API address, since 1 is on', () => {
		Object.assign(process.env, signInSettings, { NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: '1' });

		expect(() => loadConfigFor(PHASE_PRODUCTION_SERVER)).toThrow(/USHER_MANAGEMENT_API_URL is required/);
	});

	describe('when the management flag holds a value Stage does not accept', () => {
		const ignoredValue = 'yes-please-9';
		let warnings;

		beforeEach(() => {
			warnings = [];
			jest.spyOn(console, 'warn').mockImplementation((line) => warnings.push(JSON.parse(line)));
			process.env.NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED = ignoredValue;
		});

		afterEach(() => jest.restoreAllMocks());

		it('warns once at startup, naming the variable and the values it accepts', () => {
			loadConfigFor(PHASE_PRODUCTION_SERVER);

			expect(warnings).toEqual([
				expect.objectContaining({
					accepted: 'true, false, 1 or 0',
					event: 'config.boolean_value_ignored',
					variable: 'NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED',
				}),
			]);
		});

		it('never writes the value into the warning', () => {
			loadConfigFor(PHASE_PRODUCTION_SERVER);

			expect(JSON.stringify(warnings)).not.toContain(ignoredValue);
		});

		it('warns in the development server too', () => {
			loadConfigFor(PHASE_DEVELOPMENT_SERVER);

			expect(warnings).toHaveLength(1);
		});

		it('does not warn at build, since only the server phases check', () => {
			loadConfigFor(PHASE_PRODUCTION_BUILD);

			expect(warnings).toEqual([]);
		});

		it.each([[undefined], [''], ['true'], ['False'], ['1'], ['0']])('does not warn when the flag is %p', (flag) => {
			if (flag === undefined) {
				delete process.env.NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED;
			} else {
				process.env.NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED = flag;
			}
			if (flag === 'true' || flag === '1') {
				Object.assign(process.env, signInSettings, { USHER_MANAGEMENT_API_URL: 'http://controller.test' });
			}

			loadConfigFor(PHASE_PRODUCTION_SERVER);

			expect(warnings).toEqual([]);
		});
	});

	it('refuses to start the production server with management on and no Management API address', () => {
		Object.assign(process.env, signInSettings, { NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: 'true' });

		expect(() => loadConfigFor(PHASE_PRODUCTION_SERVER)).toThrow(
			/Stage cannot start: USHER_MANAGEMENT_API_URL is required.*See docs\/deployment\.md#configuration$/,
		);
	});

	it('refuses to start the development server with management on and sign-in off', () => {
		Object.assign(process.env, managementOn);

		expect(() => loadConfigFor(PHASE_DEVELOPMENT_SERVER)).toThrow(
			/Stage cannot start: NEXT_PUBLIC_KEYCLOAK_HOST.*since management needs sign-in\. See docs\/deployment\.md#configuration$/,
		);
	});

	it('builds with management on and nothing else set, since only the server phases check', () => {
		Object.assign(process.env, { NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED: 'true' });

		expect(() => loadConfigFor(PHASE_PRODUCTION_BUILD)).not.toThrow();
	});

	describe('when retired EGO variables are still set', () => {
		const secretLikeValue = 'sk-retired-9f3a7c1e5b2d';
		let warnings;

		beforeEach(() => {
			warnings = [];
			jest.spyOn(console, 'warn').mockImplementation((line) => warnings.push(JSON.parse(line)));
		});

		afterEach(() => jest.restoreAllMocks());

		it.each(retiredVariables)('warns once that %s is no longer read, linking the migration entry', (name) => {
			process.env[name] = secretLikeValue;

			loadConfigFor(PHASE_PRODUCTION_SERVER);

			expect(warnings).toEqual([
				expect.objectContaining({
					event: 'config.variable_unread',
					message: `${name} is no longer read and has no effect: remove it. See docs/migration.md#ego-removed`,
					variable: name,
				}),
			]);
		});

		it('warns once for each retired variable that is set, and no more', () => {
			retiredVariables.forEach((name) => (process.env[name] = secretLikeValue));

			loadConfigFor(PHASE_PRODUCTION_SERVER);

			expect(warnings.map((warning) => warning.variable).sort()).toEqual([...retiredVariables].sort());
		});

		it('writes no value into any warning', () => {
			retiredVariables.forEach((name) => (process.env[name] = secretLikeValue));

			loadConfigFor(PHASE_PRODUCTION_SERVER);

			expect(JSON.stringify(warnings)).not.toContain(secretLikeValue);
		});

		it('warns in the development server too', () => {
			process.env.EGO_PUBLIC_KEY = secretLikeValue;

			loadConfigFor(PHASE_DEVELOPMENT_SERVER);

			expect(warnings).toHaveLength(1);
		});

		it.each([[''], ['   ']])('warns of nothing when the variables hold %p', (value) => {
			retiredVariables.forEach((name) => (process.env[name] = value));

			loadConfigFor(PHASE_PRODUCTION_SERVER);

			expect(warnings).toEqual([]);
		});

		it('warns of nothing when none is set', () => {
			loadConfigFor(PHASE_PRODUCTION_SERVER);

			expect(warnings).toEqual([]);
		});

		it('does not warn at build, since only the server phases check', () => {
			retiredVariables.forEach((name) => (process.env[name] = secretLikeValue));

			loadConfigFor(PHASE_PRODUCTION_BUILD);

			expect(warnings).toEqual([]);
		});

		it('still starts with all of them set, with or without sign-in', () => {
			retiredVariables.forEach((name) => (process.env[name] = secretLikeValue));

			expect(() => loadConfigFor(PHASE_PRODUCTION_SERVER)).not.toThrow();

			Object.assign(process.env, signInSettings);

			expect(() => loadConfigFor(PHASE_PRODUCTION_SERVER)).not.toThrow();
		});

		it('does not warn of NEXT_PUBLIC_AUTH_PROVIDER, which never shipped in a release', () => {
			process.env.NEXT_PUBLIC_AUTH_PROVIDER = 'ego';

			loadConfigFor(PHASE_PRODUCTION_SERVER);

			expect(warnings).toEqual([]);
		});
	});

	it('builds without the settings or secrets, since images are built before they are injected', () => {
		expect(() => loadConfigFor(PHASE_PRODUCTION_BUILD)).not.toThrow();
	});

	it('builds with some but not all Keycloak settings, since only the server phases check them', () => {
		process.env.NEXT_PUBLIC_KEYCLOAK_HOST = keycloakSettings.NEXT_PUBLIC_KEYCLOAK_HOST;

		expect(() => loadConfigFor(PHASE_PRODUCTION_BUILD)).not.toThrow();
	});
});
