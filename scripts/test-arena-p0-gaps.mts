/**
 * Arena NVU — P0, etapa 0 (Grupo B): integridade e apuração com o código REAL das competições (competitionsCore/Progress/Policy)
 * sobre o banco SIMULADO em memória (scripts/lib/fakeFirestore.mts). SÓ dados locais.
 * Usa as MESMAS regras de produção para validar e datar viagens (productionPorts de functions/src/competitions.ts);
 * só o simulador é fixo (o catálogo real fica no Firestore).
 *   BASE      comportamento que precisa continuar igual depois das correções (falhar = regressão).
 *   REPRODUZ  problema conhecido da P0 confirmado hoje; será invertido quando a correção entrar.
 *   CORRIGIDO antiga verificação REPRODUZ (mesmo id), invertida na Etapa 1: agora exige o comportamento corrigido.
 * Uso: npx tsx scripts/test-arena-p0-gaps.mts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { FakeDb } from "./lib/fakeFirestore.mts";
import { advanceCompetition, authorizeRepresentation, confirmPresence, createChallenge, proposeChange, respondToChallenge, respondToProposal } from "../functions/src/competitionsCore.ts";
import { applyTripWrite, closeCompetition, contestResult, resolveContest, syncProgress } from "../functions/src/competitionProgress.ts";
import { normalizeTerms, termsFingerprint, type Terms } from "../functions/src/competitionPolicy.ts";
import { productionPorts } from "../functions/src/competitions.ts";
import type { Env, Ports } from "../functions/src/competitionShared.ts";
import { normalizeCompetition, viewerOf } from "../src/lib/competitions.ts";

const MIN = 60_000, HOUR = 3_600_000, DAY = 24 * HOUR, NOW = Date.UTC(2026, 10, 30, 15, 0, 0);
const ports: Ports = { ...productionPorts, simulatorOfCompany: async c => String(c.simulatorId || ""), simulatorOfTrip: async (t, c) => String(t.simulatorId || c?.simulatorId || "") };
const envAt = (now: number): Env => ({ now, stamp: now, ports });
const ctx = (uid: string, senior = false) => ({ auth: { uid, token: senior ? { senior: true } : {} } }) as never;

type Row = { kind: "BASE" | "REPRODUZ" | "CORRIGIDO"; id: string; name: string; ok: boolean; note: string };
const rows: Row[] = [];
async function check(kind: Row["kind"], id: string, name: string, run: () => Promise<string | void>) {
  const label = (ok: boolean) => kind === "BASE" ? (ok ? "BASE OK      " : "BASE FALHOU  ") : kind === "CORRIGIDO" ? (ok ? "CORRIGIDO OK " : "CORRIGIDO FALHOU") : (ok ? "REPRODUZIDO  " : "NÃO REPRODUZ ");
  try { const note = (await run()) || ""; rows.push({ kind, id, name, ok: true, note }); console.log(`${label(true)} ${id} ${name}${note ? ` — ${note}` : ""}`); }
  catch (error) { const note = String((error as Error)?.message || error).split("\n")[0]; rows.push({ kind, id, name, ok: false, note }); console.error(`${label(false)} ${id} ${name}: ${note}`); }
}

function world() {
  const db = new FakeDb();
  const company = (id: string, owner: string, sim = "sim1") => { db.seed(`frotas/${id}`, { ownerId: owner, userId: owner, companyName: `Empresa ${id}`, simulatorId: sim, status: "active" }); db.seed(`public_companies/${id}`, { companyName: `Empresa ${id}`, simulatorId: sim }); };
  company("A", "mA"); company("B", "mB");
  const user = (uid: string, name: string, companyId: string) => { db.seed(`users/${uid}`, { name, status: "active", role: "driver", companyId }); db.seed(`companyMembers/${uid}_${companyId}`, { userId: uid, companyId, roles: ["driver"], role: "driver", status: "active" }); db.seed(`public_users/${uid}`, { name, companyId, status: "active" }); };
  user("u1", "Ana Souza", "A"); user("u2", "Bia Reis", "B");
  for (const [uid, companyId] of [["mA", "A"], ["mB", "B"]]) db.seed(`users/${uid}`, { name: `Gestor ${companyId}`, status: "active", role: "admin", companyId });
  db.seed("users/org", { name: "Organização", status: "active", role: "senior" });
  for (const [id, companyId] of [["vA1", "A"], ["vB1", "B"]]) db.seed(`veiculos/${id}`, { companyId, name: `Caminhão ${id}`, plate: `PL-${id}`, status: "available" });
  for (const [id, owner] of [["p1", "u1"], ["pmA", "mA"], ["pi2", "u2"], ["pi3", "u3"]]) db.seed(`competition_passes/${id}`, { ownerId: owner, state: "available", competitionId: null, source: "purchase" });
  return db;
}
const terms = (extra: Record<string, unknown> = {}) => ({ tripGoal: 0, mode: "trips", startsAtMs: NOW + 2 * HOUR, endsAtMs: NOW + 26 * HOUR, transport: { cargoType: "", notes: "", trailerRule: "any" }, vehicles: { mode: "any", models: [] }, ...extra });
const read = (db: FakeDb, path: string) => db.read(path) as Record<string, any>;
const ledger = (db: FakeDb, competitionId: string) => [...db.store.keys()].filter(k => k.startsWith(`competition_trip_ledger/${competitionId}__`));
const row = (db: FakeDb, competitionId: string, uid: string) => (read(db, `competition_progress/${competitionId}`)?.members || {})[uid] || { valid: 0, valueCents: 0 };
/** Viagem do Modo PRO EXATAMENTE como registerCanonicalSimpleTrip grava (horário do servidor em completedAt = serverValidatedAt). */
const proTrip = (id: string, atMs: number, over: Record<string, unknown> = {}) => ({
  tripId: id, driverId: "u1", motoristaId: "u1", companyId: "A", empresaId: "A", jobId: `j_${id}`, contractId: "k1", contratoId: "k1", status: "concluida", recordStatus: "concluida",
  simpleAutomation: true, source: "PRO_SIMPLE_AUTOMATION", receiptEventKey: `ev_${id}`, simulatorId: "sim1", veiculoId: "vA1", valor: 1500, valorCents: 150000,
  completedAt: atMs, serverValidatedAt: atMs, serverUpdatedAt: atMs, dataLancamento: atMs, completedAtLocal: new Date(atMs - MIN).toISOString(), syncStatus: "synced", offlineSyncStatus: "synced", origem: "Hamburgo", destino: "Berlim", ...over,
});
/** Grava a viagem. Quando ela tem o recibo HONESTO (`ev_{id}`, como proTrip), grava também `pro_receipt_events/ev_{id}`, como o servidor faz
 *  na MESMA transação em registerCanonicalSimpleTrip/registerGtoProReceipt. Um receiptEventKey inventado pelo cliente não tem recibo. */
