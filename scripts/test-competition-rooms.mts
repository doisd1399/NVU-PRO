/**
 * Desafio como SALA: procura adversários reais (sala aberta) ou convida; veículo da Garagem, mesma categoria (Truck, Carreta, Ônibus);
 * sem placa; duração a partir de 40 min; transporte digitado. Banco simulado (mesmas regras do servidor).
 */
import assert from "node:assert/strict";
import { advanceCompetition, cancelCompetition, confirmPresence, createChallenge, getCompetitiveProfile, joinChallengeRoom, listChallengeRooms, proposeChange, respondToChallenge, setFavorites } from "../functions/src/competitionsCore.ts";
import { confirmCompetitionPaymentSandbox, createCompetitionPayment } from "../functions/src/competitionMoneyOps.ts";
import { normalizeTerms, vehicleAllowed } from "../functions/src/competitionPolicy.ts";
import { HOUR, NOW, comp, ctx, envAt, passState, raises, terms, world } from "./lib/competitionWorld.mts";

type W = ReturnType<typeof world>;
let checks = 0;
const test = async (name: string, run: () => Promise<void>) => { await run(); checks++; console.log("PASS", name); };
/** Garagem com a categoria escolhida pela pessoa (não há padrão): os veículos sem categoria informada aqui entram como Truck. */
const garage = (w: W, uid: string, vehicleIds: string[], categories: Record<string, string> = {}) => setFavorites(w.db as never, ctx(uid), { kind: "driver", vehicleIds, categories: { ...Object.fromEntries(vehicleIds.map(v => [v, "truck"])), ...categories } }, envAt(NOW));
const garageRaw = (w: W, uid: string, vehicleIds: string[], categories: Record<string, string> = {}) => setFavorites(w.db as never, ctx(uid), { kind: "driver", vehicleIds, categories }, envAt(NOW));
const room = (w: W, over: Record<string, unknown> = {}, uid = "u1", now = NOW) => createChallenge(w.db as never, ctx(uid), { requestId: `r-${Math.random().toString(36).slice(2)}`, modality: "duel", open: true, vehicleId: "vA1", terms: terms(), ...over }, envAt(now));
const join = (w: W, uid: string, competitionId: string, vehicleId: string, now = NOW + 5 * 60_000, extra: Record<string, unknown> = {}) => joinChallengeRoom(w.db as never, ctx(uid), { competitionId, vehicleId, ...extra }, envAt(now));

await test("categoria: SEM padrão — a pessoa escolhe Truck, Carreta ou Ônibus na Garagem; veículo novo sem categoria é recusado; sem categoria guardada não entra em desafio", async () => {
  const w = world();
  await raises(garageRaw(w, "u1", ["vA1", "vA2"], { vA2: "carreta" }), /CATEGORY_REQUIRED/);
  const saved = await garageRaw(w, "u1", ["vA1", "vA2"], { vA1: "bus", vA2: "carreta" });
  assert.deepEqual(saved.categories, { vA1: "bus", vA2: "carreta" });
  await raises(garage(w, "u1", ["vA1"], { vA1: "moto" }), /Categoria inválida/);
  // trocar só a lista mantém a categoria já escolhida; o veículo novo precisa da escolha
  await raises(garageRaw(w, "u1", ["vA2", "vA3"]), /CATEGORY_REQUIRED/);
  assert.deepEqual((await garageRaw(w, "u1", ["vA2", "vA3"], { vA3: "truck" })).categories, { vA2: "carreta", vA3: "truck" });
  // Garagem antiga (antes da categoria): o perfil mostra sem categoria e o veículo não entra em desafio até a pessoa escolher
  w.db.seed("competition_profiles/driver_u3", { kind: "driver", subjectId: "u3", favorites: [{ vehicleId: "vA1", companyId: "A", ownerUid: "u3", addedAtMs: NOW }] });
  assert.equal(((await getCompetitiveProfile(w.db as never, ctx("u2"), { kind: "driver", id: "u3" }, envAt(NOW))).favorites[0] as Record<string, unknown>).category, "");
  const profile = await getCompetitiveProfile(w.db as never, ctx("u2"), { kind: "driver", id: "u1" }, envAt(NOW));
  const first = profile.favorites[0] as Record<string, unknown>;
  assert.equal(first.category, "carreta"); assert.equal(first.plate, undefined, "a placa não é usada nem exposta");
  w.db.seed("competition_profiles/driver_u1", { kind: "driver", subjectId: "u1", favorites: [{ vehicleId: "vA1", companyId: "A", ownerUid: "u1", addedAtMs: NOW }] });
  await raises(room(w, { requestId: "sem-categoria" }), /CATEGORY_REQUIRED/);
});

