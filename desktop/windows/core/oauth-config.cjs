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
 * Precedence: explicit environment override, credentials packaged with this build,
 * then a per-user file only as a fallback for older/development builds. A stale
 * local config must never replace the known-good credentials shipped with NVU.
 */
function loadOAuthConfig({ packagedPath, userPath, env = process.env }) {
  const packaged = readJson(packagedPath);
  const installed = packaged.installed && typeof packaged.installed === 'object' ? packaged.installed : packaged;
  const bundledId = nonEmptyString(packaged.clientId) || nonEmptyString(installed.client_id);
  const bundledSecret = nonEmptyString(packaged.clientSecret) || nonEmptyString(installed.client_secret);
  const envId = nonEmptyString(env?.NVU_GOOGLE_DESKTOP_CLIENT_ID);
  const envSecret = nonEmptyString(env?.NVU_GOOGLE_DESKTOP_CLIENT_SECRET);
  // A complete credential pair needs no per-user file, even if a legacy
  // config is corrupt. Keep IDs and secrets paired for distribution builds.
  if (envId && envSecret) return { clientId: envId, clientSecret: envSecret };
  if (bundledId && bundledSecret) return { clientId: bundledId, clientSecret: bundledSecret };
  const user = userPath ? readJson(userPath, true) : {};
  // Accept both the NVU's flat config and Google's downloaded Desktop JSON
  // shape: { "installed": { "client_id": "...", "client_secret": "..." } }.
  const packagedClient = packaged.installed && typeof packaged.installed === 'object' ? packaged.installed : packaged;
  const userClient = user.installed && typeof user.installed === 'object' ? user.installed : user;
  return {
    // An explicit administrator override wins. Otherwise, prefer the complete
    // credentials baked into this build so stale per-user files cannot break login.
    // The per-user file is only a fallback for older or development builds.
    clientId:
      nonEmptyString(env?.NVU_GOOGLE_DESKTOP_CLIENT_ID) ||
      nonEmptyString(packaged.clientId) ||
      nonEmptyString(packagedClient.client_id) ||
      nonEmptyString(user.clientId) ||
      nonEmptyString(userClient.client_id) ||
      nonEmptyString(user.client_id),
    clientSecret:
      nonEmptyString(env?.NVU_GOOGLE_DESKTOP_CLIENT_SECRET) ||
      nonEmptyString(packaged.clientSecret) ||
      nonEmptyString(packagedClient.client_secret) ||
      nonEmptyString(user.clientSecret) ||
      nonEmptyString(userClient.client_secret) ||
      nonEmptyString(user.client_secret),
  };

}

module.exports = { loadOAuthConfig };
