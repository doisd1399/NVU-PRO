import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const service = read("../src/services/arenaPassService.ts");
const panel = read("../src/components/admin/ArenaPassManager.tsx");
const senior = read("../src/pages/admin/SeniorPanel.tsx");
const rules = read("../firestore.rules");

assert.match(service, /export async function grantArenaPass/);
assert.match(service, /export async function revokeArenaPass/);
assert.match(service, /export async function hasArenaBetaAccess/);
assert.match(service, /environment: "beta"/);
assert.match(service, /status: "active"/);
assert.match(service, /status: "revoked"/);
assert.match(service, /arena_access_pass_audits/);
assert.match(service, /encodeURIComponent/);
assert.match(service, /isDriverRecord/);
assert.doesNotMatch(service, /expiresAt|expires_at/);
assert.match(panel, /Gerenciamento de Passes — Arena Beta/);
assert.match(panel, /Sem vencimento/);
assert.match(panel, /Confirmar revogação/);
assert.match(senior, /"arenaPasses"/);
assert.match(senior, /<ArenaPassManager\s*\/>/);
assert.match(rules, /match \/arena_access_passes\/\{passId\}/);
assert.match(rules, /match \/arena_access_pass_audits\/\{auditId\}/);
assert.match(rules, /!isArenaPassPath\(document\)/);

console.log("Arena Beta Passes: contratos estáticos validados.");
