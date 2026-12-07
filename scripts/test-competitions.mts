/**
 * Competições — testes CONTROLADOS da lógica de servidor com banco SIMULADO em memória (scripts/lib/fakeFirestore.mts).
 * Cobrem transações, idempotência, passes, versões, contagem de viagens, resultado, homologação, eventos e carteira.
 * NÃO substituem o emulador do Firestore (regras de segurança e índices) nem teste em aparelho real.
 */
import assert from "node:assert/strict";
import { FakeDb } from "./lib/fakeFirestore.mts";
import {
  authorizeRepresentation, advanceCompetition, cancelCompetition, confirmPresence, createChallenge, getCompetitiveProfile, proposeChange, respondToChallenge, respondToProposal, setFavorites,
} from "../functions/src/competitionsCore.ts";
import { applyTripWrite, closeCompetition, contestResult, homologate, moveToReview, progressOf, resolveContest, syncProgress, CONFERENCE_GRACE_MS } from "../functions/src/competitionProgress.ts";
import { cancelOfficialEvent, joinEvent, leaveEvent, publishOfficialEvent, saveCompetitionSettings, saveOfficialEvent } from "../functions/src/competitionEvents.ts";
import { buyPassesWithWallet, cancelPassOrder, confirmPixPassOrder, confirmSandboxPassOrder, createPassOrder, creditPassOrder, declarePassOrderPaid, requestPassRefund, requestPayout, savePixReceiver, settlePayout } from "../functions/src/competitionFinance.ts";
import { crc16 } from "../functions/src/pixBrCode.ts";
import { LIMITS, eventTimeMs, standingOf, type Terms } from "../functions/src/competitionPolicy.ts";
import type { Env, Ports } from "../functions/src/competitionShared.ts";

const HOUR = 3_600_000, NOW = Date.UTC(2026, 10, 30, 15, 0, 0);   // segunda-feira 12h em Brasília
const ports: Ports = {
  tripIsValid: t => t.status === "completed" && t.serverValidatedAt != null && t.cancelado !== true,
  tripEventMs: t => typeof t.completedAt === "number" ? t.completedAt : null,
  tripAwaiting: t => t.status === "server_received",
  simulatorOfCompany: async c => String(c.simulatorId || ""),
  simulatorOfTrip: async (t, c) => String(t.simulatorId || c?.simulatorId || ""),
};
const envAt = (now: number): Env => ({ now, stamp: now, ports });
const ctx = (uid: string, senior = false) => ({ auth: { uid, token: senior ? { senior: true } : {} } }) as never;
const raises = async (promise: Promise<unknown>, pattern: RegExp) => assert.rejects(promise, (error: Error) => { assert.match(String(error.message), pattern, `veio: ${error.message}`); return true; });

function world() {
  const db = new FakeDb();
  const company = (id: string, owner: string, sim = "sim1", extra: Record<string, unknown> = {}) => { db.seed(`frotas/${id}`, { ownerId: owner, userId: owner, companyName: `Empresa ${id}`, simulatorId: sim, status: "active", ...extra }); db.seed(`public_companies/${id}`, { companyName: `Empresa ${id}`, profileDescription: `Descrição ${id}`, logoUrl: `https://x/${id}.png`, status: "active" }); };
  company("A", "mA"); company("B", "mB"); company("C", "mC"); company("D", "mD", "sim2");
  const user = (uid: string, name: string, companyId: string) => {
    db.seed(`users/${uid}`, { name, status: "active", role: "driver", companyId }); db.seed(`companyMembers/${uid}_${companyId}`, { userId: uid, companyId, roles: ["driver"], role: "driver", status: "active" });
    db.seed(`public_users/${uid}`, { name, profilePhotoURL: `https://x/${uid}.jpg`, companyId, status: "active" });
  };
  user("u1", "Ana Souza", "A"); user("u3", "Caio Lima", "A"); user("u2", "Bia Reis", "B"); user("u4", "Davi Melo", "B"); user("u5", "Eva Dias", "C"); user("u6", "Fabio Nery", "D");
  for (const [uid, companyId] of [["mA", "A"], ["mB", "B"], ["mC", "C"], ["mD", "D"]]) db.seed(`users/${uid}`, { name: `Gestor ${companyId}`, status: "active", role: "admin", companyId });
  db.seed("users/org", { name: "Organização", status: "active", role: "senior" }); db.seed("users/orgB", { name: "Organização B", status: "active", role: "senior", companyId: "B" });
  db.seed("companyMembers/orgB_B", { userId: "orgB", companyId: "B", roles: ["admin"], role: "admin", status: "active" });
  const vehicle = (id: string, companyId: string, extra: Record<string, unknown> = {}) => db.seed(`veiculos/${id}`, { companyId, name: `Caminhão ${id}`, plate: `PL-${id}`, paintCode: "P1", status: "available", ...extra });
  vehicle("vA1", "A"); vehicle("vA2", "A"); vehicle("vA3", "A"); vehicle("vA4", "A"); vehicle("vA5", "A", { status: "maintenance" }); vehicle("vB1", "B"); vehicle("vC1", "C"); vehicle("vD1", "D");
  const pass = (id: string, owner: string, extra: Record<string, unknown> = {}) => db.seed(`competition_passes/${id}`, { ownerId: owner, state: "available", competitionId: null, source: "purchase", ...extra });
  pass("p1", "u1"); pass("p2", "u1"); pass("p3", "u2"); pass("pmA", "mA"); pass("pu5", "u5");
  // Quem ACEITA um desafio sem valor também usa um passe (1.0.678): os convidados dos testes têm um passe de reserva.
  pass("p3b", "u2"); pass("p5b", "u5"); pass("p6", "u6");
  return { db, pass };
}
const terms = (extra: Record<string, unknown> = {}) => ({ tripGoal: 10, startsAtMs: NOW + 2 * HOUR, endsAtMs: NOW + 26 * HOUR, transport: { cargoType: "", notes: "", trailerRule: "any" }, vehicles: { mode: "any", models: [] }, ...extra });
const duel = (w: ReturnType<typeof world>, over: Record<string, unknown> = {}, now = NOW) => createChallenge(w.db as never, ctx("u1"), { requestId: "r1", modality: "duel", opponentIds: ["u2"], terms: terms(), ...over }, envAt(now));
const comp = (w: ReturnType<typeof world>, id: string) => w.db.read(`competitions/${id}`) as Record<string, any>;
const passState = (w: ReturnType<typeof world>, id: string) => (w.db.read(`competition_passes/${id}`) as Record<string, any>).state;
/** Viagem registrada pelo Modo PRO (automação do Android) já validada pelo servidor — a ÚNICA que conta em desafios e eventos. */
const trip = (id: string, over: Record<string, unknown> = {}) => ({ driverId: "u1", companyId: "A", status: "completed", serverValidatedAt: 1, completedAt: NOW + 3 * HOUR, simulatorId: "sim1", vehicleId: "vA1", source: "gto_auto", simpleAutomation: true, receiptEventKey: `ev_${id}`, origem: "Hamburgo", destino: "Berlim", distanciaPercorrida: 289.4, veiculoNome: "Volvo FH", veiculoPlaca: "NV-1234", ...over });
/** Grava a viagem e, quando ela tem receiptEventKey, o recibo `pro_receipt_events` que o servidor cria na MESMA transação do registro. */
const putTrip = (w: ReturnType<typeof world>, id: string, over: Record<string, unknown> = {}) => {
  const data = trip(id, over); w.db.seed(`historico_viagens/${id}`, data);
  if (typeof data.receiptEventKey === "string" && data.receiptEventKey) w.db.seed(`pro_receipt_events/${data.receiptEventKey}`, { tripId: id, driverId: String(data.driverId), companyId: String(data.companyId || "") });
  return data;
};

/** Desafio 1x1 confirmado e AO VIVO: aceite do adversário, presença de ambos e relógio no horário de início. */
async function liveDuel(w: ReturnType<typeof world>, over: Record<string, unknown> = {}) {
  const created = await duel(w, over); const id = created.competitionId;
  await respondToChallenge(w.db as never, ctx("u2"), { competitionId: id, decision: "accept" }, envAt(NOW + 10 * 60_000));
  await confirmPresence(w.db as never, ctx("u1"), { competitionId: id, vehicleId: "vA1" }, envAt(NOW + 20 * 60_000));
  await confirmPresence(w.db as never, ctx("u2"), { competitionId: id, vehicleId: "vB1" }, envAt(NOW + 30 * 60_000));
  await advanceCompetition(w.db as never, id, envAt(NOW + 2 * HOUR));
  return id as string;
}

let checks = 0;
const test = async (name: string, run: () => Promise<void>) => { await run(); checks++; console.log("PASS", name); };

// ───────────────────────── 1. Perfil competitivo e favoritos ─────────────────────────
await test("favoritos: até 3, só da frota da empresa, guardados como REFERÊNCIAS (sem duplicar o cadastro)", async () => {
  const w = world();
  await raises(setFavorites(w.db as never, ctx("u1"), { kind: "driver", vehicleIds: ["vA1", "vA2", "vA3", "vA4"] }, envAt(NOW)), /no máximo 3/);
  await raises(setFavorites(w.db as never, ctx("u1"), { kind: "driver", vehicleIds: ["vB1"] }, envAt(NOW)), /frota cadastrada da empresa/);
  await raises(setFavorites(w.db as never, ctx("u1"), { kind: "driver", vehicleIds: ["vA5"] }, envAt(NOW)), /não está disponível/);
  await raises(setFavorites(w.db as never, ctx("u1"), { kind: "driver", vehicleIds: ["nao-existe"] }, envAt(NOW)), /não foi encontrado/);
  await setFavorites(w.db as never, ctx("u1"), { kind: "driver", vehicleIds: ["vA1", "vA2", "vA1"], categories: { vA1: "truck", vA2: "carreta" } }, envAt(NOW));
  const stored = w.db.read("competition_profiles/driver_u1") as Record<string, any>;
  assert.deepEqual(stored.favorites.map((f: any) => f.vehicleId), ["vA1", "vA2"]);
  for (const f of stored.favorites) assert.deepEqual(Object.keys(f).sort(), ["addedAtMs", "category", "companyId", "ownerUid", "vehicleId"], "só referência (e a categoria escolhida): nada de nome/placa/foto copiados");
});
await test("favoritos da empresa: só o gestor, e o perfil compõe os dados ATUAIS do veículo (ausentes = indisponível)", async () => {
  const w = world();
  await raises(setFavorites(w.db as never, ctx("u1"), { kind: "company", companyId: "A", vehicleIds: ["vA1"] }, envAt(NOW)), /administra esta empresa/);
  await setFavorites(w.db as never, ctx("mA"), { kind: "company", companyId: "A", vehicleIds: ["vA1", "vA2"], categories: { vA1: "truck", vA2: "bus" } }, envAt(NOW));
  w.db.seed("veiculos/vA1", { companyId: "A", name: "Volvo FH Renomeado", plate: "NOVA-1", status: "available" });
  w.db.store.delete("veiculos/vA2");
  const profile = await getCompetitiveProfile(w.db as never, ctx("u2"), { kind: "company", id: "A" }, envAt(NOW));
  assert.equal(profile.favorites[0].name, "Volvo FH Renomeado"); assert.equal((profile.favorites[0] as Record<string, unknown>).plate, undefined, "a placa não é usada nem exposta"); assert.equal(profile.favorites[0].simulatorId, "sim1"); assert.equal((profile.favorites[0] as Record<string, unknown>).category, "truck");
  assert.deepEqual(profile.favorites[1], { vehicleId: "vA2", available: false });
  assert.equal(profile.description, "Descrição A");
});
await test("perfil estreante: sem estatísticas fictícias e sem resultados", async () => {
  const w = world();
  const profile = await getCompetitiveProfile(w.db as never, ctx("u2"), { kind: "driver", id: "u1" }, envAt(NOW));
  assert.equal(profile.debut, true); assert.equal(profile.stats, null); assert.deepEqual(profile.recent, []); assert.equal(profile.companyName, "Empresa A"); assert.equal(profile.name, "Ana Souza");
  await raises(getCompetitiveProfile(w.db as never, ctx("u2"), { kind: "driver", id: "ninguem" }, envAt(NOW)), /não foi encontrado/);
});