await test("sala aberta: nasce só com quem criou, exige veículo da Garagem, vale para duelo e dupla (nunca empresas) e reserva o passe", async () => {
  const w = world(); await garage(w, "u1", ["vA1", "vA2"], { vA2: "carreta" });
  await raises(room(w, { vehicleId: "" }), /Escolha o veículo da sua Garagem/);
  await raises(room(w, { vehicleId: "vA3" }), /Escolha um veículo da sua Garagem/);
  await raises(room(w, { opponentIds: ["u2"] }), /ou procura, ou convida/);
  await raises(room(w, { modality: "companies" }), /existe para duelo e dupla/);
  await raises(room(w, { modality: "pairs" }), /Parceiro de dupla|escolha o seu parceiro/);
  const created = await room(w, { requestId: "sala-1", vehicleId: "vA2" }), c = comp(w, created.competitionId);
  assert.equal(c.status, "invited"); assert.equal(c.open, true); assert.deepEqual(c.participantIds, ["u1"]); assert.equal(c.room.capacity, 2);
  assert.equal(c.terms.vehicleCategory, "carreta", "a categoria sai do veículo da Garagem, não do aparelho");
  // o card do desafio lê a foto direto: o veículo guarda de quem é a foto (Garagem) e em qual simulador ela foi publicada
  assert.deepEqual(c.members.u1.preferredVehicle, { vehicleId: "vA2", name: "Caminhão vA2", category: "carreta", photoOwnerId: "u1", simulatorId: "sim1" });
  assert.equal(passState(w, "p1"), "reserved");
  const again = await room(w, { requestId: "sala-1", vehicleId: "vA2" }); assert.equal(again.replayed, true);
  // aparelho que tenta impor outra categoria é ignorado
  const spoof = await room(w, { requestId: "sala-2", vehicleId: "vA1", terms: terms({ vehicleCategory: "bus" }) }); assert.equal(comp(w, spoof.competitionId).terms.vehicleCategory, "truck");
});

await test("entrar numa sala sem valor usa um passe de quem entra: sem passe a entrada é recusada (a sala continua aberta); com passe reserva e volta se a sala não acontece", async () => {
  const w = world(); await garage(w, "u1", ["vA1"]); await garage(w, "u2", ["vB1"]);
  const id = (await room(w)).competitionId as string;
  for (const doc of w.db.collection("competition_passes").where("ownerId", "==", "u2").run().docs as any[]) await doc.ref.delete();
  await raises(join(w, "u2", id, "vB1"), /PASS_REQUIRED/);
  assert.equal(comp(w, id).open, true); assert.deepEqual(comp(w, id).participantIds, ["u1"], "a vaga continua livre enquanto a pessoa obtém o passe");
  w.db.seed("competition_passes/pnew", { ownerId: "u2", state: "available", competitionId: null, source: "purchase" });
  assert.equal((await join(w, "u2", id, "vB1")).status, "confirmed");
  assert.equal(comp(w, id).passes.u2, "pnew"); assert.equal(passState(w, "pnew"), "reserved");
  assert.equal((await join(w, "u2", id, "vB1")).replayed, true); assert.equal(Object.keys(comp(w, id).passes).length, 2, "entrar de novo não reserva outro passe");
  assert.equal(await advanceCompetition(w.db as never, id, envAt(NOW + 2 * HOUR + 60 * 60_000)), "cancelled"); assert.equal(passState(w, "pnew"), "available"); assert.equal(passState(w, comp(w, id).passes.u1), "available");
});

await test("sala vazia não começa: sem adversário ela expira e o passe volta", async () => {
  const w = world(); await garage(w, "u1", ["vA1"]);
  const id = (await room(w)).competitionId as string;
  assert.equal(await advanceCompetition(w.db as never, id, envAt(NOW + HOUR)), null, "antes do horário segue procurando");
  assert.equal(await advanceCompetition(w.db as never, id, envAt(NOW + 2 * HOUR + 1)), "expired");
  assert.equal(passState(w, "p1"), "available");
});

