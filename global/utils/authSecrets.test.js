const {
	PHASE_DEVELOPMENT_SERVER,
	PHASE_PRODUCTION_BUILD,
	PHASE_PRODUCTION_SERVER,
} = require('next/constants');

const { findAuthSecretProblems } = require('./authSecrets');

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

describe('Stage startup', () => {
	const managedVariables = [...Object.keys(keycloakSettings), 'NEXT_PUBLIC_AUTH_PROVIDER', 'SESSION_ENCRYPTION_SECRET'];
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

	it('builds without the settings or secrets, since images are built before they are injected', () => {
		expect(() => loadConfigFor(PHASE_PRODUCTION_BUILD)).not.toThrow();
	});

	it('builds with some but not all Keycloak settings, since only the server phases check them', () => {
		process.env.NEXT_PUBLIC_KEYCLOAK_HOST = keycloakSettings.NEXT_PUBLIC_KEYCLOAK_HOST;

		expect(() => loadConfigFor(PHASE_PRODUCTION_BUILD)).not.toThrow();
	});
});