const putTrip = (db: FakeDb, id: string, data: Record<string, unknown>) => {
  const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)); db.seed(`historico_viagens/${id}`, clean);
  if (clean.receiptEventKey === `ev_${id}` && !db.read(`pro_receipt_events/ev_${id}`)) db.seed(`pro_receipt_events/ev_${id}`, { tripId: id, driverId: String(clean.driverId || clean.motoristaId), jobId: String(clean.jobId || ""), companyId: String(clean.companyId || "") });
  return clean;
};
/** Desafio 1x1 aceito, com presença e AO VIVO. */
async function liveDuel(db: FakeDb, over: Record<string, unknown> = {}) {
  const { competitionId: id } = await createChallenge(db as never, ctx("u1"), { requestId: `r_${Math.random()}`, modality: "duel", opponentIds: ["u2"], terms: terms(over) }, envAt(NOW)) as { competitionId: string };
  await respondToChallenge(db as never, ctx("u2"), { competitionId: id, decision: "accept" }, envAt(NOW + 10 * MIN));
  await confirmPresence(db as never, ctx("u1"), { competitionId: id, vehicleId: "vA1" }, envAt(NOW + 20 * MIN));
  await confirmPresence(db as never, ctx("u2"), { competitionId: id, vehicleId: "vB1" }, envAt(NOW + 30 * MIN));
  await advanceCompetition(db as never, id, envAt(NOW + 2 * HOUR));
  assert.equal(read(db, `competitions/${id}`).status, "live", "pré-condição: desafio ao vivo");
  return id;
}
/** Desafio 1x1 aceito e com presença confirmada, ainda ANTES do início (NOW+2h). */
async function liveDuelPending(db: FakeDb) {
  const { competitionId: id } = await createChallenge(db as never, ctx("u1"), { requestId: `rp_${Math.random()}`, modality: "duel", opponentIds: ["u2"], terms: terms() }, envAt(NOW)) as { competitionId: string };
  await respondToChallenge(db as never, ctx("u2"), { competitionId: id, decision: "accept" }, envAt(NOW + 10 * MIN));
  await confirmPresence(db as never, ctx("u1"), { competitionId: id, vehicleId: "vA1" }, envAt(NOW + 20 * MIN));
  await confirmPresence(db as never, ctx("u2"), { competitionId: id, vehicleId: "vB1" }, envAt(NOW + 30 * MIN));
  return id;
}
const IN = NOW + 3 * HOUR;   // dentro do período (início NOW+2h, fim NOW+26h)

// ───────────────────────── B1. Prova do Modo PRO forjada ─────────────────────────
await check("BASE", "B1.1", "viagem do Modo PRO honesta dentro do período CONTA; viagem manual validada NÃO conta", async () => {
  const db = world(), id = await liveDuel(db);
  await applyTripWrite(db as never, envAt(IN), "pro1", putTrip(db, "pro1", proTrip("pro1", IN)));
  await applyTripWrite(db as never, envAt(IN), "man1", putTrip(db, "man1", proTrip("man1", IN, { simpleAutomation: false, receiptEventKey: undefined, source: "manual" })));
  assert.equal(row(db, id, "u1").valid, 1); assert.deepEqual(ledger(db, id), [`competition_trip_ledger/${id}__pro1`]);
});
await check("CORRIGIDO", "B1.2", "viagem manual editada com simpleAutomation=true e receiptEventKey inventado NÃO conta (o servidor exige o recibo pro_receipt_events da própria viagem)", async () => {
  const db = world(), id = await liveDuel(db);
  const manual = putTrip(db, "man1", proTrip("man1", IN, { simpleAutomation: false, receiptEventKey: undefined, source: "manual" }));
  await applyTripWrite(db as never, envAt(IN), "man1", manual); assert.equal(row(db, id, "u1").valid, 0, "antes da edição não conta");
  const edited = putTrip(db, "man1", { ...manual, simpleAutomation: true, receiptEventKey: "inventado" });
  await applyTripWrite(db as never, envAt(IN + MIN), "man1", edited);
  assert.equal(db.read("pro_receipt_events/inventado"), undefined, "não existe recibo do servidor para ela");
  assert.equal(row(db, id, "u1").valid, 0, "a edição NÃO faz a viagem contar"); assert.deepEqual(ledger(db, id), []);
  // Recibo real, mas de OUTRA viagem (ou de outro motorista): também não serve.
  putTrip(db, "pro9", proTrip("pro9", IN - 10 * HOUR));
  await applyTripWrite(db as never, envAt(IN + 2 * MIN), "man1", putTrip(db, "man1", { ...manual, simpleAutomation: true, receiptEventKey: "ev_pro9" }));
  assert.equal(row(db, id, "u1").valid, 0, "recibo emprestado de outra viagem não conta");
});
await check("CORRIGIDO", "B1.3", "telemetria do Windows forjada (telemetryEvidenceVersion=1 + receiptEventKey inventado) NÃO conta", async () => {
  const db = world(), id = await liveDuel(db);
  const manual = putTrip(db, "man2", proTrip("man2", IN, { simpleAutomation: false, receiptEventKey: undefined, source: "manual" }));
  await applyTripWrite(db as never, envAt(IN + MIN), "man2", putTrip(db, "man2", { ...manual, telemetryEvidenceVersion: 1, receiptEventKey: "inventado2" }));
  assert.equal(row(db, id, "u1").valid, 0); assert.deepEqual(ledger(db, id), []);
});