// ───────────────────────── 2. Desafio, convite e passe ─────────────────────────
await test("criar desafio exige passe disponível e RESERVA o passe (não consome)", async () => {
  const w = world();
  await raises(createChallenge(w.db as never, ctx("u3"), { requestId: "r1", modality: "duel", opponentIds: ["u2"], terms: terms() }, envAt(NOW)), /PASS_REQUIRED/);
  const created = await duel(w);
  assert.equal(created.replayed, false);
  const c = comp(w, created.competitionId);
  assert.equal(c.status, "invited"); assert.equal(c.version, 1); assert.deepEqual(c.participantIds.sort(), ["u1", "u2"]);
  assert.equal(c.members.u1.response, "accepted"); assert.equal(c.members.u2.response, "pending");
  const reservedId = c.passes.u1; assert.equal(passState(w, reservedId), "reserved");
  assert.equal((w.db.read(`competition_passes/${reservedId}`) as any).competitionId, created.competitionId);
  const other = ["p1", "p2"].find(p => p !== reservedId)!; assert.equal(passState(w, other), "available", "só UM passe foi reservado");
});
await test("repetir o pedido (mesmo requestId) não duplica desafio nem reserva outro passe; outros dados são recusados", async () => {
  const w = world(); const first = await duel(w); const again = await duel(w);
  assert.equal(again.replayed, true); assert.equal(again.competitionId, first.competitionId);
  assert.equal(["p1", "p2"].filter(p => passState(w, p) === "reserved").length, 1);
  await raises(duel(w, { opponentIds: ["u3"] }), /outros dados/);
});
await test("o mesmo passe não pode ser reservado em dois desafios", async () => {
  const w = world();
  const first = await duel(w, { passId: "p1" }); assert.equal(comp(w, first.competitionId).passes.u1, "p1");
  await raises(duel(w, { requestId: "r2", passId: "p1", opponentIds: ["u5"] }), /já está reservado/);
  const second = await duel(w, { requestId: "r3", opponentIds: ["u5"] });
  assert.equal(comp(w, second.competitionId).passes.u1, "p2", "o segundo desafio usa o outro passe");
  assert.equal(w.db.collection("competitions").where("createdBy", "==", "u1").run().size, 2);
});
await test("participante de outro simulador ou sem vínculo é recusado; convite gera aviso que abre a competição", async () => {
  const w = world();
  await raises(duel(w, { opponentIds: ["u6"] }), /outro simulador/);
  w.db.seed("users/solto", { name: "Solto", status: "active" });
  await raises(duel(w, { opponentIds: ["solto"] }), /não representa nenhuma empresa/);
  const created = await duel(w);
  const note = w.db.read(`notifications/COMPETITION_INVITE_${created.competitionId}_u2`) as Record<string, any>;
  assert.equal(note.metadata.competitionId, created.competitionId); assert.equal(note.type, "COMPETITION_INVITE"); assert.equal(note.userId, "u2");
  assert.equal(w.db.read(`notifications/COMPETITION_INVITE_${created.competitionId}_u1`), undefined, "quem criou não recebe o próprio convite");
});
await test("aceite de todos confirma; repetir o aceite é neutro; recusa encerra e LIBERA o passe", async () => {
  const w = world(); const { competitionId } = await duel(w);
  const first = await respondToChallenge(w.db as never, ctx("u2"), { competitionId, decision: "accept" }, envAt(NOW + 60_000));
  assert.equal(first.status, "confirmed"); const again = await respondToChallenge(w.db as never, ctx("u2"), { competitionId, decision: "accept" }, envAt(NOW + 120_000));
  assert.equal(again.replayed, true);
  const w2 = world(); const other = await duel(w2); const reserved = comp(w2, other.competitionId).passes.u1; assert.equal(passState(w2, reserved), "reserved");
  const declined = await respondToChallenge(w2.db as never, ctx("u2"), { competitionId: other.competitionId, decision: "decline" }, envAt(NOW + 60_000));
  assert.equal(declined.status, "declined"); assert.equal(passState(w2, reserved), "available"); assert.equal((w2.db.read(`competition_passes/${reserved}`) as any).competitionId, null);
  await raises(respondToChallenge(w2.db as never, ctx("u3"), { competitionId: other.competitionId, decision: "accept" }, envAt(NOW)), /não participa/);
});
await test("quem ACEITA um desafio sem valor também usa um passe: sem passe a resposta é PASS_REQUIRED e o convite continua esperando; com passe, reserva (aceitar de novo não reserva outro)", async () => {
  const w = world(); const { competitionId } = await duel(w);
  const empty = world(); const sem = await duel(empty); empty.db.collection("competition_passes").where("ownerId", "==", "u2").run().docs.forEach((d: any) => d.ref.delete());
  await raises(respondToChallenge(empty.db as never, ctx("u2"), { competitionId: sem.competitionId, decision: "accept" }, envAt(NOW + 60_000)), /PASS_REQUIRED/);
  assert.equal(comp(empty, sem.competitionId).members.u2.response, "pending", "sem passe nada muda no convite"); assert.equal(comp(empty, sem.competitionId).status, "invited");
  // recusar nunca pede passe
  assert.equal((await respondToChallenge(empty.db as never, ctx("u2"), { competitionId: sem.competitionId, decision: "decline" }, envAt(NOW + 70_000))).status, "declined");
  // com passe: o passe indicado (faixa escolhida) é o reservado; o convite vira confirmado
  const out = await respondToChallenge(w.db as never, ctx("u2"), { competitionId, decision: "accept", passId: "p3b" }, envAt(NOW + 60_000));
  assert.equal(out.status, "confirmed"); const c = comp(w, competitionId);
  assert.equal(c.passes.u2, "p3b"); assert.equal(passState(w, "p3b"), "reserved"); assert.equal((w.db.read("competition_passes/p3b") as any).competitionId, competitionId); assert.equal(passState(w, "p3"), "available", "só o passe indicado foi reservado");
  assert.equal((await respondToChallenge(w.db as never, ctx("u2"), { competitionId, decision: "accept", passId: "p3" }, envAt(NOW + 90_000))).replayed, true); assert.equal(passState(w, "p3"), "available", "repetir não reserva outro passe");
  // passe de outra pessoa ou já usado não vale
  const w3 = world(); const other = await duel(w3);
  await raises(respondToChallenge(w3.db as never, ctx("u2"), { competitionId: other.competitionId, decision: "accept", passId: "p2" }, envAt(NOW + 60_000)), /PASS_REQUIRED/);
  assert.equal(passState(w3, "p2"), "available", "o passe de outra pessoa não é tocado");
});
await test("os dois passes (criador e convidado) são consumidos UMA vez quando o desafio começa e voltam se ele não acontece", async () => {
  const w = world(); const { competitionId } = await duel(w); const own = comp(w, competitionId).passes.u1;
  await respondToChallenge(w.db as never, ctx("u2"), { competitionId, decision: "accept" }, envAt(NOW + 60_000)); const rival = comp(w, competitionId).passes.u2; assert.ok(rival, "o convidado tem passe reservado");
  await confirmPresence(w.db as never, ctx("u1"), { competitionId, vehicleId: "vA1" }, envAt(NOW + 70_000)); await confirmPresence(w.db as never, ctx("u2"), { competitionId, vehicleId: "vB1" }, envAt(NOW + 80_000));
  assert.equal(await advanceCompetition(w.db as never, competitionId, envAt(NOW + 2 * HOUR)), "live");
  assert.equal(passState(w, own), "used"); assert.equal(passState(w, rival), "used");
  const usedAt = (w.db.read(`competition_passes/${rival}`) as any).usedAtMs; await advanceCompetition(w.db as never, competitionId, envAt(NOW + 2 * HOUR + 60_000)); assert.equal((w.db.read(`competition_passes/${rival}`) as any).usedAtMs, usedAt, "não consumiu de novo");
  // não acontece: presença que falta → os dois voltam
  const w2 = world(); const created = await duel(w2); const id2 = created.competitionId; await respondToChallenge(w2.db as never, ctx("u2"), { competitionId: id2, decision: "accept" }, envAt(NOW + 60_000));
  const pair = [comp(w2, id2).passes.u1, comp(w2, id2).passes.u2]; pair.forEach(p => assert.equal(passState(w2, p), "reserved"));
  assert.equal(await advanceCompetition(w2.db as never, id2, envAt(NOW + 2 * HOUR + LIMITS.presenceGraceMs)), "cancelled"); pair.forEach(p => assert.equal(passState(w2, p), "available"));
  // convidado que recusa depois de aceitar: o desafio encerra e os dois passes voltam
  const w4 = world(); const dec = await duel(w4); await respondToChallenge(w4.db as never, ctx("u2"), { competitionId: dec.competitionId, decision: "accept" }, envAt(NOW + 60_000));
  await cancelCompetition(w4.db as never, ctx("u1"), { competitionId: dec.competitionId }, envAt(NOW + 65_000)); ["p1", "p2", "p3", "p3b"].forEach(p => assert.equal(passState(w4, p), "available", `${p} voltou`));
});
await test("convite que já venceu não prende o passe de quem tenta aceitar; empresas e desafio com valor não pedem passe do convidado", async () => {
  const w = world(); const { competitionId } = await duel(w);
  const late = await respondToChallenge(w.db as never, ctx("u2"), { competitionId, decision: "accept" }, envAt(NOW + 80 * HOUR));
  assert.ok(["expired", "cancelled"].includes(late.status), `terminou: ${late.status}`); assert.equal(passState(w, "p3"), "available"); assert.equal(passState(w, "p3b"), "available"); assert.equal(comp(w, competitionId).passes.u2, undefined);
  // empresas: o representante aceita sem passe (a gestão autoriza)
  const wc = world(); wc.db.collection("competition_passes").where("ownerId", "==", "u5").run().docs.forEach((d: any) => d.ref.delete());
  const created = await createChallenge(wc.db as never, ctx("mA"), { requestId: "e9", modality: "companies", companyId: "A", representativeId: "u1", companies: [{ companyId: "B", representativeId: "u2" }, { companyId: "C", representativeId: "u5" }], terms: terms() }, envAt(NOW));
  const done = await respondToChallenge(wc.db as never, ctx("u5"), { competitionId: created.competitionId, decision: "accept" }, envAt(NOW + 60_000));
  assert.equal(done.status, "invited"); assert.equal(comp(wc, created.competitionId).members.u5.response, "accepted"); assert.equal(comp(wc, created.competitionId).passes.u5, undefined);
});
await test("expiração libera o passe; cancelamento do criador libera; depois do início não cancela", async () => {
  const w = world(); const { competitionId } = await duel(w); const reserved = comp(w, competitionId).passes.u1;
  assert.equal(await advanceCompetition(w.db as never, competitionId, envAt(NOW + 2 * HOUR + 1)), "expired"); assert.equal(passState(w, reserved), "available");
  assert.equal(await advanceCompetition(w.db as never, competitionId, envAt(NOW + 3 * HOUR)), null, "repetir não faz nada");
  const w2 = world(); const created = await duel(w2); const r2 = comp(w2, created.competitionId).passes.u1;
  await raises(cancelCompetition(w2.db as never, ctx("u2"), { competitionId: created.competitionId }, envAt(NOW)), /Só quem criou/);
  await cancelCompetition(w2.db as never, ctx("u1"), { competitionId: created.competitionId }, envAt(NOW)); assert.equal(passState(w2, r2), "available");
  assert.equal((await cancelCompetition(w2.db as never, ctx("u1"), { competitionId: created.competitionId }, envAt(NOW))).replayed, true);
  const w3 = world(); const live = await liveDuel(w3);
  await raises(cancelCompetition(w3.db as never, ctx("u1"), { competitionId: live }, envAt(NOW + 3 * HOUR)), /começa/);
});
await test("presença: veículo da frota da empresa, dentro do regulamento; o veículo fica REGISTRADO; sem presença de todos cancela", async () => {
  const w = world(); const { competitionId } = await duel(w, { terms: terms({ vehicles: { mode: "models", models: ["Caminhão vA1", "caminhao vB1"] } }) });
  await raises(confirmPresence(w.db as never, ctx("u1"), { competitionId, vehicleId: "vA1" }, envAt(NOW + 60_000)), /Aguarde todos aceitarem/);
  await respondToChallenge(w.db as never, ctx("u2"), { competitionId, decision: "accept" }, envAt(NOW + 60_000));
  await raises(confirmPresence(w.db as never, ctx("u1"), { competitionId, vehicleId: "vB1" }, envAt(NOW + 120_000)), /frota da empresa que você representa/);
  await raises(confirmPresence(w.db as never, ctx("u1"), { competitionId, vehicleId: "vA2" }, envAt(NOW + 120_000)), /modelos permitidos/);
  await raises(confirmPresence(w.db as never, ctx("u1"), { competitionId, vehicleId: "vA5" }, envAt(NOW + 120_000)), /manutenção/);
  await confirmPresence(w.db as never, ctx("u1"), { competitionId, vehicleId: "vA1" }, envAt(NOW + 180_000));
  const m = comp(w, competitionId).members.u1; assert.equal(m.vehicle.vehicleId, "vA1"); assert.equal(m.vehicle.name, "Caminhão vA1"); assert.equal(m.presenceVersion, 1);
  assert.equal(await advanceCompetition(w.db as never, competitionId, envAt(NOW + 2 * HOUR + LIMITS.presenceGraceMs)), "cancelled", "u2 não confirmou a presença");
  assert.equal(passState(w, comp(w, competitionId).passes.u1), "available");
});
await test("o passe é CONSUMIDO só quando o desafio começa, uma vez, mesmo repetindo o comando", async () => {
  const w = world(); const { competitionId } = await duel(w); const pid = comp(w, competitionId).passes.u1;
  await respondToChallenge(w.db as never, ctx("u2"), { competitionId, decision: "accept" }, envAt(NOW + 60_000));
  await confirmPresence(w.db as never, ctx("u1"), { competitionId, vehicleId: "vA1" }, envAt(NOW + 120_000)); await confirmPresence(w.db as never, ctx("u2"), { competitionId, vehicleId: "vB1" }, envAt(NOW + 130_000));
  assert.equal(passState(w, pid), "reserved", "antes do horário continua só reservado");
  assert.equal(await advanceCompetition(w.db as never, competitionId, envAt(NOW + 90 * 60_000)), null);
  assert.equal(await advanceCompetition(w.db as never, competitionId, envAt(NOW + 2 * HOUR)), "live"); assert.equal(passState(w, pid), "used");
  const usedAt = (w.db.read(`competition_passes/${pid}`) as any).usedAtMs;
  assert.equal(await advanceCompetition(w.db as never, competitionId, envAt(NOW + 2 * HOUR + 60_000)), null);
  assert.equal((w.db.read(`competition_passes/${pid}`) as any).usedAtMs, usedAt, "não consumiu de novo");
  await raises(duel(w, { requestId: "r9", passId: pid, opponentIds: ["u5"] }), /já foi utilizado/);
});

