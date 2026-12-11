const fs = require('node:fs');

function readJson(file, optional = false) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('O arquivo OAuth precisa conter um objeto JSON.');
    return value;
  } catch (error) {
    if (optional && error.code === 'ENOENT') return {};
    throw error;
  }
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

/**
 * A stale, blank user config must not erase the packaged Desktop client settings.
 * Non-empty user values remain supported for local overrides; environment wins last.
 */
function loadOAuthConfig({ packagedPath, userPath, env = process.env }) {
  const packaged = readJson(packagedPath);
  const user = userPath ? readJson(userPath, true) : {};
  const config = {};

  for (const [key, envKey] of [
    ['clientId', 'NVU_GOOGLE_DESKTOP_CLIENT_ID'],
    ['clientSecret', 'NVU_GOOGLE_DESKTOP_CLIENT_SECRET'],
  ]) {
    config[key] = nonEmptyString(packaged[key]);
    if (nonEmptyString(user[key])) config[key] = nonEmptyString(user[key]);
    if (nonEmptyString(env?.[envKey])) config[key] = nonEmptyString(env[envKey]);
  }
  return config;
}

module.exports = { loadOAuthConfig };