// ───────────────────────── B2. completedAt alterado ─────────────────────────
await check("CORRIGIDO", "B2.1", "viagem PRO honesta de 10 dias antes NÃO conta, nem com completedAt (e completedAtLocal) reescritos para dentro do período: vale o serverValidatedAt", async () => {
  const db = world(), id = await liveDuel(db), old = NOW - 10 * DAY;
  const honest = putTrip(db, "old1", proTrip("old1", old));
  await applyTripWrite(db as never, envAt(IN), "old1", honest); assert.equal(row(db, id, "u1").valid, 0, "fora do período");
  await applyTripWrite(db as never, envAt(IN + MIN), "old1", putTrip(db, "old1", { ...honest, completedAt: IN, completedAtLocal: new Date(IN - MIN).toISOString() }));
  assert.equal(row(db, id, "u1").valid, 0, "reescrever o horário não faz contar"); assert.deepEqual(ledger(db, id), []);
  assert.equal(read(db, "historico_viagens/old1").serverValidatedAt, old, "o horário do servidor (protegido pelas regras) não mudou");
});
await check("BASE", "B2.2", "horário de captura do aparelho vale até 2 h antes do horário do servidor (envio sem internet)", async () => {
  const db = world(), id = await liveDuel(db), server = NOW + 2 * HOUR + 90 * MIN;   // capturada às início+30min, enviada 1h depois
  await applyTripWrite(db as never, envAt(server), "off1", putTrip(db, "off1", proTrip("off1", server, { completedAtLocal: new Date(server - HOUR).toISOString() })));
  assert.equal(row(db, id, "u1").valid, 1);
  const recorded = (row(db, id, "u1").trips || [])[0]; assert.equal(recorded.atMs, server - HOUR, "vale o horário da captura");
});

// ───────────────────────── B3. Proposta pendente depois do início ─────────────────────────
const notes = (db: FakeDb, prefix: string) => [...db.store.keys()].filter(k => k.startsWith(`notifications/${prefix}`));
await check("CORRIGIDO", "B3.1", "proposta sem resposta EXPIRA (24 h, e sempre até 10 min antes do início): o desafio segue a regra normal, expira e o passe volta UMA vez", async () => {
  const db = world();
  const { competitionId: id } = await createChallenge(db as never, ctx("u1"), { requestId: "rb3", modality: "duel", opponentIds: ["u2"], terms: terms() }, envAt(NOW)) as { competitionId: string };
  await proposeChange(db as never, ctx("u1"), { competitionId: id, terms: { startsAtMs: NOW + 5 * HOUR, endsAtMs: NOW + 29 * HOUR } }, envAt(NOW + MIN));
  assert.equal(read(db, `competitions/${id}`).proposal.expiresAtMs, NOW + 2 * HOUR - 10 * MIN, "prazo gravado: 10 min antes do início vigente");
  await advanceCompetition(db as never, id, envAt(NOW + HOUR)); assert.ok(read(db, `competitions/${id}`).proposal, "dentro do prazo a proposta continua aberta");
  for (const at of [NOW + 3 * HOUR, NOW + 6 * HOUR, NOW + 4 * DAY]) await advanceCompetition(db as never, id, envAt(at));
  const c = read(db, `competitions/${id}`);
  assert.equal(c.proposal, null); assert.equal(c.lastProposal.status, "expired"); assert.equal(c.status, "expired", "o convite original não foi aceito: expira no horário de início");
  assert.equal(c.version, 1, "nada da proposta foi aplicado"); assert.equal(c.terms.startsAtMs, NOW + 2 * HOUR);
  const pass = read(db, "competition_passes/p1"); assert.equal(pass.state, "available", "passe liberado"); assert.equal(pass.competitionId, null);
  assert.ok(notes(db, "COMPETITION_PROPOSAL_EXPIRED").length >= 1, "participantes avisados");
  return "depois do prazo: proposta expirada, desafio expirado, passe disponível";
});
await check("BASE", "B3.3", "proposta vencida não impede o início: desafio já aceito e com presença COMEÇA no horário e consome o passe uma vez; responder depois do prazo é recusado com mensagem clara", async () => {
  const db = world(), id = await liveDuelPending(db);
  await proposeChange(db as never, ctx("u2"), { competitionId: id, terms: { transport: { cargoType: "Grãos", notes: "", trailerRule: "any" } } }, envAt(NOW + 40 * MIN));
  await assert.rejects(respondToProposal(db as never, ctx("u1"), { competitionId: id, decision: "accept" }, envAt(NOW + 2 * HOUR - 5 * MIN)), /expirou/);
  assert.equal(read(db, `competitions/${id}`).proposal, null, "a resposta tardia retira a proposta vencida");
  assert.equal(await advanceCompetition(db as never, id, envAt(NOW + 2 * HOUR)), "live");
  assert.equal(await advanceCompetition(db as never, id, envAt(NOW + 2 * HOUR + 5 * MIN)), null, "repetir não processa de novo");
  assert.equal(read(db, "competition_passes/p1").state, "used"); assert.equal(read(db, `competitions/${id}`).terms.transport.cargoType, "", "condições da versão vigente");
});
await check("BASE", "B3.4", "proposta respondida dentro do prazo continua valendo; perto do início (menos de 10 min) não dá para propor; depois do início também não", async () => {
  const db = world(), id = await liveDuelPending(db);
  await proposeChange(db as never, ctx("u2"), { competitionId: id, terms: { startsAtMs: NOW + 3 * HOUR, endsAtMs: NOW + 27 * HOUR } }, envAt(NOW + 40 * MIN));
  await respondToProposal(db as never, ctx("u1"), { competitionId: id, decision: "accept" }, envAt(NOW + 50 * MIN));
  assert.equal(read(db, `competitions/${id}`).version, 2); assert.equal(read(db, `competitions/${id}`).terms.startsAtMs, NOW + 3 * HOUR);
  await assert.rejects(proposeChange(db as never, ctx("u2"), { competitionId: id, terms: { startsAtMs: NOW + 4 * HOUR, endsAtMs: NOW + 28 * HOUR } }, envAt(NOW + 3 * HOUR - 5 * MIN)), /10 minutos/);
  for (const uid of ["u1", "u2"]) await confirmPresence(db as never, ctx(uid), { competitionId: id, vehicleId: uid === "u1" ? "vA1" : "vB1" }, envAt(NOW + 2 * HOUR));
  assert.equal(await advanceCompetition(db as never, id, envAt(NOW + 3 * HOUR)), "live");
  await assert.rejects(proposeChange(db as never, ctx("u2"), { competitionId: id, terms: { startsAtMs: NOW + 5 * HOUR, endsAtMs: NOW + 28 * HOUR } }, envAt(NOW + 3 * HOUR + MIN)), /antes do início/);
});
await check("BASE", "B3.5", "início distante: a proposta vale 24 h; vencida, o desafio volta à versão vigente e o convite segue o prazo normal (passe continua reservado); proposta ANTIGA sem prazo gravado também vence", async () => {
  const db = world(), far = terms({ startsAtMs: NOW + 5 * DAY, endsAtMs: NOW + 6 * DAY });
  const { competitionId: id } = await createChallenge(db as never, ctx("u1"), { requestId: "rb35", modality: "duel", opponentIds: ["u2"], terms: far }, envAt(NOW)) as { competitionId: string };
  await proposeChange(db as never, ctx("u1"), { competitionId: id, terms: { startsAtMs: NOW + 5 * DAY + HOUR, endsAtMs: NOW + 6 * DAY } }, envAt(NOW + MIN));
  await advanceCompetition(db as never, id, envAt(NOW + 23 * HOUR)); assert.ok(read(db, `competitions/${id}`).proposal, "23 h: ainda aberta");
  await advanceCompetition(db as never, id, envAt(NOW + 24 * HOUR + 2 * MIN));
  let c = read(db, `competitions/${id}`); assert.equal(c.proposal, null); assert.equal(c.status, "invited"); assert.equal(read(db, "competition_passes/p1").state, "reserved");
  await respondToChallenge(db as never, ctx("u2"), { competitionId: id, decision: "accept" }, envAt(NOW + 25 * HOUR));
  assert.equal(read(db, `competitions/${id}`).status, "confirmed", "o desafio continua utilizável depois da proposta vencida");
  // Documento antigo: proposta gravada antes desta etapa, sem expiresAtMs.
  db.seed("competition_passes/p2", { ownerId: "u1", state: "available", competitionId: null, source: "purchase" });
  const { competitionId: old } = await createChallenge(db as never, ctx("u1"), { requestId: "rb35b", modality: "duel", opponentIds: ["u2"], terms: far }, envAt(NOW)) as { competitionId: string };
  const legacy = read(db, `competitions/${old}`);
  db.seed(`competitions/${old}`, { ...legacy, proposal: { id: "pr_antiga", version: 2, proposedBy: "u2", atMs: NOW, terms: { ...legacy.terms, startsAtMs: NOW + 5 * DAY + HOUR }, fingerprint: "x", aspects: ["horário"], replace: [], acceptances: { u2: true } } });
  await advanceCompetition(db as never, old, envAt(NOW + 25 * HOUR));
  c = read(db, `competitions/${old}`); assert.equal(c.proposal, null); assert.equal(c.lastProposal.id, "pr_antiga"); assert.equal(c.lastProposal.status, "expired");
});
await check("BASE", "B3.2", "sem proposta, o convite sem resposta expira em 72 h e o passe volta (regra atual)", async () => {
  const db = world();
  const { competitionId: id } = await createChallenge(db as never, ctx("u1"), { requestId: "rb3b", modality: "duel", opponentIds: ["u2"], terms: terms({ startsAtMs: NOW + 5 * DAY, endsAtMs: NOW + 6 * DAY }) }, envAt(NOW)) as { competitionId: string };
  await advanceCompetition(db as never, id, envAt(NOW + 73 * HOUR));
  assert.equal(read(db, `competitions/${id}`).status, "expired"); assert.equal(read(db, "competition_passes/p1").state, "available");
});