// ───────────────────────── 3. Versões, propostas e remarcação ─────────────────────────
await test("remarcação: nada muda até TODOS aceitarem; versão aceita registrada; passe continua vinculado", async () => {
  const w = world(); const { competitionId } = await duel(w); const pid = comp(w, competitionId).passes.u1;
  await respondToChallenge(w.db as never, ctx("u2"), { competitionId, decision: "accept" }, envAt(NOW + 60_000));
  const newStart = NOW + 5 * HOUR;
  await proposeChange(w.db as never, ctx("u2"), { competitionId, terms: { startsAtMs: newStart, endsAtMs: newStart + 24 * HOUR } }, envAt(NOW + 120_000));
  assert.equal(comp(w, competitionId).terms.startsAtMs, NOW + 2 * HOUR, "a proposta não altera as condições vigentes"); assert.equal(comp(w, competitionId).version, 1);
  await raises(respondToChallenge(w.db as never, ctx("u1"), { competitionId, decision: "accept" }, envAt(NOW + 130_000)), /proposta de alteração/);
  const done = await respondToProposal(w.db as never, ctx("u1"), { competitionId, decision: "accept" }, envAt(NOW + 180_000));
  assert.equal(done.applied, true);
  const c = comp(w, competitionId);
  assert.equal(c.version, 2); assert.equal(c.terms.startsAtMs, newStart); assert.equal(c.startsAtMs, newStart); assert.equal(c.proposal, null);
  assert.equal(c.acceptedVersions.length, 1); assert.equal(c.acceptedVersions[0].version, 2); assert.deepEqual(c.acceptedVersions[0].acceptedBy.sort(), ["u1", "u2"]);
  assert.equal(c.status, "confirmed"); assert.equal(c.members.u1.presenceVersion, 0, "presença precisa ser confirmada de novo");
  assert.equal(passState(w, pid), "reserved"); assert.equal((w.db.read(`competition_passes/${pid}`) as any).competitionId, competitionId, "a remarcação mantém o vínculo do passe");
  assert.equal((await respondToProposal(w.db as never, ctx("u1"), { competitionId, decision: "accept" }, envAt(NOW + 200_000))).replayed, true);
});
await test("proposta recusada mantém as condições; mudar condição/horário/participante exige novo aceite", async () => {
  const w = world(); const { competitionId } = await duel(w);
  await respondToChallenge(w.db as never, ctx("u2"), { competitionId, decision: "accept" }, envAt(NOW + 60_000));
  await raises(proposeChange(w.db as never, ctx("u1"), { competitionId, terms: {} }, envAt(NOW + 90_000)), /Nada mudou/);
  await proposeChange(w.db as never, ctx("u1"), { competitionId, terms: { tripGoal: 20 } }, envAt(NOW + 120_000));
  await raises(proposeChange(w.db as never, ctx("u2"), { competitionId, terms: { tripGoal: 30 } }, envAt(NOW + 130_000)), /Já existe uma proposta/);
  await respondToProposal(w.db as never, ctx("u2"), { competitionId, decision: "decline" }, envAt(NOW + 140_000));
  assert.equal(comp(w, competitionId).terms.tripGoal, 10); assert.equal(comp(w, competitionId).proposal, null); assert.equal(comp(w, competitionId).status, "confirmed");
  // troca de participante: o novo precisa aceitar a proposta; o antigo sai só quando todos aceitam
  await proposeChange(w.db as never, ctx("u1"), { competitionId, replace: [{ from: "u2", to: "u4" }] }, envAt(NOW + 150_000));
  assert.deepEqual(comp(w, competitionId).invitedIds, ["u4"]); assert.ok(comp(w, competitionId).members.u2);
  await raises(respondToProposal(w.db as never, ctx("u2"), { competitionId, decision: "accept" }, envAt(NOW + 160_000)), /não precisa responder/);
  assert.ok(comp(w, competitionId).members.u2, "ainda falta o novo participante aceitar");
  await respondToProposal(w.db as never, ctx("u4"), { competitionId, decision: "accept" }, envAt(NOW + 170_000));
  const c = comp(w, competitionId); assert.deepEqual(c.participantIds.sort(), ["u1", "u4"]); assert.equal(c.version, 2); assert.equal(c.members.u4.acceptedVersion, 2);
  assert.deepEqual(Object.keys(c.passes), ["u1"], "quem saiu da disputa deixa de constar nos passes");
  assert.equal(passState(w, "p3"), "available", "o passe reservado de quem foi trocado volta para ele"); assert.equal((w.db.read("competition_passes/p3") as any).competitionId, null);
});

await test("convites: no máximo 5 motoristas a cada 30 minutos (criar e trocar participante); repetir o pedido não gasta cota; libera após a janela", async () => {
  const w = world(); for (const p of ["p4", "p5", "p6", "p7"]) w.pass(p, "u1");
  const used = () => ((w.db.read("competition_invite_quota/u1") as Record<string, any>)?.entries || []).reduce((n: number, e: { count: number }) => n + e.count, 0);
  const available = () => w.db.collection("competition_passes").where("ownerId", "==", "u1").where("state", "==", "available").run().size;
  await createChallenge(w.db as never, ctx("u1"), { requestId: "q1", modality: "pairs", partnerId: "u3", opponentIds: ["u2", "u4"], terms: terms() }, envAt(NOW));
  assert.equal(used(), 3, "dupla × dupla convida 3 motoristas");
  const q2 = await duel(w, { requestId: "q2", opponentIds: ["u2"] }, NOW + 60_000); assert.equal(used(), 4);
  assert.equal((await duel(w, { requestId: "q2", opponentIds: ["u2"] }, NOW + 2 * 60_000)).replayed, true); assert.equal(used(), 4, "repetir o mesmo pedido não gasta a cota");
  await duel(w, { requestId: "q3", opponentIds: ["u5"] }, NOW + 3 * 60_000); assert.equal(used(), 5);
  const before = available();
  await raises(duel(w, { requestId: "q4", opponentIds: ["u2"] }, NOW + 10 * 60_000), /INVITE_LIMIT: .*limite é 5.*Tente de novo em 20 min/);
  assert.equal(w.db.collection("competitions").where("createdBy", "==", "u1").run().size, 3, "o desafio recusado não foi criado");
  assert.equal(available(), before, "e nenhum passe foi reservado"); assert.equal(used(), 5);
  // trocar um participante também é convidar um motorista
  await raises(proposeChange(w.db as never, ctx("u1"), { competitionId: q2.competitionId, replace: [{ from: "u2", to: "u4" }] }, envAt(NOW + 11 * 60_000)), /INVITE_LIMIT/);
  assert.equal(comp(w, q2.competitionId).proposal, null);
  // recusa/cancelamento NÃO devolvem a cota; só o tempo devolve
  await respondToChallenge(w.db as never, ctx("u2"), { competitionId: q2.competitionId, decision: "decline" }, envAt(NOW + 12 * 60_000));
  await raises(duel(w, { requestId: "q4", opponentIds: ["u2"] }, NOW + 13 * 60_000), /INVITE_LIMIT/);
  await duel(w, { requestId: "q4", opponentIds: ["u2"] }, NOW + 31 * 60_000);
  assert.equal(used(), 2, "após 31 minutos os convites das 12h00 e 12h01 saíram da janela: restam o das 12h03 e o novo");
});

// ───────────────────────── 4. Dupla × dupla e empresas ─────────────────────────
await test("dupla × dupla: 4 pessoas, equipes A/B; recusa de qualquer uma encerra e libera o passe", async () => {
  const w = world(); w.pass("pi3", "u3");
  const created = await createChallenge(w.db as never, ctx("u1"), { requestId: "d1", modality: "pairs", partnerId: "u3", opponentIds: ["u2", "u4"], terms: terms() }, envAt(NOW));
  const c = comp(w, created.competitionId);
  assert.deepEqual(Object.fromEntries(Object.entries(c.members).map(([k, m]: any) => [k, m.team])), { u1: "A", u3: "A", u2: "B", u4: "B" });
  await raises(createChallenge(w.db as never, ctx("u1"), { requestId: "d2", modality: "pairs", partnerId: "u3", opponentIds: ["u2"], terms: terms() }, envAt(NOW)), /exatamente 4/);
  await raises(createChallenge(w.db as never, ctx("u1"), { requestId: "d3", modality: "pairs", partnerId: "u1", opponentIds: ["u2", "u4"], terms: terms() }, envAt(NOW)), /mais de uma vez/);
  for (const uid of ["u3", "u2"]) await respondToChallenge(w.db as never, ctx(uid), { competitionId: created.competitionId, decision: "accept" }, envAt(NOW + 60_000));
  assert.equal(comp(w, created.competitionId).status, "invited");
  const out = await respondToChallenge(w.db as never, ctx("u4"), { competitionId: created.competitionId, decision: "decline" }, envAt(NOW + 90_000));
  assert.equal(out.status, "declined"); assert.equal(passState(w, c.passes.u1), "available");
});
await test("empresas: 2 a 4, um representante por empresa; gestor autoriza E o motorista aceita pessoalmente", async () => {
  const w = world();
  await raises(createChallenge(w.db as never, ctx("u1"), { requestId: "e1", modality: "companies", companyId: "A", representativeId: "u1", companies: [], terms: terms() }, envAt(NOW)), /Requer gestor|administra esta empresa|2 a 4/);
  const created = await createChallenge(w.db as never, ctx("mA"), { requestId: "e2", modality: "companies", companyId: "A", representativeId: "u1", companies: [{ companyId: "B", representativeId: "u2" }, { companyId: "C", representativeId: "u5" }], terms: terms() }, envAt(NOW));
  const id = created.competitionId, c = comp(w, id);
  assert.equal(c.modality, "companies"); assert.equal(c.companyAuth.A.status, "authorized"); assert.equal(c.companyAuth.B, undefined);
  assert.equal(c.members.u1.response, "pending", "o motorista representante aceita pessoalmente (o gestor criou, mas o motorista é outra pessoa)");
  assert.equal(comp(w, id).passes.mA, "pmA");
  for (const uid of ["u1", "u2", "u5"]) await respondToChallenge(w.db as never, ctx(uid), { competitionId: id, decision: "accept" }, envAt(NOW + 60_000));
  assert.equal(comp(w, id).status, "invited", "faltam as autorizações dos gestores de B e C");
  await raises(authorizeRepresentation(w.db as never, ctx("u2"), { competitionId: id, companyId: "B", decision: "authorize" }, envAt(NOW + 70_000)), /administra esta empresa/);
  await authorizeRepresentation(w.db as never, ctx("mB"), { competitionId: id, companyId: "B", decision: "authorize" }, envAt(NOW + 80_000)); assert.equal(comp(w, id).status, "invited");
  assert.equal((await authorizeRepresentation(w.db as never, ctx("mC"), { competitionId: id, companyId: "C", decision: "authorize" }, envAt(NOW + 90_000))).status, "confirmed");
  // gestor que recusa a representação encerra o confronto
  const w2 = world(); const other = await createChallenge(w2.db as never, ctx("mA"), { requestId: "e3", modality: "companies", companyId: "A", representativeId: "u1", companies: [{ companyId: "B", representativeId: "u2" }], terms: terms() }, envAt(NOW));
  const denied = await authorizeRepresentation(w2.db as never, ctx("mB"), { competitionId: other.competitionId, companyId: "B", decision: "deny" }, envAt(NOW + 60_000));
  assert.equal(denied.status, "declined"); assert.equal(passState(w2, "pmA"), "available");
  await raises(createChallenge(w2.db as never, ctx("mA"), { requestId: "e4", modality: "companies", companyId: "A", representativeId: "u1", companies: [{ companyId: "A", representativeId: "u3" }], terms: terms() }, envAt(NOW)), /mais de uma vez/);
});