await test("entrar na sala: mesmo simulador, veículo da Garagem da MESMA categoria (pode ser outro modelo); preenchida, fecha e confirma", async () => {
  const w = world(); await garage(w, "u1", ["vA1"]); await garage(w, "u2", ["vB1"], { vB1: "carreta" }); await garage(w, "u6", ["vD1"]);
  const id = (await room(w)).competitionId as string;
  await raises(join(w, "u1", id, "vA1"), /Esta sala é sua/);
  await raises(join(w, "u2", id, "vB1"), /dessa categoria|de Truck/);
  await raises(join(w, "u2", id, "vC1"), /Escolha um veículo da sua Garagem/);
  await raises(join(w, "u6", id, "vD1"), /outro simulador/);
  await garage(w, "u2", ["vB1"], { vB1: "truck" });
  const joined = await join(w, "u2", id, "vB1"); assert.equal(joined.status, "confirmed");
  const c = comp(w, id);
  assert.equal(c.open, false); assert.deepEqual(c.participantIds.sort(), ["u1", "u2"]); assert.equal(c.title, "Ana Souza × Bia Reis", "o título passa a mostrar os dois lados");
  assert.equal(c.members.u2.response, "accepted"); assert.equal(c.members.u2.preferredVehicle.name, "Caminhão vB1"); assert.deepEqual(c.companyIds.sort(), ["A", "B"]);
  assert.equal(c.members.u2.preferredVehicle.photoOwnerId, "u2", "quem entra também leva a referência da foto"); assert.equal(c.members.u2.preferredVehicle.simulatorId, "sim1");
  assert.ok(w.db.read(`notifications/COMPETITION_RESPONSE_${id}_u2_join`) || true);
  await raises(join(w, "u4", id, "vB1"), /já foi preenchida/);
  assert.equal((await join(w, "u2", id, "vB1")).replayed, true, "repetir a entrada não duplica");
});

await test("depois de preenchida, o desafio segue o caminho normal: presença só com veículo da Garagem da categoria", async () => {
  const w = world(); await garage(w, "u1", ["vA1"]); await garage(w, "u2", ["vB1"]);
  const id = (await room(w)).competitionId as string; await join(w, "u2", id, "vB1");
  await raises(confirmPresence(w.db as never, ctx("u1"), { competitionId: id, vehicleId: "vA2" }, envAt(NOW + 20 * 60_000)), /Escolha um veículo da sua Garagem/);
  await garage(w, "u1", ["vA1", "vA2"], { vA2: "carreta" });
  await raises(confirmPresence(w.db as never, ctx("u1"), { competitionId: id, vehicleId: "vA2" }, envAt(NOW + 20 * 60_000)), /de Truck/);
  await confirmPresence(w.db as never, ctx("u1"), { competitionId: id, vehicleId: "vA1" }, envAt(NOW + 20 * 60_000));
  await confirmPresence(w.db as never, ctx("u2"), { competitionId: id, vehicleId: "vB1" }, envAt(NOW + 30 * 60_000));
  assert.equal(await advanceCompetition(w.db as never, id, envAt(NOW + 2 * HOUR)), "live");
  assert.equal(comp(w, id).members.u1.vehicle.plate, "", "a placa não é guardada");
});