// ───────────────────────── B4. Alteração material em desafio entre empresas ─────────────────────────
async function companiesChallenge(db: FakeDb, requestId: string) {
  const { competitionId: id } = await createChallenge(db as never, ctx("mA"), { requestId, modality: "companies", companyId: "A", representativeId: "u1", companies: [{ companyId: "B", representativeId: "u2" }], terms: terms() }, envAt(NOW)) as { competitionId: string };
  await authorizeRepresentation(db as never, ctx("mB"), { competitionId: id, companyId: "B", decision: "authorize" }, envAt(NOW + MIN));
  await respondToChallenge(db as never, ctx("u1"), { competitionId: id, decision: "accept" }, envAt(NOW + 2 * MIN));
  await respondToChallenge(db as never, ctx("u2"), { competitionId: id, decision: "accept" }, envAt(NOW + 3 * MIN));
  assert.equal(read(db, `competitions/${id}`).status, "confirmed", "pré-condição: confirmado com as duas empresas autorizadas");
  return id;
}
await check("CORRIGIDO", "B4.1", "mudança de horário/critério aceita pelos representantes exige NOVA autorização da gestão das empresas, que é avisada; só depois o desafio volta a ficar confirmado", async () => {
  const db = world(), id = await companiesChallenge(db, "rb4");
  await proposeChange(db as never, ctx("u2"), { competitionId: id, terms: { startsAtMs: NOW + 8 * HOUR, endsAtMs: NOW + 12 * HOUR, mode: "revenue" } }, envAt(NOW + 4 * MIN));
  await respondToProposal(db as never, ctx("u1"), { competitionId: id, decision: "accept" }, envAt(NOW + 5 * MIN));
  let c = read(db, `competitions/${id}`);
  assert.equal(c.version, 2); assert.equal(c.terms.mode, "revenue"); assert.equal(c.terms.startsAtMs, NOW + 8 * HOUR);
  assert.deepEqual(Object.keys(c.companyAuth || {}), [], "autorizações da versão 1 não valem para a versão 2"); assert.equal(c.status, "invited", "aguardando a gestão");
  assert.ok(db.read(`notifications/COMPETITION_AUTH_${id}_v2_A_mA`) && db.read(`notifications/COMPETITION_AUTH_${id}_v2_B_mB`), "gestores das duas empresas avisados");
  await authorizeRepresentation(db as never, ctx("mA"), { competitionId: id, companyId: "A", decision: "authorize" }, envAt(NOW + 6 * MIN));
  assert.equal(read(db, `competitions/${id}`).status, "invited", "falta a empresa B");
  await authorizeRepresentation(db as never, ctx("mB"), { competitionId: id, companyId: "B", decision: "authorize" }, envAt(NOW + 7 * MIN));
  c = read(db, `competitions/${id}`); assert.equal(c.status, "confirmed"); assert.equal(c.companyAuth.A.version, 2); assert.equal(c.companyAuth.B.version, 2);
});
await check("BASE", "B4.2", "mudança SÓ na observação do transporte mantém as autorizações das empresas (copiadas para a nova versão) e não gera novo pedido aos gestores", async () => {
  const db = world(), id = await companiesChallenge(db, "rb4b");
  await proposeChange(db as never, ctx("u2"), { competitionId: id, terms: { transport: { cargoType: "", notes: "Sem pedágio", trailerRule: "any" } } }, envAt(NOW + 4 * MIN));
  await respondToProposal(db as never, ctx("u1"), { competitionId: id, decision: "accept" }, envAt(NOW + 5 * MIN));
  const c = read(db, `competitions/${id}`);
  assert.equal(c.version, 2); assert.equal(c.terms.transport.notes, "Sem pedágio"); assert.equal(c.status, "confirmed");
  assert.equal(c.companyAuth.A.status, "authorized"); assert.equal(c.companyAuth.A.version, 2); assert.equal(c.companyAuth.B.version, 2);
  assert.equal(notes(db, `COMPETITION_AUTH_${id}_v2`).length, 0, "nenhum pedido novo de autorização");
});
await check("BASE", "B4.3", "duelo (sem empresas) com mudança de horário continua só com o aceite dos participantes", async () => {
  const db = world(), id = await liveDuelPending(db);
  await proposeChange(db as never, ctx("u2"), { competitionId: id, terms: { startsAtMs: NOW + 3 * HOUR, endsAtMs: NOW + 27 * HOUR } }, envAt(NOW + 40 * MIN));
  await respondToProposal(db as never, ctx("u1"), { competitionId: id, decision: "accept" }, envAt(NOW + 50 * MIN));
  assert.equal(read(db, `competitions/${id}`).status, "confirmed");
});