// ───────────────────────── 5. Progresso, conferência e resultado ─────────────────────────
await test("viagem conta uma vez: do participante, no período, simulador e condições certos; repetir o gatilho não duplica", async () => {
  const w = world(); const id = await liveDuel(w);
  const good = putTrip(w, "t1");
  assert.equal(await applyTripWrite(w.db as never, envAt(NOW + 4 * HOUR), "t1", good), 1);
  assert.equal(await applyTripWrite(w.db as never, envAt(NOW + 4 * HOUR), "t1", good), 0, "o mesmo evento de novo não soma");
  assert.equal(progressOf(w.db.read(`competition_progress/${id}`)).u1.valid, 1);
  const ignored: [string, Record<string, unknown>][] = [["t-outro-motorista", { driverId: "u5", companyId: "C" }], ["t-antes", { completedAt: NOW + HOUR }], ["t-depois", { completedAt: NOW + 27 * HOUR }], ["t-sim", { simulatorId: "sim2" }], ["t-sem-horario", { completedAt: undefined }]];
  for (const [tid, over] of ignored) { const data = putTrip(w, tid, over); await applyTripWrite(w.db as never, envAt(NOW + 4 * HOUR), tid, data); }
  assert.equal(progressOf(w.db.read(`competition_progress/${id}`)).u1.valid, 1);
  assert.equal(w.db.collection("competition_trip_ledger").where("competitionId", "==", id).run().size, 1, "um documento de livro por viagem");
});
await test("Modo PRO obrigatório: Print e lançamento manual NÃO contam (nem como \"aguardando\"); automação do Android e telemetria do Windows contam; o registro guarda o detalhe da viagem", async () => {
  const w = world(); const id = await liveDuel(w);
  const run = async (tid: string, over: Record<string, unknown>, at = NOW + 4 * HOUR) => applyTripWrite(w.db as never, envAt(at), tid, putTrip(w, tid, over));
  const row = () => (w.db.read(`competition_progress/${id}`) as Record<string, any> | undefined)?.members?.u1 as Record<string, any> | undefined;
  const none = { simpleAutomation: undefined, receiptEventKey: undefined };
  assert.equal(await run("print", { ...none, gtoEntryMode: "print", imageHash: "h1", storageReceiptKey: "receipts/u1/h1" }), 0, "viagem por Print não conta");
  assert.equal(await run("print-pro", { gtoEntryMode: "print" }), 0, "Print não vira PRO nem com as marcas da automação");
  assert.equal(await run("print-img", { imageHash: "h2" }), 0, "prova por imagem");
  assert.equal(await run("manual", none), 0, "lançamento manual");
  assert.equal(await run("sem-recibo", { receiptEventKey: undefined }), 0, "validada sem a marca gravada pelo servidor");
  assert.equal(await run("print-esperando", { ...none, gtoEntryMode: "print", status: "server_received", serverValidatedAt: null }), 0);
  assert.equal(row(), undefined, "nada do Print ou do manual chega ao progresso (nem como aguardando conferência)");
  assert.equal(await run("win", { ...none, telemetryEvidenceVersion: 1, automationSource: "SCS_TELEMETRY_V1", scsTelemetry: { km: 12 }, receiptEventKey: "ev_w", origem: "Paris", destino: "Lyon" }, NOW + 5 * HOUR), 1, "telemetria do Windows (Modo PRO)");
  assert.equal(await run("pro", {}, NOW + 6 * HOUR), 1, "automação do Android (Modo PRO)");
  assert.equal(progressOf(w.db.read(`competition_progress/${id}`)).u1.valid, 2);
  const trips = row()!.trips as Record<string, any>[];
  assert.deepEqual(trips.map(t => t.tripId), ["win", "pro"], "em ordem de horário");
  assert.deepEqual([trips[1].origin, trips[1].destination, trips[1].km, trips[1].vehicleName, trips[1].plate, trips[1].atMs], ["Hamburgo", "Berlim", 289.4, "Volvo FH", "NV-1234", NOW + 3 * HOUR]);
  assert.ok(!("valor" in trips[1]) && !("receiptEventKey" in trips[1]), "o detalhe não leva dinheiro nem chaves internas");
  assert.equal((await syncProgress(w.db as never, envAt(NOW + 7 * HOUR), id)).added, 0, "a varredura também ignora Print e manual");
  // o servidor deixa de reconhecer a viagem como PRO (marca removida): a contagem recua enquanto está ao vivo e o detalhe some
  await applyTripWrite(w.db as never, envAt(NOW + 8 * HOUR), "pro", putTrip(w, "pro", { simpleAutomation: undefined, receiptEventKey: undefined }));
  assert.equal(progressOf(w.db.read(`competition_progress/${id}`)).u1.valid, 1); assert.deepEqual((row()!.trips as Record<string, any>[]).map(t => t.tripId), ["win"]);
});
await test("regulamento: modelos permitidos, regra de reboque e veículo registrado", async () => {
  const w = world(); const id = await liveDuel(w, { terms: terms({ vehicles: { mode: "models", models: ["Caminhão vA1", "Caminhão vB1"] }, transport: { cargoType: "", notes: "", trailerRule: "required" } }) });
  const run = async (tid: string, over: Record<string, unknown>) => applyTripWrite(w.db as never, envAt(NOW + 4 * HOUR), tid, putTrip(w, tid, over));
  assert.equal(await run("a", { trailerId: "tr1" }), 1);
  assert.equal(await run("b", {}), 0, "reboque obrigatório");
  assert.equal(await run("c", { trailerId: "tr1", vehicleId: "vA2" }), 0, "viagem com outro veículo que não o registrado");
  assert.equal(await run("d", { trailerId: "tr1", vehicleId: undefined }), 1, "viagem sem veículo gravado não dá para conferir e conta");
  assert.equal(progressOf(w.db.read(`competition_progress/${id}`)).u1.valid, 2);
});
// ───────────────────────── 5b. Corrida, Faturamento, teto de valor e horário de captura ─────────────────────────
await test("horário da viagem: vale o da CAPTURA no aparelho (até 2 h antes do registro); depois do registro ou muito antes vale o do servidor", async () => {
  const server = NOW + 5 * HOUR;
  assert.equal(eventTimeMs(server, server - 90 * 60_000), server - 90 * 60_000, "enviada depois, sem internet: vale a hora em que foi feita");
  assert.equal(eventTimeMs(server, server - 3 * HOUR), server, "mais de 2 h antes não vale (ninguém volta no tempo)");
  assert.equal(eventTimeMs(server, server + 5 * 60_000), server, "captura depois do registro é relógio errado");
  assert.equal(eventTimeMs(server, server + 30_000), server + 30_000, "pequena diferença de relógio é tolerada");
  assert.equal(eventTimeMs(null, server, 42), 42, "sem horário do servidor usa os de reserva"); assert.equal(eventTimeMs(null, null), null);
  // e a viagem entra no período pelo horário da captura
  const w = world(); const id = await liveDuel(w);
  const late = putTrip(w, "cap1", { completedAt: NOW + 2 * HOUR + 30 * 60_000 - 1 });   // servidor ainda fora do período? não: dentro; o importante é o teste por porta abaixo
  assert.ok(late);
  const wired: Ports = { ...ports, tripEventMs: t => eventTimeMs(typeof t.completedAt === "number" ? t.completedAt : null, typeof t.completedAtLocal === "number" ? t.completedAtLocal : null) };
  const sent = putTrip(w, "cap2", { completedAt: NOW + 2 * HOUR + 20 * 60_000, completedAtLocal: NOW + 2 * HOUR - 30 * 60_000 });   // feita ANTES da largada, enviada depois
  assert.equal(await applyTripWrite(w.db as never, { now: NOW + 3 * HOUR, stamp: NOW + 3 * HOUR, ports: wired }, "cap2", sent), 0, "feita antes da largada não conta, mesmo enviada depois");
  const ok = putTrip(w, "cap3", { completedAt: NOW + 3 * HOUR + 10 * 60_000, completedAtLocal: NOW + 2 * HOUR + 40 * 60_000 });
  assert.equal(await applyTripWrite(w.db as never, { now: NOW + 3 * HOUR + 20 * 60_000, stamp: NOW + 3 * HOUR + 20 * 60_000, ports: wired }, "cap3", ok), 1);
  assert.equal(progressOf(w.db.read(`competition_progress/${id}`)).u1.times[0], NOW + 2 * HOUR + 40 * 60_000, "a corrida guarda a hora da captura");
});
await test("Faturamento: soma o valor das viagens que contam; o teto bloqueia a viagem acima dele; o total é de cada participante", async () => {
  const w = world(); const id = await liveDuel(w, { terms: terms({ mode: "revenue", valueCapCents: 500_000 }) });
  assert.deepEqual([comp(w, id).terms.mode, comp(w, id).terms.tripGoal, comp(w, id).terms.valueCapCents], ["revenue", 0, 500_000]);
  const give = (tid: string, uid: string, cents: number | undefined, at = NOW + 4 * HOUR) => applyTripWrite(w.db as never, envAt(at), tid, putTrip(w, tid, { driverId: uid, companyId: uid === "u1" ? "A" : "B", vehicleId: uid === "u1" ? "vA1" : "vB1", valorCents: cents }));
  assert.equal(await give("r1", "u1", 120_000), 1); assert.equal(await give("r2", "u1", 80_000), 1); assert.equal(await give("r3", "u2", 150_000), 1);
  assert.equal(await give("r4", "u2", 500_001), 0, "acima do teto não conta"); assert.equal(await give("r5", "u2", 500_000), 1, "no teto conta");
  assert.equal(await give("r6", "u1", undefined), 0, "sem valor lido não conta no faturamento");
  const progress = progressOf(w.db.read(`competition_progress/${id}`));
  assert.deepEqual([progress.u1.valid, progress.u1.valueCents, progress.u2.valid, progress.u2.valueCents], [2, 200_000, 2, 650_000]);
  assert.deepEqual(standingOf(comp(w, id), progress).map(e => [e.id, e.valueCents, e.outcome]), [["u2", 650_000, "win"], ["u1", 200_000, "loss"]], "u2 vence com MENOS viagens iguais mas mais faturamento");
  // viagem cancelada devolve o valor
  await applyTripWrite(w.db as never, envAt(NOW + 5 * HOUR), "r3", putTrip(w, "r3", { driverId: "u2", companyId: "B", vehicleId: "vB1", valorCents: 150_000, cancelado: true }));
  assert.equal(progressOf(w.db.read(`competition_progress/${id}`)).u2.valueCents, 500_000, "o cancelamento tira o valor do total");
});
await test("Corrida: vence quem chega primeiro às N viagens; o resultado guarda a ordem de chegada", async () => {
  const w = world(); const id = await liveDuel(w, { terms: terms({ mode: "race", tripGoal: 2 }) });
  const give = (tid: string, uid: string, at: number) => applyTripWrite(w.db as never, envAt(at + 60_000), tid, putTrip(w, tid, { driverId: uid, companyId: uid === "u1" ? "A" : "B", vehicleId: uid === "u1" ? "vA1" : "vB1", completedAt: at }));
  await give("k1", "u2", NOW + 3 * HOUR); await give("k2", "u1", NOW + 4 * HOUR); await give("k3", "u1", NOW + 5 * HOUR); await give("k4", "u2", NOW + 6 * HOUR);
  const progress = progressOf(w.db.read(`competition_progress/${id}`));
  assert.deepEqual(progress.u1.times, [NOW + 4 * HOUR, NOW + 5 * HOUR]); assert.deepEqual(progress.u2.times, [NOW + 3 * HOUR, NOW + 6 * HOUR]);
  const end = NOW + 26 * HOUR, closed = await closeCompetition(w.db as never, envAt(end + 60_000), id);
  assert.equal(closed.status, "preliminary"); const standing = comp(w, id).result.standing;
  assert.deepEqual(standing.map((e: any) => [e.id, e.position, e.outcome, e.finishedAtMs]), [["u1", 1, "win", NOW + 5 * HOUR], ["u2", 2, "loss", NOW + 6 * HOUR]], "u1 chegou às 2 viagens antes de u2, embora u2 tenha feito a primeira antes");
});
await test("condições novas só entram com aceite de todos: remarcar para outro modo/teto é uma proposta", async () => {
  const w = world(); const created = await duel(w); const id = created.competitionId;
  const proposed = await proposeChange(w.db as never, ctx("u1"), { competitionId: id, terms: terms({ mode: "revenue", valueCapCents: 250_000 }) }, envAt(NOW + 60_000));
  assert.ok(proposed.proposalId); assert.deepEqual(comp(w, id).proposal.aspects, ["condições"]); assert.equal(comp(w, id).terms.mode ?? "trips", "trips", "nada muda até todos aceitarem");
  await respondToProposal(w.db as never, ctx("u2"), { competitionId: id, decision: "accept" }, envAt(NOW + 120_000));
  assert.deepEqual([comp(w, id).terms.mode, comp(w, id).terms.valueCapCents], ["revenue", 250_000]);
});
await test("registro aguardando conferência aparece à parte e vira válido quando o servidor valida; cancelada recua", async () => {
  const w = world(); const id = await liveDuel(w);
  await applyTripWrite(w.db as never, envAt(NOW + 4 * HOUR), "p1", putTrip(w, "p1", { status: "server_received", serverValidatedAt: null }));
  let row = progressOf(w.db.read(`competition_progress/${id}`)).u1; assert.deepEqual([row.valid, row.awaiting], [0, 1]);
  await applyTripWrite(w.db as never, envAt(NOW + 5 * HOUR), "p1", putTrip(w, "p1"));
  row = progressOf(w.db.read(`competition_progress/${id}`)).u1; assert.deepEqual([row.valid, row.awaiting], [1, 0]);
  await applyTripWrite(w.db as never, envAt(NOW + 6 * HOUR), "p1", putTrip(w, "p1", { cancelado: true }));
  row = progressOf(w.db.read(`competition_progress/${id}`)).u1; assert.deepEqual([row.valid, row.awaiting], [0, 0], "viagem que deixou de valer recua enquanto está ao vivo");
});
await test("varredura completa conta o que o gatilho não viu e é idempotente", async () => {
  const w = world(); const id = await liveDuel(w);
  putTrip(w, "s1"); putTrip(w, "s2", { completedAt: NOW + 5 * HOUR }); putTrip(w, "s3", { driverId: "u2", companyId: "B", vehicleId: "vB1" });
  const first = await syncProgress(w.db as never, envAt(NOW + 6 * HOUR), id); assert.equal(first.added, 3);
  const again = await syncProgress(w.db as never, envAt(NOW + 7 * HOUR), id); assert.equal(again.added, 0);
  const p = progressOf(w.db.read(`competition_progress/${id}`)); assert.deepEqual([p.u1.valid, p.u2.valid], [2, 1]);
});
await test("encerrar: espera a conferência (até 6 h); resultado preliminar usa a MESMA fonte do progresso; vitória por maior número", async () => {
  const w = world(); const id = await liveDuel(w); const end = NOW + 26 * HOUR;
  for (const [tid, uid] of [["w1", "u1"], ["w2", "u1"], ["w3", "u2"]] as const) { const company = uid === "u1" ? "A" : "B"; await applyTripWrite(w.db as never, envAt(NOW + 5 * HOUR), tid, putTrip(w, tid, { driverId: uid, companyId: company, vehicleId: uid === "u1" ? "vA1" : "vB1", completedAt: NOW + 6 * HOUR })); }
  putTrip(w, "wait", { status: "server_received", serverValidatedAt: null, completedAt: NOW + 7 * HOUR });
  assert.equal((await closeCompetition(w.db as never, envAt(end - 1), id)).status, "live", "ainda não terminou");
  assert.equal((await closeCompetition(w.db as never, envAt(end + 60_000), id)).status, "live", "um registro em conferência segura o resultado");
  assert.equal(progressOf(w.db.read(`competition_progress/${id}`)).u1.awaiting, 1);
  assert.equal((await closeCompetition(w.db as never, envAt(end + CONFERENCE_GRACE_MS + 1), id)).status, "preliminary");
  const c = comp(w, id), result = c.result;
  assert.equal(c.status, "preliminary"); assert.equal(result.status, "preliminary"); assert.equal(result.contestUntilMs - result.publishedAtMs, 24 * HOUR);
  assert.deepEqual(result.standing.map((s: any) => [s.id, s.valid, s.position, s.outcome]), [["u1", 2, 1, "win"], ["u2", 1, 2, "loss"]]);
  assert.deepEqual(result.standing, standingOf(c, progressOf(w.db.read(`competition_progress/${id}`))), "classificação do resultado == classificação calculada do progresso");
  assert.deepEqual(c.resultByUid, { u1: "win", u2: "loss" });
  assert.equal((await closeCompetition(w.db as never, envAt(end + CONFERENCE_GRACE_MS + 2), id)).status, "preliminary", "encerrar de novo não republica");
  // a estatística do perfil só entra na homologação
  assert.equal((w.db.read("competition_profiles/driver_u1") as any), undefined);
});
await test("empate fica registrado como empate (e 0 x 0 também)", async () => {
  const w = world(); const id = await liveDuel(w);
  for (const [tid, uid, company, veh] of [["e1", "u1", "A", "vA1"], ["e2", "u2", "B", "vB1"]] as const) await applyTripWrite(w.db as never, envAt(NOW + 5 * HOUR), tid, putTrip(w, tid, { driverId: uid, companyId: company, vehicleId: veh, completedAt: NOW + 6 * HOUR }));
  await closeCompetition(w.db as never, envAt(NOW + 26 * HOUR + 1), id);
  const result = comp(w, id).result; assert.equal(result.tie, true); assert.deepEqual(result.winnerIds, []); assert.deepEqual(result.standing.map((s: any) => s.outcome), ["draw", "draw"]);
  const w2 = world(); const id2 = await liveDuel(w2); await closeCompetition(w2.db as never, envAt(NOW + 26 * HOUR + 1), id2);
  assert.deepEqual(comp(w2, id2).result.standing.map((s: any) => s.outcome), ["draw", "draw"]);
});
await test("dupla: contribuição individual e total coletivo; vence a dupla com mais viagens válidas", async () => {
  const w = world(); w.pass("pi3", "u3"); w.pass("pi4", "u4");
  const created = await createChallenge(w.db as never, ctx("u1"), { requestId: "dp", modality: "pairs", partnerId: "u3", opponentIds: ["u2", "u4"], terms: terms() }, envAt(NOW)); const id = created.competitionId;
  for (const uid of ["u3", "u2", "u4"]) await respondToChallenge(w.db as never, ctx(uid), { competitionId: id, decision: "accept" }, envAt(NOW + 60_000));
  for (const [uid, veh] of [["u1", "vA1"], ["u3", "vA2"], ["u2", "vB1"], ["u4", "vB1"]] as const) await confirmPresence(w.db as never, ctx(uid), { competitionId: id, vehicleId: veh }, envAt(NOW + 70_000));
  await advanceCompetition(w.db as never, id, envAt(NOW + 2 * HOUR)); assert.equal(comp(w, id).status, "live");
  const give = async (tid: string, uid: string, company: string, veh: string) => applyTripWrite(w.db as never, envAt(NOW + 5 * HOUR), tid, putTrip(w, tid, { driverId: uid, companyId: company, vehicleId: veh, completedAt: NOW + 6 * HOUR }));
  await give("a1", "u1", "A", "vA1"); await give("a2", "u1", "A", "vA1"); await give("a3", "u3", "A", "vA2"); await give("b1", "u2", "B", "vB1");
  await closeCompetition(w.db as never, envAt(NOW + 26 * HOUR + 1), id);
  const standing = comp(w, id).result.standing;
  assert.deepEqual(standing.map((s: any) => [s.id, s.valid, s.outcome]), [["team_A", 3, "win"], ["team_B", 1, "loss"]]);
  assert.deepEqual(standing[0].contributions.map((c: any) => [c.uid, c.valid]), [["u1", 2], ["u3", 1]]);
  assert.deepEqual(comp(w, id).resultByUid, { u1: "win", u3: "win", u2: "loss", u4: "loss" });
});

