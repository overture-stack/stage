// CommonJS, because next.config.js requires it.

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

/**
 * Stops Stage from starting when some but not all Keycloak settings are set, or when sign-in is on without a
 * session secret that meets its rule. Naming what is missing is the whole message.
 *
 * @param {Record<string, string | undefined>} env
 */
const assertAuthSecrets = (env) => {
	const problems = findAuthSecretProblems(env);
	if (problems.length > 0) {
		throw new Error(`Stage cannot start with Keycloak sign-in: ${problems.join('; ')}. See docs/deployment.md#configuration`);
	}
};

module.exports = { assertAuthSecrets, findAuthSecretProblems };