// ───────────────────────── B5/B6. Varredura: só motoristaId e mais de 1000 viagens ─────────────────────────
/** Viagem registrada entre o horário de início e a passagem para "ao vivo" (a rotina roda a cada 5 min): o gatilho não a vê; só a varredura. */
async function tripBeforeLive(db: FakeDb, tripId: string, data: Record<string, unknown>) {
  const { competitionId: id } = await createChallenge(db as never, ctx("u1"), { requestId: `r_${tripId}`, modality: "duel", opponentIds: ["u2"], terms: terms() }, envAt(NOW)) as { competitionId: string };
  await respondToChallenge(db as never, ctx("u2"), { competitionId: id, decision: "accept" }, envAt(NOW + 10 * MIN));
  await confirmPresence(db as never, ctx("u1"), { competitionId: id, vehicleId: "vA1" }, envAt(NOW + 20 * MIN));
  await confirmPresence(db as never, ctx("u2"), { competitionId: id, vehicleId: "vB1" }, envAt(NOW + 30 * MIN));
  const at = NOW + 2 * HOUR + MIN;
  await applyTripWrite(db as never, envAt(at), tripId, putTrip(db, tripId, data));   // ainda "confirmado": o gatilho não conta
  await advanceCompetition(db as never, id, envAt(NOW + 2 * HOUR + 4 * MIN));
  assert.equal(read(db, `competitions/${id}`).status, "live"); assert.equal(row(db, id, "u1").valid, 0, "pré-condição: o gatilho não contou");
  await syncProgress(db as never, envAt(NOW + 3 * HOUR), id);
  return id;
}
await check("BASE", "B5.1", "viagem com driverId registrada antes de ficar ao vivo é recuperada pela varredura", async () => {
  const db = world(); const id = await tripBeforeLive(db, "early1", proTrip("early1", NOW + 2 * HOUR + MIN));
  assert.equal(row(db, id, "u1").valid, 1);
});
await check("CORRIGIDO", "B5.2", "a mesma viagem identificada SÓ por motoristaId (registro antigo) é recuperada pela varredura (busca por driverId E motoristaId, sem repetir)", async () => {
  const db = world(); const id = await tripBeforeLive(db, "early2", proTrip("early2", NOW + 2 * HOUR + MIN, { driverId: undefined }));
  assert.equal(row(db, id, "u1").valid, 1); assert.deepEqual(ledger(db, id), [`competition_trip_ledger/${id}__early2`]);
});
await check("BASE", "B5.3", "o gatilho conta a viagem só com motoristaId quando o desafio já está ao vivo", async () => {
  const db = world(), id = await liveDuel(db);
  await applyTripWrite(db as never, envAt(IN), "mot1", putTrip(db, "mot1", proTrip("mot1", IN, { driverId: undefined })));
  assert.equal(row(db, id, "u1").valid, 1);
});
await check("CORRIGIDO", "B6.1", "motorista com mais de 1000 viagens: a varredura em páginas acha a viagem do período e conta UMA vez (varrer de novo não duplica)", async () => {
  const db = world();
  for (let n = 0; n < 1200; n++) putTrip(db, `a${String(n).padStart(4, "0")}`, proTrip(`a${n}`, NOW - 30 * DAY + n * MIN));
  const id = await tripBeforeLive(db, "zwindow", proTrip("zwindow", NOW + 2 * HOUR + MIN));
  assert.equal(row(db, id, "u1").valid, 1);
  await syncProgress(db as never, envAt(NOW + 4 * HOUR), id); await syncProgress(db as never, envAt(NOW + 5 * HOUR), id);
  assert.equal(row(db, id, "u1").valid, 1); assert.deepEqual(ledger(db, id), [`competition_trip_ledger/${id}__zwindow`]);
  return "1200 viagens antigas + 1 do período: 1 contada, 1 entrada no livro";
});
await check("BASE", "B6.2", "controle: com 10 viagens antigas a mesma viagem do período é encontrada", async () => {
  const db = world();
  for (let n = 0; n < 10; n++) putTrip(db, `a${String(n).padStart(4, "0")}`, proTrip(`a${n}`, NOW - 30 * DAY + n * MIN));
  const id = await tripBeforeLive(db, "zwindow", proTrip("zwindow", NOW + 2 * HOUR + MIN));
  assert.equal(row(db, id, "u1").valid, 1);
});