// ───────────────────────── 6. Contestação e homologação ─────────────────────────
async function preliminaryDuel(w: ReturnType<typeof world>) {
  const id = await liveDuel(w); await applyTripWrite(w.db as never, envAt(NOW + 5 * HOUR), "h1", putTrip(w, "h1", { completedAt: NOW + 6 * HOUR }));
  await closeCompetition(w.db as never, envAt(NOW + 26 * HOUR + 1), id); return id;
}
await test("contestação: só participante, só em 24 h, com motivo; um pedido aberto por pessoa", async () => {
  const w = world(); const id = await preliminaryDuel(w); const at = NOW + 27 * HOUR;
  await raises(contestResult(w.db as never, ctx("u5"), { competitionId: id, reason: "não participei mas contesto" }, envAt(at)), /Só participantes/);
  await raises(contestResult(w.db as never, ctx("u2"), { competitionId: id, reason: "curto" }, envAt(at)), /pelo menos 10/);
  await contestResult(w.db as never, ctx("u2"), { competitionId: id, reason: "Faltou contar uma viagem minha" }, envAt(at));
  assert.equal((await contestResult(w.db as never, ctx("u2"), { competitionId: id, reason: "Faltou contar uma viagem minha" }, envAt(at + 1))).replayed, true);
  assert.equal(comp(w, id).result.contests.length, 1);
  await raises(contestResult(w.db as never, ctx("u1"), { competitionId: id, reason: "Contestando fora do prazo" }, envAt(NOW + 26 * HOUR + 1 + 24 * HOUR)), /24 horas/);
});
await test("homologação: sem conflito de interesse, só após a janela e sem contestação aberta; estatísticas entram UMA vez", async () => {
  const w = world(); const id = await preliminaryDuel(w); const inWindow = NOW + 27 * HOUR, after = NOW + 26 * HOUR + 2 + 24 * HOUR;
  await raises(homologate(w.db as never, ctx("org", true), { competitionId: id }, envAt(inWindow)), /24 horas/);
  await contestResult(w.db as never, ctx("u2"), { competitionId: id, reason: "Faltou contar uma viagem minha" }, envAt(inWindow));
  assert.equal(await moveToReview(w.db as never, envAt(after), id), true); assert.equal(comp(w, id).status, "review");
  await raises(homologate(w.db as never, ctx("org", true), { competitionId: id }, envAt(after)), /contestações abertas/);
  const contestId = comp(w, id).result.contests[0].id;
  await raises(resolveContest(w.db as never, ctx("u1"), { competitionId: id, contestId, decision: "dismiss" }, envAt(after)), /Só a organização/);
  await raises(resolveContest(w.db as never, ctx("orgB", true), { competitionId: id, contestId, decision: "dismiss" }, envAt(after)), /ligado a uma empresa participante/);
  await resolveContest(w.db as never, ctx("org", true), { competitionId: id, contestId, decision: "dismiss", note: "Conferido" }, envAt(after));
  await raises(homologate(w.db as never, ctx("u1"), { competitionId: id }, envAt(after)), /Só a organização/);
  await raises(homologate(w.db as never, ctx("orgB", true), { competitionId: id }, envAt(after)), /ligado a uma empresa participante/);
  await homologate(w.db as never, ctx("org", true), { competitionId: id }, envAt(after));
  const c = comp(w, id); assert.equal(c.status, "completed"); assert.equal(c.result.status, "final"); assert.equal(c.result.homologatedBy, "org");
  const winner = w.db.read("competition_profiles/driver_u1") as any, loser = w.db.read("competition_profiles/driver_u2") as any;
  assert.deepEqual([winner.stats.completed, winner.stats.wins, winner.stats.losses, winner.stats.draws], [1, 1, 0, 0]); assert.deepEqual([loser.stats.completed, loser.stats.wins, loser.stats.losses], [1, 0, 1]);
  assert.equal((await homologate(w.db as never, ctx("org", true), { competitionId: id }, envAt(after + 1))).replayed, true);
  assert.equal((w.db.read("competition_profiles/driver_u1") as any).stats.completed, 1, "homologar de novo não conta duas vezes");
  const profile = await getCompetitiveProfile(w.db as never, ctx("u2"), { kind: "driver", id: "u1" }, envAt(after));
  assert.equal(profile.debut, false); assert.equal(profile.stats.wins, 1); assert.equal(profile.recent.length, 1); assert.equal(profile.recent[0].outcome, "win");
});
await test("refazer a apuração a partir de uma contestação publica novo preliminar com nova janela de 24 h", async () => {
  const w = world(); const id = await preliminaryDuel(w); const at = NOW + 27 * HOUR;
  await contestResult(w.db as never, ctx("u2"), { competitionId: id, reason: "Faltou contar uma viagem minha" }, envAt(at));
  const contestId = comp(w, id).result.contests[0].id;
  await resolveContest(w.db as never, ctx("org", true), { competitionId: id, contestId, decision: "recompute" }, envAt(at + HOUR));
  const c = comp(w, id); assert.equal(c.status, "preliminary"); assert.equal(c.result.contestUntilMs, at + HOUR + 24 * HOUR); assert.equal(c.result.contests[0].status, "resolved");
});

