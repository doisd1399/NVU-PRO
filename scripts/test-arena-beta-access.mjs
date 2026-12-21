import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");
const service = read("src/services/arenaBetaAccessService.ts");
const gate = read("src/components/competitions/ArenaBetaAccessGate.tsx");
const tab = read("src/components/admin/arena/ArenaBetaAccessTab.tsx");
const modal = read("src/components/admin/ArenaAdminModal.tsx");
const app = read("src/App.tsx");
const functions = read("functions/src/arenaBetaAccess.ts");
const competitions = read("functions/src/competitions.ts");
const rules = read("firestore.rules");
const metadata = JSON.parse(read("NVU_RELEASE_METADATA.json"));
const packageJson = JSON.parse(read("package.json"));
const desktop = JSON.parse(read("desktop/windows/package.json"));
const gradle = read("android/app/build.gradle");

assert.match(service, /arena_beta_access/);
assert.match(service, /getArenaAccessProfile/);
assert.doesNotMatch(service, /competition_passes/);
assert.match(gate, /activeRole === "admin" \? "company" : "driver"/);
assert.match(gate, /sem vencimento/i);
assert.match(gate, /não libera automaticamente/);
assert.match(tab, /Passes de acesso — Arena Beta/);
assert.match(tab, /Sem vencimento/);
assert.match(tab, /Reativar passe/);
assert.match(modal, /Acesso Beta/);
assert.match(app, /ArenaBetaAccessGate/);
assert.match(functions, /export const searchArenaBetaTargets/);
assert.match(functions, /export const listArenaBetaPasses/);
assert.match(functions, /export const grantArenaBetaPass/);
assert.match(functions, /export const revokeArenaBetaPass/);
assert.match(functions, /export async function requireArenaBetaAccess/);
assert.doesNotMatch(functions, /expiresAt|expires_at|validUntil/i);
assert.match(competitions, /requireArenaBetaAccess/);
assert.match(rules, /match \/arena_beta_access\/\{targetType\}\/targets\/\{targetId\}/);
assert.match(rules, /allow write: if false;/);
assert.match(packageJson.scripts["test:arena-beta-access"], /test-arena-beta-access\.mjs/);
// Release metadata is the single source of truth; these checks must remain valid
// when the app version advances without changing the Arena Beta contract.
assert.match(packageJson.version, /^\d+\.\d+\.\d+$/);
assert.equal(packageJson.version, metadata.webVersion, "package.json and release webVersion must match");
assert.match(metadata.androidVersion, /^\d+\.\d+\.\d+$/);
assert.ok(
  Number.isInteger(metadata.androidVersionCode) && metadata.androidVersionCode > 0,
  "androidVersionCode must be a positive integer"
);
assert.equal(Number(gradle.match(/versionCode\s+(\d+)/)?.[1]), metadata.androidVersionCode);
assert.equal(gradle.match(/versionName\s+"([^"]+)"/)?.[1], metadata.androidVersion);
assert.equal(desktop.version, "0.2.55");

console.log("Arena Beta Access: contratos estáticos validados.");