// ───────────────────────── B7. Refazer a apuração ─────────────────────────
await check("CORRIGIDO", "B7.1", "'refazer apuração' RECONTA: a viagem do período confirmada depois do resultado entra, a classificação muda e a recontagem fica registrada", async () => {
  const db = world(), id = await liveDuel(db);
  await applyTripWrite(db as never, envAt(IN), "c1", putTrip(db, "c1", proTrip("c1", IN)));
  // Viagem do adversário feita no período, ainda "aguardando conferência" no fim (passadas as 6 h de carência o resultado sai sem ela).
  const pending = proTrip("c2", NOW + 20 * HOUR, { driverId: "u2", motoristaId: "u2", companyId: "B", empresaId: "B", veiculoId: "vB1", status: "server_received", recordStatus: "server_received", serverValidatedAt: undefined });
  await applyTripWrite(db as never, envAt(NOW + 20 * HOUR), "c2", putTrip(db, "c2", pending));
  await closeCompetition(db as never, envAt(NOW + 33 * HOUR), id);
  assert.equal(read(db, `competitions/${id}`).status, "preliminary");
  const before = read(db, `competitions/${id}`).result.standing;
  // A NVU confirma a viagem depois do resultado preliminar (horário do servidor = dentro do período, como o registro original).
  await applyTripWrite(db as never, envAt(NOW + 34 * HOUR), "c2", putTrip(db, "c2", { ...pending, status: "concluida", recordStatus: "concluida", serverValidatedAt: NOW + 20 * HOUR }));
  assert.equal(row(db, id, "u2").valid, 0, "o gatilho NÃO mexe no resultado publicado");
  await contestResult(db as never, ctx("u2"), { competitionId: id, reason: "Minha viagem do período não foi contada" }, envAt(NOW + 35 * HOUR));
  const contestId = read(db, `competitions/${id}`).result.contests[0].id;
  await resolveContest(db as never, ctx("org", true), { competitionId: id, contestId, decision: "recompute" }, envAt(NOW + 36 * HOUR));
  const after = read(db, `competitions/${id}`);
  assert.equal(row(db, id, "u2").valid, 1, "a viagem confirmada passou a contar"); assert.ok(read(db, `competition_trip_ledger/${id}__c2`), "uma entrada no livro");
  assert.notEqual(JSON.stringify(after.result.standing), JSON.stringify(before), "classificação recalculada");
  assert.equal(after.result.recount.added, 1); assert.equal(after.result.recount.byUid, "org"); assert.equal(after.recounts.length, 1, "recontagem registrada");
  assert.ok(after.result.contestUntilMs > NOW + 36 * HOUR, "nova janela de contestação");
  await contestResult(db as never, ctx("u1"), { competitionId: id, reason: "Conferir de novo" }, envAt(NOW + 37 * HOUR));
  const again = read(db, `competitions/${id}`).result.contests.find((x: any) => x.status === "open").id;
  await resolveContest(db as never, ctx("org", true), { competitionId: id, contestId: again, decision: "recompute" }, envAt(NOW + 38 * HOUR));
  assert.equal(row(db, id, "u2").valid, 1, "recontar de novo não duplica"); assert.equal(ledger(db, id).length, 2);
});
await check("BASE", "B7.2", "'manter resultado' não reconta nem muda o placar; quem tem conflito de interesse não reconta", async () => {
  const db = world(), id = await liveDuel(db);
  await applyTripWrite(db as never, envAt(IN), "k1", putTrip(db, "k1", proTrip("k1", IN)));
  await closeCompetition(db as never, envAt(NOW + 27 * HOUR), id);
  putTrip(db, "k2", proTrip("k2", IN + HOUR));   // entrou no histórico depois, sem gatilho
  await contestResult(db as never, ctx("u1"), { competitionId: id, reason: "Viagem do período faltando" }, envAt(NOW + 28 * HOUR));
  const contestId = read(db, `competitions/${id}`).result.contests[0].id;
  await resolveContest(db as never, ctx("org", true), { competitionId: id, contestId, decision: "dismiss" }, envAt(NOW + 29 * HOUR));
  assert.equal(row(db, id, "u1").valid, 1); assert.equal(read(db, `competitions/${id}`).recounts, undefined);
  db.seed("users/orgB", { name: "Org B", status: "active", role: "senior", companyId: "B" }); db.seed("companyMembers/orgB_B", { userId: "orgB", companyId: "B", roles: ["admin"], role: "admin", status: "active" });
  await contestResult(db as never, ctx("u2"), { competitionId: id, reason: "Conferir o placar de novo" }, envAt(NOW + 30 * HOUR));
  const second = read(db, `competitions/${id}`).result.contests.find((x: any) => x.status === "open").id;
  await assert.rejects(resolveContest(db as never, ctx("orgB", true), { competitionId: id, contestId: second, decision: "recompute" }, envAt(NOW + 31 * HOUR)));
  assert.equal(row(db, id, "u1").valid, 1, "nada recontado por quem tem conflito");
});

