// CommonJS, because the startup check in authSecrets.js, which next.config.js requires, reads settings with it too.

// Word pairs such as yes/no and on/off are left out on purpose: "no" and "on" are one transposition apart and mean
// opposites, so accepting both would turn a slip into an inverted setting.
const ACCEPTED = new Map([
	['0', false],
	['1', true],
	['false', false],
	['true', true],
]);

/**
 * Reads a configuration value as a boolean, the one reading shared by the startup check and `getConfig()` so they
 * cannot disagree. Accepts `true` and `1` as on, and `false` and `0` as off, in any letter case with surrounding
 * whitespace ignored. Unset or empty means off. Any other value also means off and is reported as ignored, so a
 * caller can warn without ever echoing the value.
 *
 * @param {string | undefined} value the configured value, usually an environment variable's raw text.
 * @returns {{ isIgnored: boolean, isOn: boolean }}
 */
const readBooleanSetting = (value) => {
	const normalized = (value || '').trim().toLowerCase();
	if (normalized === '') {
		return { isIgnored: false, isOn: false };
	}
	const accepted = ACCEPTED.get(normalized);
	return accepted === undefined ? { isIgnored: true, isOn: false } : { isIgnored: false, isOn: accepted };
};

module.exports = { readBooleanSetting };