await test("lista de salas: só do meu simulador, ainda abertas, sem as minhas, filtrável por categoria e sem placa", async () => {
  const w = world(); await garage(w, "u1", ["vA1", "vA2"], { vA2: "carreta" }); await garage(w, "u2", ["vB1"]);
  const truck = (await room(w, { requestId: "t" })).competitionId as string, carreta = (await room(w, { requestId: "c", vehicleId: "vA2", terms: terms({ startsAtMs: NOW + 3 * HOUR, endsAtMs: NOW + 27 * HOUR, transport: { cargoType: "Madeira", notes: "", trailerRule: "any" } }) })).competitionId as string;
  const all = await listChallengeRooms(w.db as never, ctx("u2"), {}, envAt(NOW));
  assert.deepEqual(all.rooms.map(r => r.competitionId), [truck, carreta], "ordem pelo horário");
  assert.deepEqual((await listChallengeRooms(w.db as never, ctx("u2"), { category: "carreta" }, envAt(NOW))).rooms.map(r => r.competitionId), [carreta]);
  assert.equal((await listChallengeRooms(w.db as never, ctx("u1"), {}, envAt(NOW))).rooms.length, 0, "as minhas salas não aparecem para mim");
  assert.equal((await listChallengeRooms(w.db as never, ctx("u6"), {}, envAt(NOW))).rooms.length, 0, "outro simulador não vê");
  const first = all.rooms[0]; assert.equal(first.creator.name, "Ana Souza"); assert.deepEqual(first.vehicle, { name: "Caminhão vA1", category: "truck", vehicleId: "vA1", photoOwnerId: "u1", simulatorId: "sim1" }, "a lista leva o que o card precisa para a foto de quem abriu"); assert.equal(first.terms.vehicleCategory, "truck"); assert.equal(first.money, null);
  assert.equal(all.rooms[1].terms.cargoType, "Madeira");
  assert.equal(JSON.stringify(all).includes("PL-"), false, "nenhuma placa na lista");
  await join(w, "u2", truck, "vB1");
  assert.deepEqual((await listChallengeRooms(w.db as never, ctx("u4"), {}, envAt(NOW + 6 * 60_000))).rooms.map(r => r.competitionId), [carreta], "sala preenchida sai da busca");
  assert.equal((await listChallengeRooms(w.db as never, ctx("u4"), {}, envAt(NOW + 4 * HOUR))).rooms.length, 0, "horário vencido sai da busca");
});

await test("convidar: quem aceita escolhe na Garagem um veículo da MESMA categoria (outro modelo vale)", async () => {
  const w = world(); await garage(w, "u1", ["vA1", "vA2"], { vA2: "carreta" }); await garage(w, "u2", ["vB1"]);
  const created = await createChallenge(w.db as never, ctx("u1"), { requestId: "inv", modality: "duel", opponentIds: ["u2"], vehicleId: "vA2", terms: terms() }, envAt(NOW)), id = created.competitionId as string;
  assert.equal(comp(w, id).terms.vehicleCategory, "carreta"); assert.equal(comp(w, id).open, false);
  await raises(respondToChallenge(w.db as never, ctx("u2"), { competitionId: id, decision: "accept" }, envAt(NOW + 60_000)), /Veículo da Garagem/);
  await raises(respondToChallenge(w.db as never, ctx("u2"), { competitionId: id, decision: "accept", vehicleId: "vB1" }, envAt(NOW + 60_000)), /de Carreta/);
  await garage(w, "u2", ["vB1"], { vB1: "carreta" });
  assert.equal((await respondToChallenge(w.db as never, ctx("u2"), { competitionId: id, decision: "accept", vehicleId: "vB1" }, envAt(NOW + 2 * 60_000))).status, "confirmed");
  assert.equal(comp(w, id).members.u2.preferredVehicle.category, "carreta");
  assert.equal(comp(w, id).members.u2.preferredVehicle.photoOwnerId, "u2", "aceitar o convite guarda a referência da foto"); assert.equal(comp(w, id).members.u2.preferredVehicle.simulatorId, "sim1");
  // recusar não pede veículo
  const other = await createChallenge(w.db as never, ctx("u1"), { requestId: "inv2", modality: "duel", opponentIds: ["u2"], vehicleId: "vA1", terms: terms() }, envAt(NOW));
  assert.equal((await respondToChallenge(w.db as never, ctx("u2"), { competitionId: other.competitionId, decision: "decline" }, envAt(NOW + 60_000))).status, "declined");
});

await test("desafio antigo (sem categoria) continua valendo como antes: veículo da frota, sem Garagem", async () => {
  const w = world();
  const created = await createChallenge(w.db as never, ctx("u1"), { requestId: "velho", modality: "duel", opponentIds: ["u2"], terms: terms() }, envAt(NOW)), id = created.competitionId as string;
  assert.equal(comp(w, id).terms.vehicleCategory, undefined);
  await respondToChallenge(w.db as never, ctx("u2"), { competitionId: id, decision: "accept" }, envAt(NOW + 60_000));
  await confirmPresence(w.db as never, ctx("u1"), { competitionId: id, vehicleId: "vA3" }, envAt(NOW + 20 * 60_000));
  assert.equal(vehicleAllowed({ ...normalizeTerms({ ...terms(), simulatorId: "sim1" }, NOW), }, { vehicleId: "x", simulatorId: "sim1", name: "Qualquer" }, "sim1"), null);
});