// ───────────────────────── B8. Correção de valor pelo Sênior ─────────────────────────
await check("CORRIGIDO", "B8.1", "Sênior corrige o valor de uma viagem já contada (faturamento, ao vivo): placar e livro passam ao valor novo, com o anterior registrado; varrer de novo não muda", async () => {
  const db = world(), id = await liveDuel(db, { mode: "revenue" });
  const t = putTrip(db, "v1", proTrip("v1", IN)); await applyTripWrite(db as never, envAt(IN), "v1", t);
  assert.equal(row(db, id, "u1").valueCents, 150000);
  await applyTripWrite(db as never, envAt(IN + HOUR), "v1", putTrip(db, "v1", { ...t, valor: 900, valorCents: 90000, valorEditadoNoPainelSenior: true }));
  assert.equal(row(db, id, "u1").valueCents, 90000, "placar com o valor corrigido"); assert.equal(row(db, id, "u1").valid, 1);
  const entry = read(db, `competition_trip_ledger/${id}__v1`);
  assert.equal(entry.valueCents, 90000); assert.deepEqual(entry.valueAdjustments.map((x: any) => [x.fromCents, x.toCents]), [[150000, 90000]]);
  await syncProgress(db as never, envAt(IN + 2 * HOUR), id); assert.equal(row(db, id, "u1").valueCents, 90000, "estável na varredura");
  assert.equal(read(db, `competition_trip_ledger/${id}__v1`).valueAdjustments.length, 1);
});
await check("BASE", "B8.2", "valor corrigido DEPOIS do resultado só entra com 'refazer apuração'; valor acima do teto sai do placar", async () => {
  const db = world(), id = await liveDuel(db, { mode: "revenue", valueCapCents: 200000 });
  const t = putTrip(db, "w1", proTrip("w1", IN)); await applyTripWrite(db as never, envAt(IN), "w1", t);
  const t2 = putTrip(db, "w2", proTrip("w2", IN + HOUR, { valorCents: 100000, valor: 1000 })); await applyTripWrite(db as never, envAt(IN + HOUR), "w2", t2);
  assert.equal(row(db, id, "u1").valueCents, 250000);
  await closeCompetition(db as never, envAt(NOW + 27 * HOUR), id);
  await applyTripWrite(db as never, envAt(NOW + 28 * HOUR), "w1", putTrip(db, "w1", { ...t, valor: 1200, valorCents: 120000, valorEditadoNoPainelSenior: true }));
  await applyTripWrite(db as never, envAt(NOW + 28 * HOUR), "w2", putTrip(db, "w2", { ...t2, valor: 2500, valorCents: 250000, valorEditadoNoPainelSenior: true }));
  assert.equal(row(db, id, "u1").valueCents, 250000, "resultado publicado não muda sozinho");
  await contestResult(db as never, ctx("u2"), { competitionId: id, reason: "valores corrigidos" }, envAt(NOW + 29 * HOUR));
  await resolveContest(db as never, ctx("org", true), { competitionId: id, contestId: read(db, `competitions/${id}`).result.contests[0].id, decision: "recompute" }, envAt(NOW + 30 * HOUR));
  const c = read(db, `competitions/${id}`);
  assert.equal(row(db, id, "u1").valueCents, 120000, "w1 corrigido; w2 passou do teto e saiu"); assert.equal(row(db, id, "u1").valid, 1);
  assert.equal(c.result.recount.adjusted, 1); assert.equal(c.result.recount.removed, 1); assert.equal(read(db, `competition_trip_ledger/${id}__w2`), undefined);
});

// ───────────────────────── B9. Documentos antigos ─────────────────────────
await check("CORRIGIDO", "B9.1", "desafio antigo sem terms.transport: a viagem é julgada normalmente (reboque livre) e o documento antigo NÃO é regravado", async () => {
  const db = world(), id = await liveDuel(db);
  const c = read(db, `competitions/${id}`); const { transport: _drop, ...rest } = c.terms; db.seed(`competitions/${id}`, { ...c, terms: rest });
  await applyTripWrite(db as never, envAt(IN), "t9", putTrip(db, "t9", proTrip("t9", IN)));
  assert.equal(row(db, id, "u1").valid, 1, "contou");
  await syncProgress(db as never, envAt(IN + HOUR), id); assert.equal(row(db, id, "u1").valid, 1, "varredura também");
  assert.equal(read(db, `competitions/${id}`).terms.transport, undefined, "dado antigo intacto");
});
const legacy = (over: Record<string, unknown>) => normalizeCompetition("old", { kind: "challenge", modality: "duel", status: "invited", members: { u1: { uid: "u1", response: "accepted" }, u2: { uid: "u2", response: "pending" } }, participantIds: ["u1", "u2"], terms: { startsAtMs: NOW + HOUR, endsAtMs: NOW + DAY }, ...over });
await check("CORRIGIDO", "B9.2", "app: proposta antiga sem 'replace' (nem 'aspects') abre a sala sem erro e pede a resposta de quem precisa", async () => {
  const c = legacy({ proposal: { id: "p", version: 2, acceptances: {} } });
  const v = viewerOf(c, "u2", [], NOW); assert.equal(v.needsProposalAnswer, true);
  assert.deepEqual(c.proposal!.replace, []); assert.deepEqual(c.proposal!.aspects, []); assert.equal(c.proposal!.terms.transport.trailerRule, "any");
  assert.doesNotThrow(() => viewerOf(legacy({ proposal: { id: "p2" } }), "u1", [], NOW), "nem sem 'acceptances'");
});
await check("CORRIGIDO", "B9.3", "app: resultado antigo sem 'contests' abre a sala sem erro e permite contestar dentro do prazo", async () => {
  const c = legacy({ status: "preliminary", result: { status: "preliminary", contestUntilMs: NOW + DAY, standing: [] } });
  const v = viewerOf(c, "u1", [], NOW); assert.equal(v.canContest, true); assert.equal(v.contestedByMe, false);
  assert.deepEqual(c.result!.contests, []); assert.deepEqual(c.result!.winnerIds, []);
  assert.doesNotThrow(() => viewerOf(legacy({ status: "preliminary", result: { status: "preliminary" } }), "u1", [], NOW), "nem sem 'standing'");
});
await check("BASE", "B9.4", "documentos antigos que já funcionam continuam funcionando: sem 'mode' vira 'trips'; meta 200 em 'trips' é aceita; sem teto = null", async () => {
  const t = normalizeTerms({ simulatorId: "sim1", tripGoal: 200, startsAtMs: NOW + HOUR, endsAtMs: NOW + DAY, transport: { trailerRule: "any" }, vehicles: { mode: "any", models: [] } }, NOW);
  assert.equal(t.mode, "trips"); assert.equal(t.tripGoal, 200); assert.equal(t.valueCapCents ?? null, null);
  const c = legacy({}); assert.equal(c.terms.mode, "trips"); assert.equal(c.terms.valueCapCents, null); assert.equal(c.terms.transport.trailerRule, "any");
  assert.doesNotThrow(() => viewerOf(c, "u2", [], NOW));
});