// ───────────────────────── 7. Eventos oficiais ─────────────────────────
const eventInput = (over: Record<string, unknown> = {}) => ({ requestId: "ev1", title: "Maratona NVU", capacity: 5, mode: "fee", simulatorId: "sim1", terms: terms({ startsAtMs: NOW + 3 * HOUR }), ...over });
const prize = (over: Record<string, unknown> = {}) => ({ totalCents: 100_000, shares: [60, 30, 10], sponsorName: "Patrocinador X", funded: true, fundingRef: "COMPROVANTE-123", ...over });
await test("só a organização global cria, edita e publica eventos (admin de empresa NÃO basta); 5 ou 10 vagas", async () => {
  const w = world();
  await raises(saveOfficialEvent(w.db as never, ctx("mA"), eventInput(), envAt(NOW)), /Só a organização/);
  await raises(saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ capacity: 7 }), envAt(NOW)), /5 ou 10/);
  await raises(saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ mode: "sponsored", prize: undefined }), envAt(NOW)), /valor do prêmio/);
  const saved = await saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ capacity: 10 }), envAt(NOW)); assert.equal(comp(w, saved.eventId).status, "draft"); assert.equal(comp(w, saved.eventId).event.prize, null, "evento com taxa nunca tem prêmio em dinheiro");
  await raises(publishOfficialEvent(w.db as never, ctx("mA"), { eventId: saved.eventId }, envAt(NOW)), /Só a organização/);
  // em ambiente de TESTES, sem preço definido, o evento com taxa usa o preço simulado (nenhum dinheiro real)
  assert.equal((await publishOfficialEvent(w.db as never, ctx("org", true), { eventId: saved.eventId }, envAt(NOW))).replayed, false);
  assert.equal(comp(w, saved.eventId).status, "invited"); assert.equal(comp(w, saved.eventId).event.feeCents, 1000, "preço de teste simulado");
  await saveCompetitionSettings(w.db as never, ctx("org", true), { passPriceCents: 1500 }, envAt(NOW));
  const second = await saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ capacity: 5, requestId: "ev-2" }), envAt(NOW)); await publishOfficialEvent(w.db as never, ctx("org", true), { eventId: second.eventId }, envAt(NOW));
  assert.equal(comp(w, second.eventId).event.feeCents, 1500, "o preço definido pela organização vale");
  await raises(saveCompetitionSettings(w.db as never, ctx("mA"), { passPriceCents: 1 }, envAt(NOW)), /Só a organização/);
});
await test("evento pelo Painel Sênior: cartaz, título, descrição, data, horário e DURAÇÃO (o fim é calculado); cartaz só do armazenamento do app", async () => {
  const w = world(), poster = "https://firebasestorage.googleapis.com/v0/b/vtc-frota-log.firebasestorage.app/o/arena-posters%2Forg%2F1700000000_cartaz.jpg?alt=media&token=abc-123";
  const start = NOW + 5 * HOUR;
  const saved = await saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ title: "Rota Sul", description: "Prova de resistência", durationMinutes: 150, posterUrl: poster, terms: terms({ startsAtMs: start, endsAtMs: undefined }) }), envAt(NOW));
  const c = comp(w, saved.eventId); assert.equal(c.terms.startsAtMs, start); assert.equal(c.terms.endsAtMs, start + 150 * 60_000, "início + duração"); assert.equal(c.endsAtMs, c.terms.endsAtMs);
  assert.equal(c.event.posterUrl, poster); assert.equal(c.event.description, "Prova de resistência");
  // editar sem mexer no cartaz mantém o cartaz; vazio remove
  await saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ eventId: saved.eventId, title: "Rota Sul 2", durationMinutes: 120, terms: terms({ startsAtMs: start, endsAtMs: undefined }) }), envAt(NOW));
  assert.equal(comp(w, saved.eventId).event.posterUrl, poster, "sem posterUrl no pedido: o cartaz continua"); assert.equal(comp(w, saved.eventId).terms.endsAtMs, start + 120 * 60_000);
  await saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ eventId: saved.eventId, posterUrl: "", durationMinutes: 120, terms: terms({ startsAtMs: start, endsAtMs: undefined }) }), envAt(NOW)); assert.equal(comp(w, saved.eventId).event.posterUrl, "");
  for (const bad of ["https://evil.example.com/o/arena-posters%2Fx.jpg?alt=media", "http://firebasestorage.googleapis.com/v0/b/b/o/arena-posters%2Fx.jpg?alt=media", "https://firebasestorage.googleapis.com/v0/b/b/o/profile-photos%2Fx.jpg?alt=media", "javascript:alert(1)"])
    await raises(saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ posterUrl: bad, durationMinutes: 120, terms: terms({ startsAtMs: start, endsAtMs: undefined }) }), envAt(NOW)), /cartaz precisa ser/);
  await raises(saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ durationMinutes: 30, terms: terms({ startsAtMs: start, endsAtMs: undefined }) }), envAt(NOW)), /entre 1 hora e 30 dias/);
  await raises(saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ durationMinutes: 60 * 24 * 31, terms: terms({ startsAtMs: start, endsAtMs: undefined }) }), envAt(NOW)), /entre 1 hora e 30 dias/);
  await raises(saveOfficialEvent(w.db as never, ctx("mA"), eventInput({ posterUrl: poster, durationMinutes: 120, terms: terms({ startsAtMs: start, endsAtMs: undefined }) }), envAt(NOW)), /Só a organização/);
});
await test("evento patrocinado: só publica com prêmio financiado; inscrição NÃO exige passe; com taxa reserva um passe por participante", async () => {
  const w = world();
  const unfunded = await saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ requestId: "s0", mode: "sponsored", prize: prize({ funded: false, fundingRef: "" }) }), envAt(NOW));
  await raises(publishOfficialEvent(w.db as never, ctx("org", true), { eventId: unfunded.eventId }, envAt(NOW)), /já financiado/);
  const sponsored = await saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ requestId: "s1", mode: "sponsored", prize: prize() }), envAt(NOW)); await publishOfficialEvent(w.db as never, ctx("org", true), { eventId: sponsored.eventId }, envAt(NOW));
  const joined = await joinEvent(w.db as never, ctx("u3"), { competitionId: sponsored.eventId }, envAt(NOW + 60_000)); assert.equal(joined.status, "invited");
  assert.deepEqual(comp(w, sponsored.eventId).passes, {}, "evento patrocinado não consome nem reserva passe");
  await saveCompetitionSettings(w.db as never, ctx("org", true), { passPriceCents: 1500 }, envAt(NOW));
  const fee = await saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ requestId: "f1" }), envAt(NOW)); await publishOfficialEvent(w.db as never, ctx("org", true), { eventId: fee.eventId }, envAt(NOW));
  await raises(joinEvent(w.db as never, ctx("u4"), { competitionId: fee.eventId }, envAt(NOW + 60_000)), /PASS_REQUIRED/);
  await joinEvent(w.db as never, ctx("u2"), { competitionId: fee.eventId }, envAt(NOW + 60_000)); assert.equal(passState(w, "p3"), "reserved"); assert.equal(comp(w, fee.eventId).passes.u2, "p3");
  assert.equal((await joinEvent(w.db as never, ctx("u2"), { competitionId: fee.eventId }, envAt(NOW + 70_000))).replayed, true);
  await leaveEvent(w.db as never, ctx("u2"), { competitionId: fee.eventId }, envAt(NOW + 80_000)); assert.equal(passState(w, "p3"), "available"); assert.deepEqual(comp(w, fee.eventId).participantIds, []);
  await raises(joinEvent(w.db as never, ctx("u6"), { competitionId: fee.eventId }, envAt(NOW + 60_000)), /simulador da sua empresa/);
});
await test("evento completo confirma, começa com as vagas preenchidas, consome os passes e o prêmio patrocinado vai para a carteira (pendente → disponível)", async () => {
  const w = world(); const ids = ["u1", "u2", "u3", "u4", "u5"], companyOf: Record<string, string> = { u1: "A", u2: "B", u3: "A", u4: "B", u5: "C" }, vehOf: Record<string, string> = { A: "vA1", B: "vB1", C: "vC1" };
  const sponsored = await saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ requestId: "sp", mode: "sponsored", prize: prize({ shares: [60, 30, 10] }) }), envAt(NOW)); const id = sponsored.eventId;
  await publishOfficialEvent(w.db as never, ctx("org", true), { eventId: id }, envAt(NOW));
  for (const uid of ids.slice(0, 4)) await joinEvent(w.db as never, ctx(uid), { competitionId: id }, envAt(NOW + 60_000));
  assert.equal(comp(w, id).status, "invited"); await joinEvent(w.db as never, ctx("u5"), { competitionId: id }, envAt(NOW + 70_000)); assert.equal(comp(w, id).status, "confirmed");
  await raises(joinEvent(w.db as never, ctx("mA"), { competitionId: id }, envAt(NOW + 80_000)), /não estão abertas/);
  for (const uid of ids) await confirmPresence(w.db as never, ctx(uid), { competitionId: id, vehicleId: vehOf[companyOf[uid]] }, envAt(NOW + 90_000));
  await advanceCompetition(w.db as never, id, envAt(NOW + 3 * HOUR)); assert.equal(comp(w, id).status, "live");
  const give = (tid: string, uid: string) => applyTripWrite(w.db as never, envAt(NOW + 6 * HOUR), tid, putTrip(w, tid, { driverId: uid, companyId: companyOf[uid], vehicleId: vehOf[companyOf[uid]], completedAt: NOW + 7 * HOUR }));
  for (const [tid, uid] of [["x1", "u1"], ["x2", "u1"], ["x3", "u1"], ["x4", "u2"], ["x5", "u2"], ["x6", "u3"]] as const) await give(tid, uid);
  await closeCompetition(w.db as never, envAt(NOW + 26 * HOUR + 1), id);
  const wallet = (uid: string) => w.db.read(`competition_wallet_entries/${id}__${uid}`) as any;
  assert.deepEqual([wallet("u1").amountCents, wallet("u2").amountCents, wallet("u3").amountCents], [60_000, 30_000, 10_000]); assert.equal(wallet("u4"), undefined); assert.equal(wallet("u1").state, "pending");
  const after = NOW + 26 * HOUR + 2 + 24 * HOUR; await homologate(w.db as never, ctx("org", true), { competitionId: id }, envAt(after));
  assert.deepEqual(["u1", "u2", "u3"].map(u => wallet(u).state), ["available", "available", "available"]);
});
await test("dinheiro: prêmio só em evento patrocinado financiado; taxa e desafio nunca geram prêmio; empate divide sem perder centavos", async () => {
  const w = world(); await saveCompetitionSettings(w.db as never, ctx("org", true), { passPriceCents: 1500 }, envAt(NOW));
  const fee = await saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ requestId: "ff" }), envAt(NOW)); await publishOfficialEvent(w.db as never, ctx("org", true), { eventId: fee.eventId }, envAt(NOW));
  assert.equal(comp(w, fee.eventId).event.prize, null);
  const id = await liveDuel(w); await closeCompetition(w.db as never, envAt(NOW + 26 * HOUR + 1), id);
  assert.equal(w.db.collection("competition_wallet_entries").where("competitionId", "==", id).run().size, 0, "desafio não tem prêmio");
  const { splitPrize } = await import("../functions/src/competitionPolicy.ts");
  const split = splitPrize({ totalCents: 100_001, shares: [60, 30, 10] }, [{ id: "a", position: 1 }, { id: "b", position: 1 }, { id: "c", position: 3 }]);
  assert.equal(Object.values(split).reduce((s, v) => s + v, 0), 100_001, "a soma distribuída é sempre o total"); assert.ok(Math.abs(split.a - split.b) <= 1);
});

