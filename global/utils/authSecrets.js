// CommonJS, because next.config.js requires it.

const { readBooleanSetting } = require('./booleanSetting');

// Sign-in is on when all of these are set and off when none is; any other combination stops Stage from starting.
const KEYCLOAK_SETTINGS = [
	'NEXT_PUBLIC_KEYCLOAK_HOST',
	'NEXT_PUBLIC_KEYCLOAK_REALM',
	'NEXT_PUBLIC_KEYCLOAK_CLIENT_ID',
	'KEYCLOAK_CLIENT_SECRET',
];

// The session secret keys Stage's session cookie, so a short value is a guessable key.
const MINIMUM_SESSION_SECRET_LENGTH = 32;

/**
 * Describes each way `env` falls short of what sign-in needs once any Keycloak setting is set: a Keycloak setting
 * missing or empty, a session secret missing or empty, or a session secret shorter than 32 characters. Nothing is
 * required when no Keycloak setting is set, since sign-in is then off.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {string[]}
 */
const findAuthSecretProblems = (env) => {
	if (!KEYCLOAK_SETTINGS.some((name) => env[name])) {
		return [];
	}
	const missing = [...KEYCLOAK_SETTINGS, 'SESSION_ENCRYPTION_SECRET']
		.filter((name) => !env[name])
		.map((name) => `${name} is required`);
	const sessionSecret = env.SESSION_ENCRYPTION_SECRET;
	const isSessionSecretTooShort = Boolean(sessionSecret) && sessionSecret.length < MINIMUM_SESSION_SECRET_LENGTH;
	return isSessionSecretTooShort
		? [...missing, `SESSION_ENCRYPTION_SECRET must be at least ${MINIMUM_SESSION_SECRET_LENGTH} characters`]
		: missing;
};

const MANAGEMENT_FLAG = 'NEXT_PUBLIC_USHER_MANAGEMENT_ENABLED';

// Settings read as booleans, whose unrecognized values are reported at startup rather than refused.
const BOOLEAN_SETTINGS = [MANAGEMENT_FLAG];

/**
 * Names each boolean setting in `env` whose value is not one `readBooleanSetting` accepts, so Stage reads it as off.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {string[]}
 */
const findIgnoredBooleanSettings = (env) => BOOLEAN_SETTINGS.filter((name) => readBooleanSetting(env[name]).isIgnored);

/**
 * Describes each way `env` falls short of what management needs. Management is on when the flag reads as on, per
 * `readBooleanSetting`; a value that reader ignores leaves it off and never stops Stage. With management on, the
 * Management API address must be set, and so must the Keycloak settings, since management needs sign-in. Partial
 * Keycloak settings are left to `findAuthSecretProblems`. Nothing is required with management off.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {string[]}
 */
const findManagementProblems = (env) => {
	if (!readBooleanSetting(env[MANAGEMENT_FLAG]).isOn) {
		return [];
	}
	const missingAddress = env.USHER_MANAGEMENT_API_URL
		? []
		: [`USHER_MANAGEMENT_API_URL is required when ${MANAGEMENT_FLAG} is on`];
	const isSignInOff = !KEYCLOAK_SETTINGS.some((name) => env[name]);
	const missingSignIn = isSignInOff
		? [
				`${KEYCLOAK_SETTINGS.slice(0, -1).join(', ')} and ${KEYCLOAK_SETTINGS.slice(-1)} are required when ${MANAGEMENT_FLAG} is on, since management needs sign-in`,
			]
		: [];
	return [...missingAddress, ...missingSignIn];
};

const CONFIGURATION_GUIDE = 'See docs/deployment.md#configuration';

// Read by releases before Keycloak became the only sign-in, and by nothing since. See docs/migration.md#ego-removed.
const RETIRED_VARIABLES = [
	'EGO_PUBLIC_KEY',
	'NEXT_PUBLIC_EGO_API_ROOT',
	'NEXT_PUBLIC_EGO_CLIENT_ID',
	'NEXT_PUBLIC_SSO_PROVIDERS',
];

/**
 * Names each retired variable that `env` still sets to a value that is not blank once trimmed.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {string[]}
 */
const findRetiredVariables = (env) => RETIRED_VARIABLES.filter((name) => (env[name] || '').trim() !== '');

/** Logs one configuration warning to the server log as structured JSON, with a timestamp. */
const warnConfiguration = (fields) => {
	console.warn(JSON.stringify({ ...fields, timestamp: new Date().toISOString() }));
};

/**
 * Warns about each boolean setting `findIgnoredBooleanSettings` names, once per call, naming the variable and the
 * accepted values but never the value. Warns the same way about each variable `findRetiredVariables` names, in text
 * built from the variable's name alone, since a retired variable can hold a secret. Then stops Stage from starting
 * when some but not all Keycloak settings are set, when sign-in is on without a session secret that meets its rule,
 * or when the management settings fall short of what `findManagementProblems` describes. Naming what is missing is
 * the whole message, and the guide that lists every combination follows it.
 *
 * @param {Record<string, string | undefined>} env
 */
const assertAuthSecrets = (env) => {
	findIgnoredBooleanSettings(env).forEach((variable) =>
		warnConfiguration({
			accepted: 'true, false, 1 or 0',
			event: 'config.boolean_value_ignored',
			outcome: 'ignored',
			reason: 'unrecognized_value',
			variable,
		}),
	);
	findRetiredVariables(env).forEach((variable) =>
		warnConfiguration({
			event: 'config.variable_unread',
			message: `${variable} is no longer read and has no effect: remove it. See docs/migration.md#ego-removed`,
			outcome: 'ignored',
			reason: 'retired_variable',
			variable,
		}),
	);
	const signInProblems = findAuthSecretProblems(env);
	if (signInProblems.length > 0) {
		throw new Error(`Stage cannot start with Keycloak sign-in: ${signInProblems.join('; ')}. ${CONFIGURATION_GUIDE}`);
	}
	const managementProblems = findManagementProblems(env);
	if (managementProblems.length > 0) {
		throw new Error(`Stage cannot start: ${managementProblems.join('; ')}. ${CONFIGURATION_GUIDE}`);
	}
};

module.exports = {
	assertAuthSecrets,
	findAuthSecretProblems,
	findIgnoredBooleanSettings,
	findManagementProblems,
	findRetiredVariables,
};