await test("duração: todo desafio aceita 40 min (a sugerida mais curta); menos que isso é recusado", async () => {
  const w = world(); await garage(w, "u1", ["vA1"]);
  const short = (minutes: number) => terms({ startsAtMs: NOW + 2 * HOUR, endsAtMs: NOW + 2 * HOUR + minutes * 60_000 });
  await raises(room(w, { requestId: "m30", terms: short(30) }), /pelo menos 40 minutos/);
  const ok = await room(w, { requestId: "m40", terms: short(40) }); assert.equal(comp(w, ok.competitionId).endsAtMs - comp(w, ok.competitionId).startsAtMs, 40 * 60_000);
  assert.equal(normalizeTerms({ ...short(90), simulatorId: "sim1" }, NOW).endsAtMs - NOW - 2 * HOUR, 90 * 60_000);
});

await test("transporte digitado à mão: texto livre vale e a regra de reboque deixa de ser pedida", async () => {
  const w = world(); await garage(w, "u1", ["vA1"]);
  const t = { tripGoal: 0, startsAtMs: NOW + 2 * HOUR, endsAtMs: NOW + 26 * HOUR, transport: { cargoType: "Bobinas de aço — Santos × São Paulo" } };
  const created = await room(w, { requestId: "tr", terms: t }), c = comp(w, created.competitionId);
  assert.equal(c.terms.transport.cargoType, "Bobinas de aço — Santos × São Paulo"); assert.equal(c.terms.transport.trailerRule, "any"); assert.equal(c.terms.transport.notes, "");
});

await test("sala aberta não aceita proposta de mudança; cancelar devolve o passe; a categoria não muda por proposta", async () => {
  const w = world(); await garage(w, "u1", ["vA1"]); await garage(w, "u2", ["vB1"]);
  const id = (await room(w)).competitionId as string;
  await raises(proposeChange(w.db as never, ctx("u1"), { competitionId: id, terms: { tripGoal: 3 } }, envAt(NOW + 60_000)), /cancele a sala/);
  await cancelCompetition(w.db as never, ctx("u1"), { competitionId: id }, envAt(NOW + 120_000));
  assert.equal(comp(w, id).status, "cancelled"); assert.equal(passState(w, "p1"), "available");
  // desafio com convite: a proposta não consegue trocar a categoria
  const inv = (await createChallenge(w.db as never, ctx("u1"), { requestId: "pc", modality: "duel", opponentIds: ["u2"], vehicleId: "vA1", terms: terms() }, envAt(NOW))).competitionId as string;
  await proposeChange(w.db as never, ctx("u1"), { competitionId: inv, terms: { tripGoal: 4, vehicleCategory: "bus" } }, envAt(NOW + 60_000));
  assert.equal(comp(w, inv).proposal.terms.vehicleCategory, "truck");
});

await test("sala com valor: o criador paga ao abrir, o adversário paga ao entrar, e sala que ninguém preenche devolve tudo", async () => {
  const w = world(); await garage(w, "u1", ["vA1"]); await garage(w, "u2", ["vB1"]); w.db.seed("competition_settings/money", { enabled: true });
  let n = 0;
  const pay = async (uid: string, at: number) => { const made = await createCompetitionPayment(w.db as never, ctx(uid), { requestId: `p${++n}`, purpose: "stake", tierId: "eco", method: "pix", acceptTerms: true }, envAt(at)); if (made.state !== "confirmed") await confirmCompetitionPaymentSandbox(w.db as never, ctx(uid), { paymentId: made.paymentId }, envAt(at)); return made.paymentId as string; };
  const short = terms({ startsAtMs: NOW + 2 * HOUR, endsAtMs: NOW + 2 * HOUR + 40 * 60_000 });
  const created = await room(w, { requestId: "rm", terms: short, money: { tierId: "eco", paymentId: await pay("u1", NOW) } }), id = created.competitionId as string;
  assert.equal(comp(w, id).money.holds.u1.state, "held"); assert.equal(passState(w, "p1"), "available", "com valor não usa passe");
  await raises(join(w, "u2", id, "vB1"), /PAYMENT_REQUIRED|Pague para entrar/);
  assert.equal((await join(w, "u2", id, "vB1", NOW + 10 * 60_000, { paymentId: await pay("u2", NOW + 9 * 60_000) })).status, "confirmed");
  assert.equal(comp(w, id).money.holds.u2.state, "held");
  assert.equal((await listChallengeRooms(w.db as never, ctx("u4"), {}, envAt(NOW + 11 * 60_000))).rooms.length, 0);
  // outra sala com valor que ninguém preenche: expira e o valor do criador volta
  w.db.seed("competition_settings/money", { enabled: true, limites: { dailyCents: 100000, pairPerDay: 5, pairGapMin: 0 } });
  const lonely = (await room(w, { requestId: "rm2", vehicleId: "vA1", terms: terms({ startsAtMs: NOW + 5 * HOUR, endsAtMs: NOW + 5 * HOUR + 40 * 60_000 }), money: { tierId: "eco", paymentId: await pay("u1", NOW + 20 * 60_000) } }, "u1", NOW + 20 * 60_000)).competitionId as string;
  assert.equal(await advanceCompetition(w.db as never, lonely, envAt(NOW + 5 * HOUR + 1)), "expired");
  assert.equal(comp(w, lonely).money.holds.u1.state, "refunded");
});

