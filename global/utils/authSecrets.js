// CommonJS, because next.config.js requires it.

const KEYCLOAK_SECRETS = ['KEYCLOAK_CLIENT_SECRET', 'SESSION_ENCRYPTION_SECRET'];

// The session secret keys Stage's session cookie, so a short value is a guessable key.
const MINIMUM_SESSION_SECRET_LENGTH = 32;

/**
 * Describes each way `env` falls short of what Keycloak sign-in needs: a required secret missing or empty,
 * or a session secret shorter than 32 characters. Nothing is required when Keycloak sign-in is not configured.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {string[]}
 */
const keycloakSecretProblems = (env) => {
	const missing = KEYCLOAK_SECRETS.filter((name) => !env[name]).map((name) => `${name} is required`);
	const sessionSecret = env.SESSION_ENCRYPTION_SECRET;
	const isSessionSecretTooShort = Boolean(sessionSecret) && sessionSecret.length < MINIMUM_SESSION_SECRET_LENGTH;
	return isSessionSecretTooShort
		? [...missing, `SESSION_ENCRYPTION_SECRET must be at least ${MINIMUM_SESSION_SECRET_LENGTH} characters`]
		: missing;
};

/**
 * Describes why `env` names a sign-in provider Stage does not offer, or undefined when it names Keycloak or none.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {string | undefined}
 */
const findAuthProviderProblem = (env) => {
	const provider = (env.NEXT_PUBLIC_AUTH_PROVIDER || '').toLowerCase();
	return provider === '' || provider === 'keycloak'
		? undefined
		: 'NEXT_PUBLIC_AUTH_PROVIDER must be keycloak or unset, since Keycloak is the only sign-in Stage offers; see docs/migration.md';
};

const findAuthSecretProblems = (env) =>
	(env.NEXT_PUBLIC_AUTH_PROVIDER || '').toLowerCase() === 'keycloak' ? keycloakSecretProblems(env) : [];

/**
 * Stops Stage from starting when it names a sign-in provider other than Keycloak, or configures Keycloak sign-in
 * without the secrets it needs.
 *
 * @param {Record<string, string | undefined>} env
 */
const assertAuthSecrets = (env) => {
	const providerProblem = findAuthProviderProblem(env);
	if (providerProblem) {
		throw new Error(`Stage cannot start: ${providerProblem}`);
	}
	const problems = findAuthSecretProblems(env);
	if (problems.length > 0) {
		throw new Error(`Stage cannot start with Keycloak sign-in: ${problems.join('; ')}`);
	}
};

module.exports = { assertAuthSecrets, findAuthProviderProblem, findAuthSecretProblems };