// ───────────────────────── B10. Idempotência do livro de viagens ─────────────────────────
await check("BASE", "B10.1", "gatilho repetido + 3 varreduras: 1 entrada por viagem no livro, contagem e valor estáveis", async () => {
  const db = world(), id = await liveDuel(db, { mode: "revenue" });
  const a = putTrip(db, "i1", proTrip("i1", IN)), b = putTrip(db, "i2", proTrip("i2", IN + HOUR, { valorCents: 50000, valor: 500 }));
  for (let n = 0; n < 3; n++) { await applyTripWrite(db as never, envAt(IN + 2 * HOUR), "i1", a); await applyTripWrite(db as never, envAt(IN + 2 * HOUR), "i2", b); }
  for (let n = 0; n < 3; n++) await syncProgress(db as never, envAt(IN + 3 * HOUR + n * MIN), id);
  assert.equal(ledger(db, id).length, 2); assert.equal(row(db, id, "u1").valid, 2); assert.equal(row(db, id, "u1").valueCents, 200000);
});
await check("BASE", "B10.2", "viagem excluída sai do placar e do livro; restaurada, volta UMA vez", async () => {
  const db = world(), id = await liveDuel(db);
  const t = putTrip(db, "d1", proTrip("d1", IN)); await applyTripWrite(db as never, envAt(IN), "d1", t);
  await applyTripWrite(db as never, envAt(IN + MIN), "d1", putTrip(db, "d1", { ...t, deleted: true, status: "DELETED" }));
  assert.equal(row(db, id, "u1").valid, 0); assert.equal(ledger(db, id).length, 0);
  for (let n = 0; n < 2; n++) await applyTripWrite(db as never, envAt(IN + 2 * MIN), "d1", putTrip(db, "d1", t));
  await syncProgress(db as never, envAt(IN + HOUR), id);
  assert.equal(row(db, id, "u1").valid, 1); assert.equal(ledger(db, id).length, 1);
});

// ───────────────────────── B11. Impressão digital dos termos (versão 1) ─────────────────────────
// Valores CONGELADOS a partir do código atual (etapa 0). Qualquer mudança futura em termsFingerprint/normalizeTerms que altere estes hashes
// invalidaria acceptedVersions[].fingerprint e proposal.fingerprint já gravados.
const GOLDEN: [string, Terms, string][] = [
  ["v1 mais viagens com meta legada", { simulatorId: "sim1", tripGoal: 10, startsAtMs: 1764600000000, endsAtMs: 1764686400000, transport: { cargoType: "", notes: "", trailerRule: "any" }, vehicles: { mode: "any", models: [] } } as Terms, "3f54278e18e2b7f6aa25b98456c66cc40d13a271b7ceac44c84b756940c8084e"],
  ["v1 corrida com teto", { simulatorId: "sim1", tripGoal: 5, mode: "race", valueCapCents: 350000, startsAtMs: 1764600000000, endsAtMs: 1764686400000, transport: { cargoType: "Grãos", notes: "", trailerRule: "required" }, vehicles: { mode: "models", models: ["Scania R", "Volvo FH"] } } as Terms, "61eb1ecd189091c5ce842967dec2a214dee9195a59df22d078e86d15522a4faa"],
  ["v1 faturamento", { simulatorId: "ets2", tripGoal: 0, mode: "revenue", valueCapCents: null, startsAtMs: 1764600000000, endsAtMs: 1765204800000, transport: { cargoType: "", notes: "Sem pedágio", trailerRule: "none" }, vehicles: { mode: "any", models: [] } } as Terms, "ec1f345fb30964acdfbbd368bcdd8ea5f17bca915349c3af8bde80f36af89f58"],
  ["v1 mais viagens explícito = sem modo", { simulatorId: "sim1", tripGoal: 10, mode: "trips", valueCapCents: null, startsAtMs: 1764600000000, endsAtMs: 1764686400000, transport: { cargoType: "", notes: "", trailerRule: "any" }, vehicles: { mode: "any", models: [] } } as Terms, "3f54278e18e2b7f6aa25b98456c66cc40d13a271b7ceac44c84b756940c8084e"],
];
await check("BASE", "B11.1", "hashes da versão 1 idênticos aos congelados (e 'trips' explícito = documento sem modo)", async () => {
  const got = GOLDEN.map(([, t]) => termsFingerprint(t));
  if (process.env.P0_PRINT_GOLDEN) console.log(JSON.stringify(got));
  GOLDEN.forEach(([name, , want], n) => assert.equal(got[n], want, name));
});

const base = rows.filter(r => r.kind === "BASE"), repro = rows.filter(r => r.kind === "REPRODUZ"), fixed = rows.filter(r => r.kind === "CORRIGIDO");
console.log(`\nResumo Grupo B: BASE ${base.filter(r => r.ok).length}/${base.length} ok · CORRIGIDO ${fixed.filter(r => r.ok).length}/${fixed.length} ok · REPRODUZ ${repro.filter(r => r.ok).length}/${repro.length} problemas ainda reproduzidos`);
if (process.env.P0_REPORT_DIR) fs.writeFileSync(`${process.env.P0_REPORT_DIR}/grupo-b.json`, JSON.stringify({ geradoEm: new Date().toISOString(), ambiente: "banco simulado em memória (código real das competições, regras de produção para validar/datar viagens)", resultados: rows }, null, 2));
if (rows.some(r => !r.ok)) process.exit(1);