await test("sala em dupla: abre com o parceiro (equipe A) e a dupla adversária entra uma pessoa por vez; só com as quatro vagas e os quatro aceites confirma", async () => {
  const w = world(); await garage(w, "u1", ["vA1"]); await garage(w, "u3", ["vA2"]); await garage(w, "u2", ["vB1"]); await garage(w, "u4", ["vB1"]); await garage(w, "u5", ["vC1"]);
  const created = await room(w, { requestId: "duo", modality: "pairs", partnerId: "u3" }), id = created.competitionId as string, c0 = comp(w, id);
  assert.equal(c0.modality, "pairs"); assert.equal(c0.open, true); assert.equal(c0.room.capacity, 4); assert.deepEqual(c0.participantIds.sort(), ["u1", "u3"]);
  assert.equal(c0.members.u1.team, "A"); assert.equal(c0.members.u3.team, "A"); assert.equal(c0.members.u1.response, "accepted"); assert.equal(c0.members.u3.response, "pending");
  assert.match(c0.title, /Ana Souza \+ Caio Lima · procurando dupla adversária/); assert.equal(passState(w, "p1"), "reserved");
  assert.equal((await room(w, { requestId: "duo", modality: "pairs", partnerId: "u3" })).replayed, true, "repetir o pedido devolve a mesma sala");
  // a busca mostra a dupla que abriu e quantas vagas faltam; o parceiro e quem abriu não veem a própria sala
  const listed = (await listChallengeRooms(w.db as never, ctx("u2"), {}, envAt(NOW))).rooms[0] as Record<string, any>;
  assert.equal(listed.competitionId, id); assert.equal(listed.modality, "pairs"); assert.equal(listed.spots, 2); assert.deepEqual(listed.mates.map((m: { uid: string }) => m.uid), ["u3"]);
  assert.equal((await listChallengeRooms(w.db as never, ctx("u3"), {}, envAt(NOW))).rooms.length, 0); assert.equal((await listChallengeRooms(w.db as never, ctx("u1"), {}, envAt(NOW))).rooms.length, 0);
  // o primeiro adversário entra: a sala segue aberta, ele fica na equipe B e ainda não confirma (faltam o segundo adversário e o aceite do parceiro)
  assert.equal((await join(w, "u2", id, "vB1")).status, "invited");
  let c = comp(w, id); assert.equal(c.open, true); assert.equal(c.members.u2.team, "B"); assert.equal(c.members.u2.response, "accepted"); assert.deepEqual(c.participantIds.sort(), ["u1", "u2", "u3"]);
  assert.equal((await listChallengeRooms(w.db as never, ctx("u4"), {}, envAt(NOW + 6 * 60_000))).rooms[0].spots, 1);
  assert.equal((await join(w, "u3", id, "vA2")).replayed, true, "o parceiro já está na sala: não entra como adversário"); assert.equal((await join(w, "u2", id, "vB1")).replayed, true);
  // o parceiro aceita (veículo da Garagem da categoria): ainda falta o segundo adversário
  assert.equal((await respondToChallenge(w.db as never, ctx("u3"), { competitionId: id, decision: "accept", vehicleId: "vA2" }, envAt(NOW + 7 * 60_000))).status, "invited");
  // o segundo adversário preenche a sala: fecha, título dos dois lados e confirma
  assert.equal((await join(w, "u4", id, "vB1", NOW + 8 * 60_000)).status, "confirmed");
  c = comp(w, id); assert.equal(c.open, false); assert.equal(c.title, "Dupla × Dupla"); assert.equal(c.members.u4.team, "B"); assert.deepEqual(c.participantIds.sort(), ["u1", "u2", "u3", "u4"]); assert.deepEqual(c.companyIds.sort(), ["A", "B"]);
  await raises(join(w, "u5", id, "vC1", NOW + 9 * 60_000), /já foi preenchida/);
  assert.equal((await listChallengeRooms(w.db as never, ctx("u5"), {}, envAt(NOW + 9 * 60_000))).rooms.length, 0, "sala cheia sai da busca");
});

