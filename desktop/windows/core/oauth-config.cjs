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
  // Accept both the NVU's flat config and Google's downloaded Desktop JSON
  // shape: { "installed": { "client_id": "...", "client_secret": "..." } }.
  const packagedClient = packaged.installed && typeof packaged.installed === 'object' ? packaged.installed : packaged;
  const userClient = user.installed && typeof user.installed === 'object' ? user.installed : user;
  return {
    clientId:
      nonEmptyString(env?.NVU_GOOGLE_DESKTOP_CLIENT_ID) ||
      nonEmptyString(user.clientId) ||
      nonEmptyString(userClient.client_id) ||
      nonEmptyString(user.client_id) ||
      nonEmptyString(packaged.clientId) ||
      nonEmptyString(packagedClient.client_id),
    // Google documents this as optional for Desktop clients, but some token
    // endpoint configurations still reject the exchange without it. Keep it
    // out of public packages; allow a per-user file or environment override.
    clientSecret:
      nonEmptyString(env?.NVU_GOOGLE_DESKTOP_CLIENT_SECRET) ||
      nonEmptyString(user.clientSecret) ||
      nonEmptyString(userClient.client_secret) ||
      nonEmptyString(user.client_secret) ||
      nonEmptyString(packaged.clientSecret) ||
      nonEmptyString(packagedClient.client_secret),
  };

}

module.exports = { loadOAuthConfig };
