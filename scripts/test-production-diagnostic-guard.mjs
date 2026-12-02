// Prova que scripts/diagnostics/production-readonly.mjs é SOMENTE LEITURA e não vaza dados — sem tocar na produção.
// A rede é substituída por uma falsa (nenhuma requisição sai da máquina; o guarda de rede local também fica ativo).
// Confere: (1) só GET e os três POSTs de leitura; (2) nenhum endereço de escrita (deploy, patch, delete, commit, :batchWrite, upload);
// (3) o relatório não contém ids de documentos, e-mails, nomes ou endereços de arquivo dos dados falsos; (4) a categorização dos logos.
// Uso: node scripts/test-production-diagnostic-guard.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nvu-diag-"));
const log = path.join(dir, "calls.jsonl"), out = path.join(dir, "report.json"), stub = path.join(dir, "fake-net.mjs");
const SECRET = { id: "EMPRESA_SECRETA_ID_123", email: "dono@empresa-secreta.test", name: "Transportes Segredo", file: "empresas/EMPRESA_SECRETA_ID_123/company-logos/UID_SECRETO/1_logo.webp" };
fs.writeFileSync(stub, `
import fs from "node:fs";
const LOG = ${JSON.stringify(log)}, S = ${JSON.stringify(SECRET)};
const doc = (col, id, fields) => ({ document: { name: "projects/vtc-frota-log/databases/(default)/documents/" + col + "/" + id, fields } });
const s = v => ({ stringValue: v });
const url = p => "https://firebasestorage.googleapis.com/v0/b/vtc-frota-log.firebasestorage.app/o/" + encodeURIComponent(p) + "?alt=media&token=abc";
globalThis.fetch = async (u, init = {}) => {
  const method = init.method || "GET"; fs.appendFileSync(LOG, JSON.stringify({ method, url: String(u), body: init.body || null }) + "\\n");
  const body = init.body ? JSON.parse(init.body) : null; let json = {};
  const U = String(u);
  if (U.includes(":runQuery")) {
    const col = body.structuredQuery.from[0].collectionId;
    if (body.structuredQuery.where) json = [{ readTime: "x" }];
    else if (body.structuredQuery.startAt) json = [{ readTime: "x" }];
    else if (col === "frotas") json = [
      doc("frotas", S.id, { logoUrl: s(url(S.file)), logoStoragePath: s("empresas/" + S.id + "/registrations/antigo.jpg"), status: s("active"), ownerEmail: s(S.email), companyName: s(S.name) }),
      doc("frotas", "G1-ets2", { logoUrl: s(url("empresas/G1/company-logos/u/2.webp")), companyGroupId: s("G1") }),
      doc("frotas", "X2", { logoUrl: s(url("empresas/OUTRA/company-logos/u/3.webp")) }),
      doc("frotas", "X3", { logoUrl: s("https://i.imgur.example/" + S.name + ".png") }),
      doc("frotas", "X4", { logoUrl: s("") }), doc("frotas", "X5", {}), doc("frotas", "X6", { logoUrl: s("data:image/png;base64,AAAA") }) ];
    else if (col === "competitions") json = [doc("competitions", "C_SECRETA", { status: s("completed"), kind: s("challenge"), terms: { mapValue: { fields: { simulatorId: s("ets2") } } }, proposal: { mapValue: { fields: { id: s("p1") } } } })];
    else json = [{ readTime: "x" }];
  } else if (U.includes(":runAggregationQuery")) json = [{ result: { aggregateFields: { n: { integerValue: "7" } } } }];
  else if (U.includes("/releases?")) json = { releases: [{ name: "projects/vtc-frota-log/releases/cloud.firestore", rulesetName: "projects/vtc-frota-log/rulesets/r1" }, { name: "projects/vtc-frota-log/releases/firebase.storage/vtc-frota-log.firebasestorage.app", rulesetName: "projects/vtc-frota-log/rulesets/r2" }] };
  else if (U.includes("/rulesets/")) json = { source: { files: [{ name: "x.rules", content: "rules_version = '2';" }] } };
  else if (U.endsWith("/projects/vtc-frota-log")) json = { projectNumber: "123" };
  else if (U.includes(":getIamPolicy")) json = { bindings: [{ role: "roles/firebaserules.firestoreServiceAgent", members: ["serviceAccount:service-123@gcp-sa-firebasestorage.iam.gserviceaccount.com"] }, { role: "roles/owner", members: ["user:" + S.email] }] };
  else if (U.includes("storage/v1/b/") && U.includes("/o?")) json = { items: [{ timeCreated: new Date().toISOString(), name: S.file }] };
  return { ok: true, status: 200, text: async () => JSON.stringify(json) };
};
`);
const run = spawnSync(process.execPath, ["--import", path.resolve("scripts/guard-loopback-network.mjs"), "--import", stub, "scripts/diagnostics/production-readonly.mjs"],
  { env: { ...process.env, TOKEN: "fake-token", REPORT_PATH: out }, encoding: "utf8" });
assert.equal(run.status, 0, run.stderr || run.stdout);
const calls = fs.readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line));
const READ_POST = [/:getIamPolicy$/, /\/documents:runQuery$/, /\/documents:runAggregationQuery$/];
let ok = 0;
for (const c of calls) {
  const base = c.url.split("?")[0];
  assert.ok(c.method === "GET" || (c.method === "POST" && READ_POST.some(rx => rx.test(base))), `chamada não permitida: ${c.method} ${base}`);
  assert.doesNotMatch(base, /deploy|:commit|:batchWrite|:beginTransaction|setIamPolicy|upload|:patch|:delete|\/releases\/[^?]*:/i, `endereço de escrita: ${base}`);
  ok++;
}
const report = fs.readFileSync(out, "utf8");
for (const [what, value] of Object.entries(SECRET)) assert.ok(!report.includes(value), `o relatório contém ${what}`);
assert.ok(!report.includes("UID_SECRETO") && !report.includes("C_SECRETA") && !report.includes("abc"), "o relatório contém id ou token");
const r = JSON.parse(report);
const cats = r.itens.logos.frotas.logoUrl;
assert.equal(cats["firebasestorage (bucket atual) · empresas/{própria}/company-logos/…"], 1);
assert.equal(cats["firebasestorage (bucket atual) · empresas/{do grupo}/company-logos/…"], 1);
assert.equal(cats["firebasestorage (bucket atual) · empresas/{OUTRA empresa}/company-logos/…"], 1);
assert.equal(cats["https externo"], 1); assert.equal(cats["vazio"], 1); assert.equal(cats["ausente"], 1); assert.equal(cats["data-uri"], 1);
assert.equal(r.itens.logos.frotas.logoStoragePath["DIFERENTE do arquivo do logoUrl (antigo)"], 1);
assert.equal(r.itens.iam.temFirestoreServiceAgent, true);
assert.ok(!JSON.stringify(r.itens.iam).includes("user:"), "IAM: só os papéis do agente do Storage");
// O próprio script recusa escrita mesmo se alguém tentar acrescentar uma: o guarda vem antes do fetch.
const src = fs.readFileSync("scripts/diagnostics/production-readonly.mjs", "utf8");
assert.match(src, /Chamada recusada \(não é leitura\)/);
assert.ok(!/method:\s*"(PUT|PATCH|DELETE)"/.test(src) && !/api\("(PUT|PATCH|DELETE)"/.test(src), "o script não declara chamadas de escrita");
fs.rmSync(dir, { recursive: true, force: true });
console.log(`PASS diagnóstico somente leitura: ${ok} chamadas (todas GET ou POST de leitura), relatório sem ids/e-mails/nomes/arquivos, categorias corretas.`);