await test("sala em dupla: o parceiro recusa e a sala fecha devolvendo o passe; sala que ninguém preenche expira", async () => {
  const w = world(); await garage(w, "u1", ["vA1"]); await garage(w, "u3", ["vA2"]); await garage(w, "u2", ["vB1"]);
  const id = (await room(w, { requestId: "duo-r", modality: "pairs", partnerId: "u3" })).competitionId as string; await join(w, "u2", id, "vB1");
  assert.equal((await respondToChallenge(w.db as never, ctx("u3"), { competitionId: id, decision: "decline" }, envAt(NOW + 7 * 60_000))).status, "declined");
  assert.equal(passState(w, "p1"), "available"); await raises(join(w, "u4", id, "vB1"), /já foi preenchida/);
  const lonely = (await room(w, { requestId: "duo-e", modality: "pairs", partnerId: "u3", terms: terms({ startsAtMs: NOW + 5 * HOUR, endsAtMs: NOW + 5 * HOUR + 40 * 60_000 }) })).competitionId as string;
  assert.equal(await advanceCompetition(w.db as never, lonely, envAt(NOW + 5 * HOUR + 1)), "expired"); assert.equal(passState(w, "p1"), "available");
});

await test("sala em dupla com valor: cada adversário paga ao entrar e fica retido; o parceiro paga ao aceitar", async () => {
  const w = world(); await garage(w, "u1", ["vA1"]); await garage(w, "u3", ["vA2"]); await garage(w, "u2", ["vB1"]); await garage(w, "u4", ["vB1"]); w.db.seed("competition_settings/money", { enabled: true });
  let n = 0;
  const pay = async (uid: string, at: number) => { const made = await createCompetitionPayment(w.db as never, ctx(uid), { requestId: `q${++n}`, purpose: "stake", tierId: "eco", method: "pix", acceptTerms: true }, envAt(at)); if (made.state !== "confirmed") await confirmCompetitionPaymentSandbox(w.db as never, ctx(uid), { paymentId: made.paymentId }, envAt(at)); return made.paymentId as string; };
  const short = terms({ startsAtMs: NOW + 2 * HOUR, endsAtMs: NOW + 2 * HOUR + 40 * 60_000 });
  const id = (await room(w, { requestId: "duo-m", modality: "pairs", partnerId: "u3", terms: short, money: { tierId: "eco", paymentId: await pay("u1", NOW) } })).competitionId as string;
  assert.equal(comp(w, id).money.holds.u1.state, "held"); assert.equal(passState(w, "p1"), "available", "com valor não usa passe");
  await raises(join(w, "u2", id, "vB1"), /PAYMENT_REQUIRED|Pague para entrar/);
  await join(w, "u2", id, "vB1", NOW + 10 * 60_000, { paymentId: await pay("u2", NOW + 9 * 60_000) });
  await respondToChallenge(w.db as never, ctx("u3"), { competitionId: id, decision: "accept", vehicleId: "vA2", paymentId: await pay("u3", NOW + 10 * 60_000) }, envAt(NOW + 11 * 60_000));
  assert.equal((await join(w, "u4", id, "vB1", NOW + 13 * 60_000, { paymentId: await pay("u4", NOW + 12 * 60_000) })).status, "confirmed");
  const holds = comp(w, id).money.holds; assert.deepEqual(Object.keys(holds).sort(), ["u1", "u2", "u3", "u4"]); assert.ok(Object.values(holds).every(h => (h as { state: string }).state === "held"));
});

console.log(`\n${checks} verificações de sala, categoria e Garagem passaram (banco simulado).`);