// ───────────────────────── 8. Passes: compra, crédito, reembolso ─────────────────────────
await test("faixas do passe: Econômico R$ 10, Mediano R$ 15, Lucrativo R$ 20 (sem configurar preço); a faixa vai ao pedido e aos passes; faixa inválida é recusada; sem faixa vale o preço único (apps antigos)", async () => {
  const w = world(), want = { economico: 1000, mediano: 1500, lucrativo: 2000 } as const;
  for (const [tierId, cents] of Object.entries(want)) {
    const order = await createPassOrder(w.db as never, ctx("u3"), { requestId: `t-${tierId}`, quantity: 2, tierId }, envAt(NOW));
    const doc = w.db.read(`competition_pass_orders/${order.orderId}`) as any; assert.deepEqual([doc.tierId, doc.unitCents, doc.totalCents, order.totalCents], [tierId, cents, cents * 2, cents * 2]);
    await confirmSandboxPassOrder(w.db as never, ctx("u3"), { orderId: order.orderId }, envAt(NOW));
    const passes = w.db.collection("competition_passes").where("orderId", "==", order.orderId).run(); assert.equal(passes.size, 2); passes.docs.forEach((row: any) => assert.equal(row.get("tierId"), tierId, "o passe guarda a faixa"));
  }
  await raises(createPassOrder(w.db as never, ctx("u3"), { requestId: "t-bad", quantity: 1, tierId: "vip" }, envAt(NOW)), /faixa de passe válida/);
  const legacy = await createPassOrder(w.db as never, ctx("u3"), { requestId: "t-old", quantity: 1 }, envAt(NOW)); assert.equal((w.db.read(`competition_pass_orders/${legacy.orderId}`) as any).tierId, "", "pedido sem faixa (app antigo) segue o preço único");
  // evento com taxa publica sem preço único configurado (a taxa informada é a da faixa mais baixa)
  const fee = await saveOfficialEvent(w.db as never, ctx("org", true), eventInput({ requestId: "tier-ev" }), envAt(NOW)); await publishOfficialEvent(w.db as never, ctx("org", true), { eventId: fee.eventId }, envAt(NOW));
  assert.equal(comp(w, fee.eventId).event.feeCents, 1000);
});
await test("compra: preço de teste enquanto a organização não define; crédito só após confirmação (do comprador, no teste); confirmar duas vezes não duplica passes", async () => {
  const w = world();
  const sandbox = await createPassOrder(w.db as never, ctx("u3"), { requestId: "o0", quantity: 1 }, envAt(NOW)); assert.equal(sandbox.environment, "test"); assert.deepEqual([(w.db.read(`competition_pass_orders/${sandbox.orderId}`) as any).unitCents, (w.db.read(`competition_pass_orders/${sandbox.orderId}`) as any).totalCents], [1000, 1000], "preço de teste simulado");
  await saveCompetitionSettings(w.db as never, ctx("org", true), { passPriceCents: 2500 }, envAt(NOW));
  await raises(createPassOrder(w.db as never, ctx("u3"), { requestId: "o1", quantity: 11 }, envAt(NOW)), /1 a 10/);
  const order = await createPassOrder(w.db as never, ctx("u3"), { requestId: "o1", quantity: 2 }, envAt(NOW)); assert.equal(order.environment, "test");
  const stored = w.db.read(`competition_pass_orders/${order.orderId}`) as any; assert.deepEqual([stored.totalCents, stored.status], [5000, "pending"]);
  assert.equal(w.db.collection("competition_passes").where("ownerId", "==", "u3").run().size, 0, "pedido pendente não credita passe");
  assert.equal((await createPassOrder(w.db as never, ctx("u3"), { requestId: "o1", quantity: 2 }, envAt(NOW))).replayed, true);
  await raises(confirmSandboxPassOrder(w.db as never, ctx("u2"), { orderId: order.orderId }, envAt(NOW)), /Só quem fez o pedido/);
  await raises(creditPassOrder(w.db as never, envAt(NOW), order.orderId, { amountCents: 4999, reference: "x", by: "t" }), /não confere/);
  const paid = await confirmSandboxPassOrder(w.db as never, ctx("u3"), { orderId: order.orderId }, envAt(NOW + 1)); assert.equal(paid.credited, 2, "o comprador conclui a compra simulada");
  assert.equal((await confirmSandboxPassOrder(w.db as never, ctx("org", true), { orderId: order.orderId }, envAt(NOW + 2))).replayed, true);
  assert.equal(w.db.collection("competition_passes").where("ownerId", "==", "u3").run().size, 2, "dois passes, não quatro");
  assert.equal((w.db.read(`competition_passes/${order.orderId}_1`) as any).state, "available");
});
await test("Pix para a NVU: só o Sênior cadastra a conta; pedido real sai com Pix copia e cola do valor exato; passe só após a NVU conferir", async () => {
  const w = world();
  await raises(savePixReceiver(w.db as never, ctx("u3"), { type: "cnpj", key: "12.345.678/0001-99", holder: "NVU Tecnologia" }, envAt(NOW)), /organização/);
  await raises(savePixReceiver(w.db as never, ctx("org", true), { type: "cnpj", key: "123", holder: "NVU Tecnologia" }, envAt(NOW)), /14 números/);
  await raises(savePixReceiver(w.db as never, ctx("org", true), { type: "cnpj", key: "12.345.678/0001-99", holder: "" }, envAt(NOW)), /titular/);
  // "Real" sem conta Pix: continua em testes
  await saveCompetitionSettings(w.db as never, ctx("org", true), { passPriceCents: 1500, financeMode: "live" }, envAt(NOW));
  assert.equal((await createPassOrder(w.db as never, ctx("u3"), { requestId: "t0", quantity: 1 }, envAt(NOW))).environment, "test", "sem conta Pix não há cobrança real");
  const saved = await savePixReceiver(w.db as never, ctx("org", true), { type: "cnpj", key: "12.345.678/0001-99", holder: "NVU Tecnologia", city: "São Paulo" }, envAt(NOW));
  assert.equal(saved.pixReady, true); assert.equal((w.db.read("competition_settings/pix_receiver") as any).key, "12345678000199");
  // salvar preço/contato depois NÃO apaga a conta Pix pronta
  await saveCompetitionSettings(w.db as never, ctx("org", true), { passPriceCents: 1500, financeMode: "live", pixReady: false }, envAt(NOW));
  assert.equal((w.db.read("competition_settings/global") as any).pixReady, true, "o app não liga/desliga o Pix pelas configurações");
  const order = await createPassOrder(w.db as never, ctx("u3"), { requestId: "r1", quantity: 2 }, envAt(NOW));
  assert.equal(order.environment, "live"); assert.equal(order.totalCents, 3000);
  const code = String((order.pix as any).code), ref = String((order.pix as any).reference);
  assert.match(code, /^000201/); assert.ok(code.includes("br.gov.bcb.pix0114" + "12345678000199"), "chave da NVU"); assert.ok(code.includes("540530.00"), "valor exato do pedido");
  assert.ok(code.includes(ref) && /^NVU[0-9A-F]{8}$/.test(ref), "código do pedido no Pix"); assert.equal(crc16(code.slice(0, -4)), code.slice(-4), "CRC do código Pix");
  const stored = w.db.read(`competition_pass_orders/${order.orderId}`) as any;
  assert.deepEqual([stored.provider, stored.status, stored.ownerName], ["pix", "pending", "Caio Lima"]);
  await raises(confirmSandboxPassOrder(w.db as never, ctx("u3"), { orderId: order.orderId }, envAt(NOW)), /pagamento real/);
  await declarePassOrderPaid(w.db as never, ctx("u3"), { orderId: order.orderId }, envAt(NOW + 5));
  assert.equal(w.db.collection("competition_passes").where("ownerId", "==", "u3").run().size, 0, "avisar que pagou NÃO credita");
  await raises(declarePassOrderPaid(w.db as never, ctx("u2"), { orderId: order.orderId }, envAt(NOW)), /não foi encontrado/);
  await raises(cancelPassOrder(w.db as never, ctx("u3"), { orderId: order.orderId }, envAt(NOW)), /conferindo/);
  await raises(confirmPixPassOrder(w.db as never, ctx("u3"), { orderId: order.orderId }, envAt(NOW)), /organização/);
  const done = await confirmPixPassOrder(w.db as never, ctx("org", true), { orderId: order.orderId }, envAt(NOW + 9)); assert.equal(done.credited, 2);
  assert.equal((await confirmPixPassOrder(w.db as never, ctx("org", true), { orderId: order.orderId }, envAt(NOW + 10))).replayed, true, "confirmar duas vezes não duplica");
  assert.equal(w.db.collection("competition_passes").where("ownerId", "==", "u3").run().size, 2);
  assert.equal((w.db.read(`competition_passes/${order.orderId}_1`) as any).environment, "live");
  assert.ok(w.db.read(`notifications/COMPETITION_PASS_CREDITED_${order.orderId}_u3`), "comprador é avisado");
  // comprovante do Pix: o arquivo precisa estar na pasta do comprador e com o nome do pedido; avisa a organização; repetido em outro pedido fica marcado; NÃO credita
  const proofA = await createPassOrder(w.db as never, ctx("u3"), { requestId: "rp1", quantity: 1 }, envAt(NOW)), hash = "a".repeat(64);
  await raises(declarePassOrderPaid(w.db as never, ctx("u3"), { orderId: proofA.orderId, storagePath: `competition_proofs/u9/${proofA.orderId}.jpg`, sha256: hash }, envAt(NOW)), /enviado pelo aplicativo/);
  await raises(declarePassOrderPaid(w.db as never, ctx("u3"), { orderId: proofA.orderId, storagePath: `competition_proofs/u3/${proofA.orderId}.jpg`, sha256: "zz" }, envAt(NOW)), /identificar o arquivo/);
  await declarePassOrderPaid(w.db as never, ctx("u3"), { orderId: proofA.orderId, storagePath: `competition_proofs/u3/${proofA.orderId}.jpg`, sha256: hash, e2eId: "E123" }, envAt(NOW + 6));
  const sentA = w.db.read(`competition_pass_orders/${proofA.orderId}`) as any;
  assert.deepEqual([sentA.status, sentA.proof.sha256, sentA.proof.e2eId, sentA.proof.sentAtMs, sentA.buyerDeclaredAtMs, sentA.checks.duplicateHash], ["pending", hash, "E123", NOW + 6, NOW + 6, false]);
  assert.equal(w.db.collection("competition_passes").where("orderId", "==", proofA.orderId).run().size, 0, "comprovante NÃO credita passe");
  assert.equal((await declarePassOrderPaid(w.db as never, ctx("u3"), { orderId: proofA.orderId, storagePath: `competition_proofs/u3/${proofA.orderId}.jpg`, sha256: "b".repeat(64) }, envAt(NOW + 7))).replayed, true, "reenviar não troca o comprovante");
  assert.equal((w.db.read(`competition_pass_orders/${proofA.orderId}`) as any).proof.sha256, hash);
  const proofB = await createPassOrder(w.db as never, ctx("u1"), { requestId: "rp2", quantity: 1 }, envAt(NOW));
  await declarePassOrderPaid(w.db as never, ctx("u1"), { orderId: proofB.orderId, storagePath: `competition_proofs/u1/${proofB.orderId}.jpg`, sha256: hash }, envAt(NOW + 8));
  assert.equal((w.db.read(`competition_pass_orders/${proofB.orderId}`) as any).checks.duplicateHash, true, "o mesmo arquivo em outro pedido fica marcado");
  const confirmedA = await confirmPixPassOrder(w.db as never, ctx("org", true), { orderId: proofA.orderId }, envAt(NOW + 9)); assert.equal(confirmedA.credited, 1, "a organização confere e credita");
  // leitura do comprovante: o aparelho manda o texto lido; o servidor refaz as contas e, se TUDO confere, libera o passe sozinho
  const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:T]/g, "").slice(0, 12);
  const receiptText = (order: { totalCents: number }, when: number, extra = "", name = "NVU Tecnologia") => `Comprovante de Pix\nValor R$ ${(order.totalCents / 100).toFixed(2).replace(".", ",")}\nPara ${name}\nID da transação E12345678${stamp(when)}${("x9Kq2" + extra + "L0zAb1Cd3").slice(0, 11)}\n`;
  const auto = async (uid: string, request: string, text: string, sha: string, at = NOW + 20) => {
    const o = await createPassOrder(w.db as never, ctx(uid), { requestId: request, quantity: 1 }, envAt(NOW));
    const r = await declarePassOrderPaid(w.db as never, ctx(uid), { orderId: o.orderId, storagePath: `competition_proofs/${uid}/${o.orderId}.jpg`, sha256: sha, ocrText: text }, envAt(at));
    return { o, r, doc: w.db.read(`competition_pass_orders/${o.orderId}`) as any };
  };
  const ok1 = await auto("u3", "ra1", receiptText({ totalCents: 1500 }, NOW + 60_000), "c".repeat(64));
  assert.deepEqual([ok1.r.autoApproved, ok1.r.status, ok1.doc.status, ok1.doc.autoApproved, ok1.doc.confirmedBy], [true, "paid", "paid", true, "leitura-comprovante"], "comprovante que confere libera o passe");
  assert.equal(w.db.collection("competition_passes").where("orderId", "==", ok1.o.orderId).run().size, 1); assert.ok(w.db.read(`notifications/COMPETITION_PASS_CREDITED_${ok1.o.orderId}_u3`), "o comprador é avisado");
  assert.equal(ok1.doc.proof.reading.amount && ok1.doc.proof.reading.recipient && ok1.doc.proof.reading.time, true); assert.match(ok1.doc.proof.e2eId, /^E12345678\d{12}/, "o código da transação vem da leitura");
  const dupe = await auto("u1", "ra2", receiptText({ totalCents: 1500 }, NOW + 60_000), "d".repeat(64));
  assert.deepEqual([dupe.r.autoApproved, dupe.doc.status, dupe.doc.checks.duplicateTransaction], [false, "pending", true], "o mesmo código de transação em outro pedido vai para a NVU");
  const wrongAmount = await auto("u1", "ra3", receiptText({ totalCents: 1000 }, NOW + 61_000, "a"), "e".repeat(64));
  assert.deepEqual([wrongAmount.r.autoApproved, wrongAmount.doc.status], [false, "pending"], "valor diferente não libera"); assert.ok(wrongAmount.r.reasons.some((x: string) => /Valor/.test(x)));
  const wrongName = await auto("u1", "ra4", receiptText({ totalCents: 1500 }, NOW + 62_000, "b", "Maria Souza"), "f".repeat(64));
  assert.equal(wrongName.r.autoApproved, false); assert.ok(wrongName.r.reasons.some((x: string) => /Destinat/.test(x)), "outro destinatário não libera");
  const oldReceipt = await auto("u1", "ra5", receiptText({ totalCents: 1500 }, NOW - 3_600_000, "c"), "1".repeat(64));
  assert.equal(oldReceipt.r.autoApproved, false); assert.ok(oldReceipt.r.reasons.some((x: string) => /Hor/.test(x)), "comprovante antigo (horário do Pix antes do pedido) não libera");
  const unreadable = await auto("u1", "ra6", "", "2".repeat(64)); assert.equal(unreadable.r.autoApproved, false); assert.equal(unreadable.doc.status, "pending", "sem leitura segue para a conferência da NVU");
  for (const n of [1, 2]) { const more = await auto("u3", "rl" + n, receiptText({ totalCents: 1500 }, NOW + 63_000 + n * 1000, "d" + n), String(n + 2).repeat(64)); assert.equal(more.r.autoApproved, true, "até 3 por dia"); }
  const fourth = await auto("u3", "rl3", receiptText({ totalCents: 1500 }, NOW + 70_000, "e"), "9".repeat(64)); assert.equal(fourth.r.autoApproved, false, "o quarto no dia vai para a conferência manual"); assert.equal(fourth.doc.status, "pending");
  // pedido não pago: o comprador cancela antes de avisar; a NVU recusa um Pix não encontrado; pago não cancela
  const other = await createPassOrder(w.db as never, ctx("u3"), { requestId: "r2", quantity: 1 }, envAt(NOW));
  await cancelPassOrder(w.db as never, ctx("u3"), { orderId: other.orderId }, envAt(NOW)); assert.equal((w.db.read(`competition_pass_orders/${other.orderId}`) as any).status, "canceled");
  await raises(confirmPixPassOrder(w.db as never, ctx("org", true), { orderId: other.orderId }, envAt(NOW)), /não está aguardando/);
  const third = await createPassOrder(w.db as never, ctx("u1"), { requestId: "r3", quantity: 1 }, envAt(NOW));
  await cancelPassOrder(w.db as never, ctx("org", true), { orderId: third.orderId, reason: "Pix não encontrado" }, envAt(NOW));
  assert.ok(w.db.read(`notifications/COMPETITION_PASS_ORDER_CANCELED_${third.orderId}_u1`));
  await raises(cancelPassOrder(w.db as never, ctx("org", true), { orderId: order.orderId }, envAt(NOW)), /já foi pago/);
  // desligar a conta Pix volta para testes
  await savePixReceiver(w.db as never, ctx("org", true), { clear: true }, envAt(NOW));
  assert.equal((await createPassOrder(w.db as never, ctx("u3"), { requestId: "r4", quantity: 1 }, envAt(NOW))).environment, "test");
});
await test("reembolso: passe disponível é elegível; reservado precisa liberar; utilizado vai para análise (sem regra absoluta de 'sem reembolso')", async () => {
  const w = world(); const id = await liveDuel(w); const used = comp(w, id).passes.u1, spare = ["p1", "p2"].find(p => p !== used)!;
  await raises(requestPassRefund(w.db as never, ctx("u1"), { passId: spare, reason: "x" }, envAt(NOW)), /motivo/);
  assert.equal((await requestPassRefund(w.db as never, ctx("u1"), { passId: spare, reason: "Não vou mais usar" }, envAt(NOW))).eligibility, "eligible");
  assert.equal((await requestPassRefund(w.db as never, ctx("u1"), { passId: used, reason: "Problema no serviço" }, envAt(NOW))).eligibility, "service_rendered_review");
  assert.equal((await requestPassRefund(w.db as never, ctx("u1"), { passId: spare, reason: "Não vou mais usar" }, envAt(NOW))).replayed, true);
  await raises(requestPassRefund(w.db as never, ctx("u2"), { passId: spare, reason: "Não é meu passe" }, envAt(NOW)), /não foi encontrado/);
});

