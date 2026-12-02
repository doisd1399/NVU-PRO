// Arena NVU — P0, etapa 0 (Grupo A): regras REAIS do Firestore no emulador. SÓ dados locais (projeto demo, emulador).
// Dois tipos de verificação:
//   BASE      comportamento que precisa continuar igual depois das correções (falhar aqui = regressão).
//   REPRODUZ  problema conhecido da P0: a verificação confirma que o problema EXISTE hoje. Quando a correção entrar,
//             estas verificações serão invertidas (passarão a exigir o comportamento corrigido).
//   CORRIGIDO antiga verificação REPRODUZ (mesmo id), invertida na Etapa 1: agora exige o comportamento corrigido.
// Uso: node scripts/emulators-exec-clean.mjs firestore "node scripts/test-arena-p0-rules.mjs"
import assert from "node:assert/strict";
import fs from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore";

const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId, "somente o projeto demo local");
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/, "somente o emulador local");
const env = await initializeTestEnvironment({ projectId, firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
const as = (uid, token = {}) => env.authenticatedContext(uid, token).firestore();
const SENIOR = { senior: true };
const rows = [];
async function check(kind, id, name, fn) {
  const label = ok => kind === "BASE" ? (ok ? "BASE OK      " : "BASE FALHOU  ") : kind === "CORRIGIDO" ? (ok ? "CORRIGIDO OK " : "CORRIGIDO FALHOU") : (ok ? "REPRODUZIDO  " : "NÃO REPRODUZ ");
  try { const note = await fn(); rows.push({ kind, id, name, ok: true, note: note || "" }); console.log(`${label(true)} ${id} ${name}${note ? ` — ${note}` : ""}`); }
  catch (error) { rows.push({ kind, id, name, ok: false, note: String(error?.message || error).split("\n")[0] }); console.error(`${label(false)} ${id} ${name}: ${String(error?.message || error).split("\n")[0]}`); }
}
const seed = fn => env.withSecurityRulesDisabled(async context => fn(context.firestore()));

// ───── Cenário: empresas A (gestor mA) e B (gestor mB); representantes rA e rB; terceiro x; Sênior org ─────
await env.clearFirestore();
await seed(async db => {
  for (const [uid, role, companyId] of [["mA", "admin", "A"], ["mB", "admin", "B"], ["rA", "driver", "A"], ["rB", "driver", "B"], ["x", "driver", "C"], ["d1", "driver", "A"], ["u9", "driver", "A"]])
    await setDoc(doc(db, `users/${uid}`), { name: uid, status: "active", role, companyId });
  await setDoc(doc(db, "users/org"), { name: "Organização", status: "active", role: "senior" });
  for (const [id, owner] of [["A", "mA"], ["B", "mB"], ["C", "mC"]]) await setDoc(doc(db, `frotas/${id}`), { ownerId: owner, userId: owner, companyName: `Empresa ${id}`, status: "active" });
  for (const [companyId, uid] of [["A", "rA"], ["B", "rB"], ["A", "d1"], ["A", "u9"]]) await setDoc(doc(db, `company_access/${companyId}/members/${uid}`), { status: "active", role: "driver" });
  // Desafio 1x1 com convidado por proposta (invitedIds), como gravado pelo servidor.
  await setDoc(doc(db, "competitions/duel1"), { schemaVersion: 1, kind: "challenge", modality: "duel", status: "invited", participantIds: ["rA", "rB"], invitedIds: ["u9"], companyIds: ["A", "B"], simulatorId: "sim1", startsAtMs: 1, endsAtMs: 2 });
  // Desafio entre empresas criado pelo gestor mA com representante rA (mA NÃO é participante); empresa B (gestor mB, representante rB).
  await setDoc(doc(db, "competitions/comp1"), { schemaVersion: 1, kind: "challenge", modality: "companies", status: "invited", createdBy: "mA", participantIds: ["rA", "rB"], invitedIds: [], companyIds: ["A", "B"],
    companyAuth: { A: { status: "authorized", byUid: "mA", atMs: 1, version: 1 } }, simulatorId: "sim1", startsAtMs: 1, endsAtMs: 2 });
  await setDoc(doc(db, "competition_progress/comp1"), { participantIds: ["rA", "rB"], kind: "challenge", members: {} });
  // Etapa 1 (P0.2): gestor de empresa de fora (mC), ex-gestor (exA, hoje só motorista em A) e confronto com 4 empresas.
  await setDoc(doc(db, "users/mC"), { name: "mC", status: "active", role: "admin", companyId: "C" });
  await setDoc(doc(db, "users/exA"), { name: "exA", status: "active", role: "driver", companyId: "A" });
  await setDoc(doc(db, "company_access/A/members/exA"), { status: "active", role: "driver", roles: ["driver"] });
  // Gestão por vínculo (sem ser dono): ativo (gB), revogado (revB) e conta suspensa (susA).
  for (const [uid, extra] of [["gB", {}], ["revB", {}], ["susA", { accountStatus: "suspended" }]]) await setDoc(doc(db, `users/${uid}`), { name: uid, status: "active", role: "admin", ...extra });
  await setDoc(doc(db, "company_access/B/members/gB"), { status: "active", roles: ["admin"] });
  await setDoc(doc(db, "company_access/B/members/revB"), { status: "active", roles: ["admin"], revokedAt: 1 });
  await setDoc(doc(db, "company_access/A/members/susA"), { status: "active", roles: ["admin"] });
  await setDoc(doc(db, "competitions/comp2"), { schemaVersion: 1, kind: "challenge", modality: "companies", status: "invited", createdBy: "exA", participantIds: ["rA", "rB"], invitedIds: [], companyIds: ["A", "B"], simulatorId: "sim1", startsAtMs: 1, endsAtMs: 2 });
  await setDoc(doc(db, "competitions/comp4"), { schemaVersion: 1, kind: "challenge", modality: "companies", status: "invited", createdBy: "mB", participantIds: ["rA", "rB", "x"], invitedIds: [], companyIds: ["C", "B", "D", "A"], simulatorId: "sim1", startsAtMs: 1, endsAtMs: 2 });
  await setDoc(doc(db, "competition_progress/duel1"), { participantIds: ["rA", "rB"], kind: "challenge", members: {} });
});

// ───── A1. Consulta por invitedIds (já usada pelo app em produção, sem teste até agora) ─────
await check("BASE", "A1.1", "convidado por proposta lista os desafios pela consulta do app (invitedIds contém uid, limite 20)", async () => {
  const snap = await assertSucceeds(getDocs(query(collection(as("u9"), "competitions"), where("invitedIds", "array-contains", "u9"), limit(20))));
  assert.deepEqual(snap.docs.map(d => d.id), ["duel1"]);
});
await check("BASE", "A1.2", "a mesma consulta feita por outra pessoa é recusada", async () => {
  await assertFails(getDocs(query(collection(as("x"), "competitions"), where("invitedIds", "array-contains", "u9"), limit(20))));
});
await check("BASE", "A1.3", "consulta do participante (participantIds contém uid + status) continua passando", async () => {
  await assertSucceeds(getDocs(query(collection(as("rA"), "competitions"), where("participantIds", "array-contains", "rA"), where("status", "in", ["invited", "confirmed", "live"]), limit(50))));
});

// ───── A2. Leitura no confronto entre empresas ─────
await check("CORRIGIDO", "A2.1", "criador (gestor mA) que não é representante abre o próprio desafio entre empresas", async () => {
  await assertSucceeds(getDoc(doc(as("mA"), "competitions/comp1")));
});
await check("CORRIGIDO", "A2.2", "gestor da empresa rival (mB), que precisa autorizar, abre o desafio", async () => {
  await assertSucceeds(getDoc(doc(as("mB"), "competitions/comp1")));
});
await check("CORRIGIDO", "A2.3", "gestores das empresas participantes leem o progresso do desafio", async () => {
  await assertSucceeds(getDoc(doc(as("mA"), "competition_progress/comp1"))); await assertSucceeds(getDoc(doc(as("mB"), "competition_progress/comp1")));
});
await check("BASE", "A2.5", "isolamento: gestor de empresa de fora, motorista não representante da empresa, ex-gestor criador, vínculo de gestão revogado e conta suspensa NÃO leem (gestor por vínculo ativo lê); gestão não lê duelo pessoal; consulta em lista pela gestão continua recusada", async () => {
  await assertFails(getDoc(doc(as("mC"), "competitions/comp1"))); await assertFails(getDoc(doc(as("mC"), "competition_progress/comp1")));
  await assertFails(getDoc(doc(as("d1"), "competitions/comp1"))); await assertFails(getDoc(doc(as("d1"), "competition_progress/comp1")));
  await assertFails(getDoc(doc(as("exA"), "competitions/comp2")));
  await assertSucceeds(getDoc(doc(as("gB"), "competitions/comp1"))); // gestor por vínculo ativo (não é o dono) lê
  await assertFails(getDoc(doc(as("revB"), "competitions/comp1"))); await assertFails(getDoc(doc(as("susA"), "competitions/comp1"))); // vínculo revogado / conta suspensa
  await assertFails(getDoc(doc(as("mA"), "competitions/duel1"))); await assertFails(getDoc(doc(as("mA"), "competition_progress/duel1")));
  await assertFails(getDocs(query(collection(as("mA"), "competitions"), where("companyIds", "array-contains", "A"), limit(20))));
});
await check("BASE", "A2.6", "confronto com 4 empresas: gestor da 4ª empresa da lista lê (dentro do limite de leituras das regras); o de fora não", async () => {
  await assertSucceeds(getDoc(doc(as("mA"), "competitions/comp4"))); await assertFails(getDoc(doc(as("mC2"), "competitions/comp4")));
});
await check("BASE", "A2.4", "representantes leem; terceiro não lê; Sênior lê", async () => {
  await assertSucceeds(getDoc(doc(as("rA"), "competitions/comp1"))); await assertSucceeds(getDoc(doc(as("rB"), "competitions/comp1")));
  await assertFails(getDoc(doc(as("x"), "competitions/comp1"))); await assertSucceeds(getDoc(doc(as("org", SENIOR), "competitions/comp1")));
});

// ───── A3. Campos de validação da viagem alteráveis pelo trecho genérico da regra ─────
// Viagem do Modo PRO já confirmada pelo servidor (mesmo formato de registerCanonicalSimpleTrip).
const T0 = 1_764_000_000_000;
const proTrip = (extra = {}) => ({
  tripId: "t1", canonicalTripId: "t1", driverId: "d1", motoristaId: "d1", criadoPor: "d1", companyId: "A", empresaId: "A", jobId: "j1", operationId: "j1", trabalhoId: "j1",
  contractId: "k1", contratoId: "k1", status: "concluida", recordStatus: "concluida", origem: "Hamburgo", destino: "Berlim", valor: 1500, valorCents: 150000,
  simpleAutomation: true, simpleAutomationVersion: "v3", receiptEventKey: "ev_real", source: "PRO_SIMPLE_AUTOMATION", automationSource: "simple-native-v1",
  veiculoId: "vA1", reboqueId: "rq1", completedAt: new Date(T0), serverValidatedAt: new Date(T0), serverUpdatedAt: new Date(T0), uploadedAt: new Date(T0), dataLancamento: new Date(T0),
  completedAtLocal: new Date(T0 - 60_000).toISOString(), syncStatus: "synced", offlineSyncStatus: "synced", syncVersion: 1, idempotencyKey: "k-t1", operationSlot: 1, ...extra,
});
const resetTrip = (extra = {}) => seed(db => setDoc(doc(db, "historico_viagens/t1"), Object.fromEntries(Object.entries(proTrip(extra)).filter(([, v]) => v !== undefined))));
const forged = {
  completedAt: new Date(T0 - 30 * 86_400_000), completedAtLocal: new Date(T0 - 30 * 86_400_000).toISOString(), dataFechamento: "2025-01-01", date: "2025-01-01", dataLancamento: new Date(T0 - 30 * 86_400_000),
  simpleAutomation: false, simpleAutomationVersion: "forjado", receiptEventKey: "inventado", telemetryEvidenceVersion: 1, telemetryEvidenceTrust: "client_reported_sdk", automationSource: "SCS_TELEMETRY_SDK_1_16",
  scsTelemetry: { eventId: "x" }, gtoEntryMode: "manual", storageReceiptKey: "outra", source: "PRO_WINDOWS_SCS", veiculoId: "vOutro", vehicleId: "vOutro", reboqueId: "", trailerId: "rqX",
  recordStatus: "concluida_forjada", uploadedAt: new Date(T0 + 1), softDeleted: true, cancelado: true,
};
const CRITICAL = ["completedAt", "completedAtLocal", "simpleAutomation", "receiptEventKey", "telemetryEvidenceVersion", "automationSource", "scsTelemetry", "veiculoId", "reboqueId"];
const permitted = [], blocked = [];
for (const [field, value] of Object.entries(forged)) {
  await resetTrip();
  try { await assertSucceeds(updateDoc(doc(as("d1"), "historico_viagens/t1"), { [field]: value })); permitted.push(field); } catch { blocked.push(field); }
}
await check("CORRIGIDO", "A3.1", "o próprio motorista NÃO altera nenhum campo da prova do Modo PRO, do horário nem do veículo/reboque", async () => {
  assert.deepEqual(permitted, [], `ainda alteráveis pelo motorista: ${permitted.join(", ")}`);
  return `${blocked.length} de ${Object.keys(forged).length} campos protegidos`;
});
await check("CORRIGIDO", "A3.2", "o motorista NÃO transforma uma viagem MANUAL em 'Modo PRO' nem a move para outro período", async () => {
  await resetTrip({ simpleAutomation: false, receiptEventKey: undefined, source: "manual", automationSource: "" });
  await assertFails(updateDoc(doc(as("d1"), "historico_viagens/t1"), { simpleAutomation: true, receiptEventKey: "inventado", completedAt: new Date(T0 + 86_400_000) }));
  await assertFails(updateDoc(doc(as("d1"), "historico_viagens/t1"), { telemetryEvidenceVersion: 1 }));
});
await check("CORRIGIDO", "A3.3", "o gestor da empresa também NÃO altera esses campos", async () => {
  await resetTrip();
  await assertFails(updateDoc(doc(as("mA"), "historico_viagens/t1"), { receiptEventKey: "inventado" }));
  await assertFails(updateDoc(doc(as("mA"), "historico_viagens/t1"), { completedAt: new Date(T0 + 86_400_000) }));
  await assertFails(updateDoc(doc(as("mA"), "historico_viagens/t1"), { veiculoId: "vOutro" }));
});
await check("BASE", "A3.5", "o trecho genérico continua aceitando campos que não são prova/horário/vínculo/valor (motorista e gestor); a organização (Sênior) ainda corrige o horário", async () => {
  await resetTrip(); await assertSucceeds(updateDoc(doc(as("d1"), "historico_viagens/t1"), { observacao: "pneu furado" }));
  await resetTrip(); await assertSucceeds(updateDoc(doc(as("mA"), "historico_viagens/t1"), { observacao: "conferido" }));
  await resetTrip(); await assertSucceeds(updateDoc(doc(as("org", SENIOR), "historico_viagens/t1"), { completedAtLocal: new Date(T0 - 120_000).toISOString() }));
});
await check("BASE", "A3.4", "campos já protegidos continuam protegidos (vínculo, valor e evidência do comprovante)", async () => {
  for (const patch of [{ driverId: "x" }, { jobId: "j2" }, { contractId: "k2" }, { serverValidatedAt: new Date(T0 + 5) }, { status: "cancelada" }, { valorCents: 999999 }, { valor: 9999 }, { imageHash: "h" }, { comprovanteUrl: "https://x" }]) {
    await resetTrip(); await assertFails(updateDoc(doc(as("d1"), "historico_viagens/t1"), patch));
  }
});

// ───── A4. Fluxos legítimos de gravação e correção (precisam continuar funcionando) ─────
const editPatch = (uid, extra) => ({ syncVersion: 2, lastEditId: "edit-1", editedBy: uid, updatedAt: serverTimestamp(), serverUpdatedAt: serverTimestamp(), clientUpdatedAt: new Date().toISOString(), ...extra });
await check("BASE", "A4.1", "motorista corrige origem e destino pela edição canônica do app (FirebaseTripSyncAdapter.update)", async () => {
  await resetTrip(); await assertSucceeds(updateDoc(doc(as("d1"), "historico_viagens/t1"), editPatch("d1", { origem: "Bremen", destino: "Kiel" })));
});
await check("BASE", "A4.2", "Sênior corrige o valor pela edição canônica (com as marcas do Painel Sênior)", async () => {
  await resetTrip();
  await assertSucceeds(updateDoc(doc(as("org", SENIOR), "historico_viagens/t1"), editPatch("org", { valor: 1800, valorCents: 180000, valorEditadoNoPainelSenior: true, valorEditadoPor: "org", valorEditadoEm: serverTimestamp() })));
});
await check("BASE", "A4.3", "motorista NÃO altera o valor (só o Sênior)", async () => {
  await resetTrip(); await assertFails(updateDoc(doc(as("d1"), "historico_viagens/t1"), editPatch("d1", { valor: 1800, valorCents: 180000 })));
});
await check("BASE", "A4.4", "edição só de rota (origem/destino) pelo motorista e pelo gestor", async () => {
  await resetTrip(); await assertSucceeds(updateDoc(doc(as("d1"), "historico_viagens/t1"), { origem: "Bremen" }));
  await resetTrip(); await assertSucceeds(updateDoc(doc(as("mA"), "historico_viagens/t1"), { destino: "Kiel" }));
});
const deletion = uid => ({ deleted: true, status: "DELETED", deletedAt: serverTimestamp(), deletedBy: uid, updatedAt: serverTimestamp(), serverUpdatedAt: serverTimestamp(), clientUpdatedAt: new Date().toISOString(), syncVersion: 2 });
await check("BASE", "A4.5", "exclusão pelo motorista (FirebaseTripSyncAdapter.delete)", async () => {
  await resetTrip(); await assertSucceeds(updateDoc(doc(as("d1"), "historico_viagens/t1"), deletion("d1")));
});
await check("BASE", "A4.6", "exclusão pela moderação (gestor da empresa, tripModerationService)", async () => {
  await resetTrip(); await assertSucceeds(updateDoc(doc(as("mA"), "historico_viagens/t1"), deletion("mA")));
});
await check("BASE", "A4.7", "criação direta pelo app continua proibida (só pelas funções do servidor)", async () => {
  await assertFails(setDoc(doc(as("d1"), "historico_viagens/t_novo"), proTrip({ tripId: "t_novo" })));
});
await check("BASE", "A4.8", "terceiro (outra empresa) não altera a viagem", async () => {
  await resetTrip(); await assertFails(updateDoc(doc(as("x"), "historico_viagens/t1"), { origem: "Bremen" }));
});

const base = rows.filter(r => r.kind === "BASE"), repro = rows.filter(r => r.kind === "REPRODUZ"), fixed = rows.filter(r => r.kind === "CORRIGIDO");
console.log(`\nResumo Grupo A: BASE ${base.filter(r => r.ok).length}/${base.length} ok · CORRIGIDO ${fixed.filter(r => r.ok).length}/${fixed.length} ok · REPRODUZ ${repro.filter(r => r.ok).length}/${repro.length} problemas ainda reproduzidos`);
if (process.env.P0_REPORT_DIR) fs.writeFileSync(`${process.env.P0_REPORT_DIR}/grupo-a.json`, JSON.stringify({ geradoEm: new Date().toISOString(), ambiente: "emulador local (demo)", camposAlteraveisPeloMotorista: permitted, camposJaProtegidos: blocked, resultados: rows }, null, 2));
await env.cleanup();
if (rows.some(r => !r.ok)) process.exit(1);