// ───────────────────────── 9. Carteira: solicitação semanal ─────────────────────────
const entry = (w: ReturnType<typeof world>, id: string, uid: string, cents: number, state: string) => w.db.seed(`competition_wallet_entries/${id}`, { userId: uid, competitionId: "c", amountCents: cents, state, payoutId: null });
await test("passes com o saldo da carteira: só o saldo DISPONÍVEL do ambiente conta, preço da faixa, pedido já pago, gasto negativo na carteira, passes da faixa na hora; repetir não cobra de novo; saldo insuficiente é recusado", async () => {
  const w = world(); entry(w, "b1", "u1", 1500, "available"); entry(w, "b2", "u1", 1000, "available"); entry(w, "b3", "u1", 9999, "pending");
  w.db.seed("competition_wallet_entries/b4", { userId: "u1", competitionId: "c", amountCents: 5000, state: "available", payoutId: null, environment: "live" });
  await raises(buyPassesWithWallet(w.db as never, ctx("u1"), { requestId: "w0", quantity: 3, tierId: "economico" }, envAt(NOW)), /WALLET_INSUFFICIENT/);
  await raises(buyPassesWithWallet(w.db as never, ctx("u1"), { requestId: "w0", quantity: 1, tierId: "vip" }, envAt(NOW)), /faixa de passe válida/);
  await raises(buyPassesWithWallet(w.db as never, ctx("u1"), { requestId: "w0", quantity: 11, tierId: "economico" }, envAt(NOW)), /1 a 10/);
  const done = await buyPassesWithWallet(w.db as never, ctx("u1"), { requestId: "w1", quantity: 1, tierId: "lucrativo" }, envAt(NOW));
  assert.deepEqual([done.replayed, done.credited, done.totalCents, done.environment, done.balanceCents], [false, 1, 2000, "test", 500]);
  const order = w.db.read(`competition_pass_orders/${done.orderId}`) as any; assert.deepEqual([order.status, order.provider, order.tierId, order.totalCents, order.ownerId], ["paid", "wallet", "lucrativo", 2000, "u1"]);
  const spend = w.db.read(`competition_wallet_entries/spend_${done.orderId}`) as any; assert.deepEqual([spend.amountCents, spend.state, spend.kind, spend.userId], [-2000, "available", "spend", "u1"]);
  const passes = w.db.collection("competition_passes").where("orderId", "==", done.orderId).run(); assert.equal(passes.size, 1);
  passes.docs.forEach((row: any) => assert.deepEqual([row.get("ownerId"), row.get("state"), row.get("tierId"), row.get("source")], ["u1", "available", "lucrativo", "wallet"]));
  const again = await buyPassesWithWallet(w.db as never, ctx("u1"), { requestId: "w1", quantity: 1, tierId: "lucrativo" }, envAt(NOW)); assert.equal(again.replayed, true);
  assert.equal(w.db.collection("competition_wallet_entries").where("kind", "==", "spend").run().size, 1, "repetir o pedido não cobra de novo");
  await raises(buyPassesWithWallet(w.db as never, ctx("u1"), { requestId: "w2", quantity: 1, tierId: "economico" }, envAt(NOW)), /R\$ 5,00/);
  await raises(buyPassesWithWallet(w.db as never, ctx("u2"), { requestId: "w1", quantity: 1, tierId: "economico" }, envAt(NOW)), /WALLET_INSUFFICIENT/, "quem não tem saldo não compra");
});
await test("pagamento: uma solicitação por semana (seg–dom, Brasília), mínimo R$ 20,00 (inclusive), Pix obrigatório, em ambiente de TESTES", async () => {
  const w = world(); entry(w, "e1", "u1", 1500, "available"); entry(w, "e2", "u1", 499, "available"); entry(w, "e3", "u1", 9999, "pending");
  await raises(requestPayout(w.db as never, ctx("u1"), {}, envAt(NOW)), /R\$ 20,00/);
  entry(w, "e4", "u1", 1, "available");
  await raises(requestPayout(w.db as never, ctx("u1"), {}, envAt(NOW)), /PIX_REQUIRED/);
  w.db.seed("rewardPayees/u1", { userId: "u1", pixType: "email", pixKey: "ana@exemplo.com" });
  const first = await requestPayout(w.db as never, ctx("u1"), {}, envAt(NOW)); assert.equal(first.amountCents, 2000, "exatamente R$ 20,00 já pode sacar"); assert.equal(first.environment, "test"); assert.equal(first.weekKey, "2026-11-30");
  assert.deepEqual(["e1", "e2", "e4"].map(id => (w.db.read(`competition_wallet_entries/${id}`) as any).state), ["in_payment", "in_payment", "in_payment"]); assert.equal((w.db.read("competition_wallet_entries/e3") as any).state, "pending", "pendente não entra no pagamento");
  const payout = w.db.read(`competition_payouts/${first.payoutId}`) as any; assert.equal(payout.pixMasked.includes("ana@exemplo.com"), false, "o Pix é mascarado no campo de exibição"); assert.equal(payout.pixKey, "ana@exemplo.com", "a organização precisa da chave inteira para pagar (o documento só é lido pelo dono e pela organização)");
  entry(w, "e5", "u1", 5000, "available");
  const same = await requestPayout(w.db as never, ctx("u1"), {}, envAt(NOW + 6 * 24 * HOUR)); assert.equal(same.replayed, true, "domingo ainda é a mesma semana");
  assert.equal((w.db.read("competition_wallet_entries/e5") as any).state, "available");
  const next = await requestPayout(w.db as never, ctx("u1"), {}, envAt(NOW + 7 * 24 * HOUR)); assert.equal(next.replayed, false); assert.equal(next.weekKey, "2026-12-07"); assert.equal(next.amountCents, 5000);
});
await test("resultado do pagamento (teste): pago encerra; falha devolve o saldo e libera nova solicitação; só a organização simula", async () => {
  const w = world(); entry(w, "e1", "u1", 3000, "available"); w.db.seed("rewardPayees/u1", { userId: "u1", pixType: "email", pixKey: "ana@exemplo.com" });
  const req = await requestPayout(w.db as never, ctx("u1"), {}, envAt(NOW));
  await raises(settlePayout(w.db as never, ctx("u1"), { payoutId: req.payoutId, decision: "paid" }, envAt(NOW)), /Só a organização/);
  await settlePayout(w.db as never, ctx("org", true), { payoutId: req.payoutId, decision: "failed" }, envAt(NOW + 1));
  assert.equal((w.db.read("competition_wallet_entries/e1") as any).state, "available");
  const retry = await requestPayout(w.db as never, ctx("u1"), {}, envAt(NOW + 2)); assert.equal(retry.replayed, false);
  await settlePayout(w.db as never, ctx("org", true), { payoutId: retry.payoutId, decision: "paid" }, envAt(NOW + 3)); assert.equal((w.db.read("competition_wallet_entries/e1") as any).state, "paid");
  assert.equal((await settlePayout(w.db as never, ctx("org", true), { payoutId: retry.payoutId, decision: "paid" }, envAt(NOW + 4))).replayed, true);
});
await test("privacidade: o documento da competição só carrega identidade pública (sem Pix, e-mail, telefone ou saldo)", async () => {
  const w = world(); const created = await duel(w); const raw = JSON.stringify(comp(w, created.competitionId));
  for (const secret of ["pix", "email", "phone", "telefone", "whatsapp", "wallet", "amountCents"]) assert.equal(raw.toLowerCase().includes(secret.toLowerCase()), false, `não deve vazar ${secret}`);
});

console.log(`\n${checks} verificações de Competições passaram (banco simulado; emulador do Firestore não executado).`);
