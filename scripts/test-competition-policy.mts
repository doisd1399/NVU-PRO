/**
 * Competições — regras puras: condições, estados do passe, classificação (servidor == cliente), semana de pagamento, configurações sem
 * valores inventados, avisos que abrem a competição certa e o que cada pessoa pode fazer na tela.
 */
import assert from "node:assert/strict";
import {
  INVITE_QUOTA, LIMITS, MODALITY_SIZE, SANDBOX_PASS_PRICE_CENTS, effectivePassPrice as serverPrice, assertModalitySize, inviteLimitMessage, inviteQuota, registrationModeOf, changedAspects, consumePass, financeEnvironment as serverEnv, foldName, judgeTrip, normalizeSettings as serverSettings, normalizeTerms, passIdsForOrder, preStartTransition,
  releasePass, reservePass, standingOf as serverStanding, termsFingerprint, vehicleAllowed, weekKeyBRT as serverWeek, type CompetitionLike, type Member,
} from "../functions/src/competitionPolicy.ts";
import {
  maskMoneyInput, finishMoneyInput, hasGoal,
  INVITE_TTL_MS, inviteDeadlineMs, competitionErrorMessage, normalizeSettings as clientSettings, sponsorLink, standingOf as clientStanding, viewerOf, weekKeyBRT as clientWeek, financeEnvironment as clientEnv, normalizeCompetition, effectivePassPrice as clientPrice, SANDBOX_PASS_PRICE_CENTS as clientSandbox,
} from "../src/lib/competitions.ts";
import { competitionNotificationPath, directNotificationPath, notificationDestination } from "../src/lib/notificationNavigation.ts";

let checks = 0;
const test = (name: string, run: () => void) => { run(); checks++; console.log("PASS", name); };
const throws = (fn: () => unknown, pattern: RegExp) => assert.throws(fn, (error: Error) => { assert.match(String(error.message), pattern, `veio: ${error.message}`); return true; });
const NOW = Date.UTC(2026, 10, 30, 15, 0, 0), H = 3_600_000;
const base = { simulatorId: "sim1", tripGoal: 10, startsAtMs: NOW + 2 * H, endsAtMs: NOW + 26 * H, transport: { cargoType: "", notes: "", trailerRule: "any" }, vehicles: { mode: "any", models: [] } };

test("condições: meta, período, reboque e veículos são validados; sem simulador não cria", () => {
  assert.equal(normalizeTerms(base, NOW).tripGoal, 10);
  throws(() => normalizeTerms({ ...base, simulatorId: "" }, NOW), /simulador/);
  assert.equal(normalizeTerms({ ...base, tripGoal: 0 }, NOW).tripGoal, 0, "Mais viagens não tem meta (0 = sem meta)"); assert.equal(normalizeTerms({ ...base, tripGoal: undefined }, NOW).tripGoal, 0); throws(() => normalizeTerms({ ...base, mode: "race", tripGoal: 0 }, NOW), /corrida precisa/); throws(() => normalizeTerms({ ...base, tripGoal: LIMITS.maxTripGoal + 1 }, NOW), /meta/); throws(() => normalizeTerms({ ...base, tripGoal: 1.5 }, NOW), /meta/);
  throws(() => normalizeTerms({ ...base, startsAtMs: NOW + 5 * 60_000 }, NOW), /10 minutos/);
  throws(() => normalizeTerms({ ...base, endsAtMs: base.startsAtMs + 30 * 60_000 }, NOW), /1 hora/); throws(() => normalizeTerms({ ...base, endsAtMs: base.startsAtMs + 31 * 24 * H }, NOW), /30 dias/);
  throws(() => normalizeTerms({ ...base, transport: { ...base.transport, trailerRule: "x" } }, NOW), /reboque/);
  throws(() => normalizeTerms({ ...base, vehicles: { mode: "models", models: [] } }, NOW), /modelos/);
  assert.deepEqual(normalizeTerms({ ...base, vehicles: { mode: "models", models: ["Volvo FH", "volvo fh", ""] } }, NOW).vehicles.models.length, 2, "duplicados só se forem exatamente iguais; o filtro compara por nome sem acento");
});
test("versões: impressão digital estável e o que mudou (horário, condições)", () => {
  const a = normalizeTerms(base, NOW), b = normalizeTerms({ ...base, startsAtMs: base.startsAtMs + H, endsAtMs: base.endsAtMs + H }, NOW), c = normalizeTerms({ ...base, tripGoal: 20 }, NOW);
  assert.equal(termsFingerprint(a), termsFingerprint(normalizeTerms({ ...base }, NOW))); assert.notEqual(termsFingerprint(a), termsFingerprint(b));
  assert.deepEqual(changedAspects(a, b), ["horário"]); assert.deepEqual(changedAspects(a, c), ["condições"]); assert.deepEqual(changedAspects(a, a), []);
  assert.deepEqual(changedAspects(a, normalizeTerms({ ...base, tripGoal: 20, startsAtMs: base.startsAtMs + H, endsAtMs: base.endsAtMs + H }, NOW)), ["horário", "condições"]);
});
test("modalidades: duelo 2, dupla 4, empresas 2 a 4, evento 5 ou 10", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(MODALITY_SIZE).map(([k, v]) => [k, [v.min, v.max]])), { duel: [2, 2], pairs: [4, 4], companies: [2, 4], event: [5, 10] });
  assertModalitySize("companies", 3); throws(() => assertModalitySize("duel", 3), /exatamente 2/); throws(() => assertModalitySize("companies", 5), /2 a 4/);
});
test("passe: reservar → consumir → (liberar só antes de consumir); comandos repetidos não mudam nada", () => {
  const free = { state: "available" as const, competitionId: null };
  const reserved = reservePass(free, "c1"); assert.deepEqual(reserved.next, { state: "reserved", competitionId: "c1" }); assert.equal(reserved.changed, true);
  assert.equal(reservePass(reserved.next, "c1").changed, false); throws(() => reservePass(reserved.next, "c2"), /outro desafio/);
  const used = consumePass(reserved.next, "c1"); assert.equal(used.next.state, "used"); assert.equal(consumePass(used.next, "c1").changed, false);
  throws(() => consumePass(free, "c1"), /não está reservado/); throws(() => consumePass(reserved.next, "c2"), /não está reservado/); throws(() => reservePass(used.next, "c3"), /já foi utilizado/);
  assert.deepEqual(releasePass(reserved.next, "c1").next, { state: "available", competitionId: null }); assert.equal(releasePass(free, "c1").changed, false);
  throws(() => releasePass(used.next, "c1"), /serviço de organização foi prestado/); throws(() => releasePass(reserved.next, "c9"), /outro desafio/);
  assert.deepEqual(passIdsForOrder("po_1", 3), ["po_1_1", "po_1_2", "po_1_3"]);
});
test("estado antes do início: expira, cancela por falta de presença, começa só com todos presentes", () => {
  const m = (uid: string, over: Partial<Member> = {}): Member => ({ uid, name: uid, photoURL: "", companyId: "A", companyName: "A", team: "", representative: false, response: "accepted", acceptedVersion: 1, presenceVersion: 1, presenceAtMs: 1, vehicle: { vehicleId: "v", companyId: "A", name: "v", plate: "", simulatorId: "sim1", registeredAtMs: 1 }, ...over });
  const c = (members: Member[], over: Partial<CompetitionLike> = {}): CompetitionLike => ({ modality: "duel", status: "invited", version: 1, members: Object.fromEntries(members.map(x => [x.uid, x])), companyAuth: {}, terms: normalizeTerms(base, NOW), ...over });
  assert.equal(preStartTransition(c([m("a"), m("b")]), base.startsAtMs, NOW).status, "live");
  assert.equal(preStartTransition(c([m("a"), m("b", { presenceVersion: 0, presenceAtMs: 0, vehicle: null })]), base.startsAtMs + 1, NOW).status, "confirmed");
  assert.equal(preStartTransition(c([m("a"), m("b", { presenceVersion: 0, presenceAtMs: 0, vehicle: null })]), base.startsAtMs + LIMITS.presenceGraceMs, NOW).status, "cancelled");
  assert.equal(preStartTransition(c([m("a"), m("b", { response: "pending", acceptedVersion: 0 })]), NOW + H, NOW).status, "invited");
  assert.equal(preStartTransition(c([m("a"), m("b", { response: "pending", acceptedVersion: 0 })]), NOW + LIMITS.inviteTtlMs, NOW).status, "expired");
  assert.equal(preStartTransition(c([m("a"), m("b", { response: "declined" })]), NOW, NOW).status, "declined");
  assert.equal(preStartTransition(c([m("a"), m("b", { acceptedVersion: 0 })]), NOW + H, NOW).status, "invited", "aceite de versão antiga não vale");
  assert.equal(preStartTransition(c([m("a"), m("b")], { modality: "companies" }), NOW + H, NOW).status, "invited", "empresas: falta a autorização do gestor");
});
test("viagem: dono, período, simulador, reboque, veículo registrado e dupla contagem", () => {
  const terms = normalizeTerms({ ...base, transport: { ...base.transport, trailerRule: "required" } }, NOW);
  const facts = { tripId: "t", driverId: "u1", atMs: base.startsAtMs + H, simulatorId: "sim1", vehicleId: "v1", hasTrailer: true, validated: true, awaiting: false, proMode: true };
  const j = (over: Record<string, unknown> = {}, input: Record<string, unknown> = {}) => judgeTrip({ ...facts, ...over }, { participantId: "u1", terms, windowStartMs: terms.startsAtMs, windowEndMs: terms.endsAtMs, alreadyCounted: false, participantVehicleId: "v1", ...input }).reason;
  assert.equal(judgeTrip(facts, { participantId: "u1", terms, windowStartMs: terms.startsAtMs, windowEndMs: terms.endsAtMs, alreadyCounted: false, participantVehicleId: "v1" }).verdict, "counted");
  assert.equal(j({ driverId: "u2" }), "wrong_driver"); assert.equal(j({}, { alreadyCounted: true }), "already_counted"); assert.equal(j({ proMode: false }), "not_pro_mode", "Print e lançamento manual nunca contam"); assert.equal(j({ atMs: null }), "no_event_time");
  assert.equal(j({ atMs: terms.startsAtMs - 1 }), "outside_period"); assert.equal(j({ atMs: terms.endsAtMs + 1 }), "outside_period"); assert.equal(j({ simulatorId: "sim2" }), "wrong_simulator");
  assert.equal(j({ hasTrailer: false }), "trailer_required"); assert.equal(j({ vehicleId: "v2" }), "vehicle_not_registered");
  assert.equal(j({ validated: false, awaiting: true }), "awaiting_conference"); assert.equal(j({ validated: false, awaiting: false }), "not_validated");
  assert.equal(judgeTrip({ ...facts, validated: false, awaiting: true }, { participantId: "u1", terms, windowStartMs: terms.startsAtMs, windowEndMs: terms.endsAtMs, alreadyCounted: false }).verdict, "awaiting");
});
test("Modo PRO obrigatório: só automação do Android e telemetria do Windows contam; Print e manual não", () => {
  const androidPro = { source: "gto_auto", simpleAutomation: true, receiptEventKey: "ev1", status: "completed", serverValidatedAt: 1 };
  const windowsPro = { source: "gto_auto", telemetryEvidenceVersion: 1, automationSource: "SCS_TELEMETRY_V1", scsTelemetry: { km: 12 }, receiptEventKey: "ev2" };
  assert.equal(registrationModeOf(androidPro, true), "pro"); assert.equal(registrationModeOf(windowsPro, true), "pro");
  assert.equal(registrationModeOf({ ...androidPro, receiptEventKey: "" }, true), "other", "validada sem a marca do servidor não vale");
  assert.equal(registrationModeOf({ ...androidPro, receiptEventKey: "" }, false), "pro", "ainda aguardando conferência vale pelo que o aplicativo declarou");
  for (const print of [{ gtoEntryMode: "print" }, { gtoEntryMode: "PRINT", simpleAutomation: true, receiptEventKey: "x" }, { source: "gto_print" }, { imageHash: "abc" }, { storageReceiptKey: "k" }, { comprovanteUrl: "https://x" }, { ...androidPro, imageHash: "abc" }])
    assert.equal(registrationModeOf(print, true), "print", JSON.stringify(print));
  assert.equal(registrationModeOf({ source: "gto_auto", status: "completed" }, true), "other", "lançamento manual");
  assert.equal(registrationModeOf({}, true), "other"); assert.equal(registrationModeOf(undefined, false), "other"); assert.equal(registrationModeOf({ simpleAutomation: "true" }, false), "other");
});
test("convites: 5 motoristas a cada 30 minutos (janela deslizante); recusa dá o tempo de espera", () => {
  const T = NOW; let q = inviteQuota([], T, 3); assert.ok(q.ok); if (!q.ok) return;
  const second = inviteQuota(q.entries, T + 5 * 60_000, 2); assert.ok(second.ok); if (!second.ok) return; assert.equal(second.used, 5);
  const blocked = inviteQuota(second.entries, T + 10 * 60_000, 1); assert.equal(blocked.ok, false); if (blocked.ok) return;
  assert.equal(blocked.used, 5); assert.equal(blocked.retryAtMs, T + INVITE_QUOTA.windowMs, "libera quando os 3 primeiros saem da janela");
  assert.match(inviteLimitMessage(blocked.used, blocked.retryAtMs, T + 10 * 60_000), /^INVITE_LIMIT: .*5 motoristas.*20 min/);
  assert.equal(competitionErrorMessage({ code: "resource-exhausted", message: "functions/resource-exhausted: INVITE_LIMIT: Você já convidou 5 motoristas nos últimos 30 minutos (o limite é 5). Tente de novo em 20 min." }), "Você já convidou 5 motoristas nos últimos 30 minutos (o limite é 5). Tente de novo em 20 min.");
  assert.ok(inviteQuota(second.entries, T + INVITE_QUOTA.windowMs, 3).ok, "após 30 min os 3 primeiros liberam 3 vagas");
  assert.equal(inviteQuota(second.entries, T + INVITE_QUOTA.windowMs - 1, 3).ok, false);
  assert.equal(inviteQuota([], T, 6).ok, false, "um único pedido acima do limite também é recusado"); assert.ok(inviteQuota([], T, 5).ok);
  assert.ok(inviteQuota([{ atMs: "x", count: 99 }, { atMs: T + 99 * 60_000, count: 9 }, { atMs: T, count: -1 }, null], T, 5).ok, "registros inválidos ou do futuro são ignorados");
});
test("prazo do convite: o app espelha o servidor (72 h) e mostra o menor entre o prazo e o início", () => {
  assert.equal(INVITE_TTL_MS, LIMITS.inviteTtlMs);
  assert.equal(inviteDeadlineMs({ createdAtMs: NOW, terms: { startsAtMs: NOW + 100 * H } } as never), NOW + 72 * H);
  assert.equal(inviteDeadlineMs({ createdAtMs: NOW, terms: { startsAtMs: NOW + 5 * H } } as never), NOW + 5 * H);
});
test("veículo do regulamento: modelo comparado pelo nome (sem acento/caixa); simulador precisa bater", () => {
  const models = normalizeTerms({ ...base, vehicles: { mode: "models", models: ["Volvo FH 540"] } }, NOW);
  assert.equal(vehicleAllowed(models, { vehicleId: "a", simulatorId: "sim1", name: "VOLVO fh 540 (azul)" }, "sim1"), null);
  assert.match(String(vehicleAllowed(models, { vehicleId: "a", simulatorId: "sim1", name: "Scania R" }, "sim1")), /modelos permitidos/);
  assert.match(String(vehicleAllowed(models, { vehicleId: "a", simulatorId: "sim1", name: "Volvo FH 540" }, "sim2")), /simulador/);
  assert.equal(vehicleAllowed(normalizeTerms(base, NOW), { vehicleId: "a", simulatorId: "sim1", name: "" }, "sim1"), null); assert.equal(foldName("Caminhão  São-João"), "caminhao sao joao");
});
test("classificação: 1, 2, 2, 4; empate de líderes é empate; 0 x 0 é empate; o cliente calcula IGUAL ao servidor (varredura)", () => {
  const mk = (n: number, modality: "duel" | "event" | "pairs" | "companies") => Object.fromEntries(Array.from({ length: n }, (_, i) => [`u${i + 1}`, { uid: `u${i + 1}`, name: `N${i + 1}`, photoURL: "", companyId: `C${i % 4}`, companyName: `E${i % 4}`, team: modality === "pairs" ? (i < 2 ? "A" : "B") : "", representative: false, response: "accepted", acceptedVersion: 1, presenceVersion: 1, presenceAtMs: 1, vehicle: null }]));
  const five = { modality: "event" as const, members: mk(5, "event") as never };
  assert.deepEqual(serverStanding(five, { u1: { valid: 5, awaiting: 0, lastTripAtMs: 0, updatedAtMs: 0 }, u2: { valid: 3, awaiting: 0, lastTripAtMs: 0, updatedAtMs: 0 }, u3: { valid: 3, awaiting: 0, lastTripAtMs: 0, updatedAtMs: 0 }, u4: { valid: 1, awaiting: 0, lastTripAtMs: 0, updatedAtMs: 0 } }).map(s => [s.position, s.outcome]), [[1, "win"], [2, "loss"], [2, "loss"], [4, "loss"], [5, "loss"]]);
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let round = 0; round < 300; round++) {
    const modality = (["duel", "event", "pairs", "companies"] as const)[round % 4], n = modality === "duel" ? 2 : modality === "pairs" ? 4 : modality === "event" ? 5 + (round % 2) * 5 : 2 + (round % 3);
    const members = mk(n, modality), progress = Object.fromEntries(Object.keys(members).map(uid => [uid, { valid: Math.floor(rnd() * 4), awaiting: 0, lastTripAtMs: 0, updatedAtMs: 0 }]));
    assert.deepEqual(clientStanding({ modality, members } as never, progress), serverStanding({ modality, members } as never, progress), `rodada ${round}`);
  }
  const zero = serverStanding({ modality: "duel", members: mk(2, "duel") as never }, {}); assert.deepEqual(zero.map(s => s.outcome), ["draw", "draw"]);
});
test("semana de pagamento: segunda a domingo em Brasília (UTC−3); servidor == cliente", () => {
  const cases: [string, string][] = [["2026-11-29T02:59:59Z", "2026-11-23"], ["2026-11-29T03:00:00Z", "2026-11-23"], ["2026-11-30T02:59:59Z", "2026-11-23"], ["2026-11-30T03:00:00Z", "2026-11-30"], ["2026-12-06T23:59:59Z", "2026-11-30"], ["2026-12-07T03:00:00Z", "2026-12-07"]];
  for (const [iso, expected] of cases) { assert.equal(serverWeek(Date.parse(iso)), expected, iso); assert.equal(clientWeek(Date.parse(iso)), expected, iso); }
  assert.equal(LIMITS.minPayoutCents, 2001);
});
test("configurações: sem preço e sem contato por padrão (nada inventado); contato validado; produção real só com provedor", () => {
  const empty = serverSettings({}); assert.deepEqual([empty.passPriceCents, empty.sponsorContact, empty.financeMode, empty.providerConfigured], [null, null, "test", false]);
  assert.deepEqual(clientSettings(undefined), empty);
  throws(() => serverSettings({ passPriceCents: 0 }), /Preço/); throws(() => serverSettings({ passPriceCents: 1.5 }), /Preço/);
  throws(() => serverSettings({ sponsorContact: { kind: "email", value: "sem-arroba" } }), /E-mail/); throws(() => serverSettings({ sponsorContact: { kind: "url", value: "http://x" } }), /https/); throws(() => serverSettings({ sponsorContact: { kind: "whatsapp", value: "123" } }), /WhatsApp/);
  assert.equal(serverEnv(serverSettings({ financeMode: "live" })), "test", "modo real sem provedor configurado continua em testes"); assert.equal(serverEnv(serverSettings({ financeMode: "live", providerConfigured: true })), "live");
  assert.equal(clientEnv(clientSettings({ financeMode: "live" })), "test");
  assert.equal(sponsorLink(null), null); assert.equal(sponsorLink({ label: "x", kind: "email", value: "a@b.co" }), "mailto:a@b.co?subject=Quero%20patrocinar%20um%20evento%20NVU"); assert.match(sponsorLink({ label: "x", kind: "whatsapp", value: "+55 21 99999-0000" })!, /^https:\/\/wa\.me\/5521999990000/);
});
test("avisos abrem a competição CERTA; avisos de outros tipos não mudam", () => {
  const note = (type: string, competitionId: unknown, extra: Record<string, unknown> = {}) => ({ type, userId: "u1", metadata: { competitionId }, targetProfile: "driver", ...extra });
  assert.equal(competitionNotificationPath(note("COMPETITION_INVITE", "ch_abc123"), "driver"), "/driver/competicoes/ch_abc123"); assert.equal(competitionNotificationPath(note("COMPETITION_AUTH", "ch_abc123", { targetProfile: "corporate" }), "admin"), "/admin/competicoes/ch_abc123");
  assert.equal(competitionNotificationPath(note("COMPETITION_INVITE", "../../x"), "driver"), null, "id malformado não vira caminho"); assert.equal(competitionNotificationPath(note("NEW_OPERATION", "ch_1"), "driver"), null);
  assert.equal(competitionNotificationPath(note("COMPETITION_PASS_CREDITED", ""), "driver"), "/driver/competicoes?v=passe", "passe creditado abre a seção Passe"); assert.equal(competitionNotificationPath(note("COMPETITION_PASS_ORDER_CANCELED", ""), "admin"), "/admin/competicoes?v=passe");
  assert.equal(directNotificationPath({ type: "CHAT_MESSAGE", metadata: { threadId: "cd_a_b" } }, "driver"), "/driver/chat/cd_a_b");
  assert.deepEqual(notificationDestination(note("COMPETITION_RESULT", "ev_9"), "u1"), { role: "driver", companyId: "", path: "/driver/competicoes/ev_9", activeTab: undefined });
  assert.equal(notificationDestination({ ...note("COMPETITION_AUTH", "ch_7", { targetProfile: "corporate", companyId: "A" }) }, "u1")!.path, "/admin/competicoes/ch_7");
});
test("tela: quem vê qual botão (aceitar, presença, contestar, autorizar, cancelar) — a decisão final é do servidor", () => {
  const member = (uid: string, over: Record<string, unknown> = {}) => ({ uid, name: uid, photoURL: "", companyId: `co_${uid}`, companyName: uid, team: "", representative: false, response: "pending", acceptedVersion: 0, presenceVersion: 0, presenceAtMs: 0, vehicle: null, ...over });
  const comp = (status: string, over: Record<string, unknown> = {}) => normalizeCompetition("c1", { kind: "challenge", modality: "duel", status, version: 1, createdBy: "a", terms: normalizeTerms(base, NOW), members: { a: member("a", { response: "accepted", acceptedVersion: 1 }), b: member("b") }, participantIds: ["a", "b"], ...over });
  assert.equal(viewerOf(comp("invited"), "b", [], NOW).canRespond, true); assert.equal(viewerOf(comp("invited"), "a", [], NOW).canRespond, false); assert.equal(viewerOf(comp("invited"), "z", [], NOW).member, null);
  assert.equal(viewerOf(comp("invited"), "a", [], NOW).canCancel, true); assert.equal(viewerOf(comp("invited"), "b", [], NOW).canCancel, false); assert.equal(viewerOf(comp("live"), "a", [], NOW).canCancel, false);
  const confirmed = comp("confirmed", { members: { a: member("a", { response: "accepted", acceptedVersion: 1 }), b: member("b", { response: "accepted", acceptedVersion: 1 }) } });
  assert.equal(viewerOf(confirmed, "a", [], NOW).canConfirmPresence, true); assert.equal(viewerOf(comp("invited"), "a", [], NOW).canConfirmPresence, false);
  const result = { status: "preliminary", computedAtMs: NOW, publishedAtMs: NOW, contestUntilMs: NOW + 24 * H, standing: [], tie: false, winnerIds: [], contests: [] };
  assert.equal(viewerOf(comp("preliminary", { result }), "b", [], NOW + H).canContest, true); assert.equal(viewerOf(comp("preliminary", { result }), "b", [], NOW + 25 * H).canContest, false); assert.equal(viewerOf(comp("preliminary", { result }), "z", [], NOW + H).canContest, false);
  const proposal = { id: "p", version: 2, proposedBy: "a", atMs: NOW, terms: normalizeTerms(base, NOW), aspects: ["horário"], replace: [], acceptances: { a: true } };
  assert.equal(viewerOf(comp("invited", { proposal }), "b", [], NOW).needsProposalAnswer, true); assert.equal(viewerOf(comp("invited", { proposal }), "b", [], NOW).canRespond, false); assert.equal(viewerOf(comp("invited", { proposal }), "a", [], NOW).needsProposalAnswer, false);
  const companies = comp("invited", { modality: "companies", companyIds: ["co_a", "co_b"], companyAuth: { co_a: { status: "authorized", byUid: "m", atMs: NOW, version: 1 } } });
  assert.deepEqual(viewerOf(companies, "mgrB", ["co_b"], NOW).managerAuthCompanyIds, ["co_b"]); assert.deepEqual(viewerOf(companies, "mgrA", ["co_a"], NOW).managerAuthCompanyIds, []);
});
test("erros: sem conexão a ação NÃO vale como enviada; mensagem do servidor é mostrada sem prefixos técnicos", () => {
  assert.equal(competitionErrorMessage({ message: "functions/failed-precondition: PASS_REQUIRED: Você precisa de um passe", code: "failed-precondition" }), "Você precisa de um passe");
  assert.equal(competitionErrorMessage({ code: "internal", message: "" }, "Falha"), "Falha");
});
test("preço do passe: o definido pela organização vale; sem ele só o ambiente de TESTES usa o preço simulado; pagamento real nunca assume valor (servidor == cliente)", () => {
  const testMode = { passPriceCents: null, financeMode: "test" as const, providerConfigured: false }, live = { passPriceCents: null, financeMode: "live" as const, providerConfigured: true };
  assert.equal(clientSandbox, SANDBOX_PASS_PRICE_CENTS); assert.equal(serverPrice(testMode), 1000); assert.deepEqual(clientPrice(testMode), { cents: 1000, simulated: true });
  assert.equal(serverPrice({ ...testMode, passPriceCents: 2500 }), 2500); assert.deepEqual(clientPrice({ ...testMode, passPriceCents: 2500 }), { cents: 2500, simulated: true });
  assert.equal(serverPrice(live), null); assert.deepEqual(clientPrice(live), { cents: null, simulated: false }); assert.equal(serverPrice({ ...live, passPriceCents: 1500 }), 1500);
  assert.equal(serverPrice({ passPriceCents: null, financeMode: "live", providerConfigured: false }), 1000, "modo real sem provedor continua sendo ambiente de testes");
  assert.deepEqual(clientPrice(null), { cents: 1000, simulated: true });
});
// ───────────────────────── Corrida, Faturamento e teto de valor ─────────────────────────
const members2 = Object.fromEntries(["u1", "u2", "u3"].map((uid, i) => [uid, { uid, name: `N${i + 1}`, photoURL: "", companyId: `C${i}`, companyName: `E${i}`, team: "", response: "accepted" }]));
const row = (valid: number, over: Record<string, unknown> = {}) => ({ valid, awaiting: 0, lastTripAtMs: 0, updatedAtMs: 0, valueCents: 0, times: [] as number[], ...over });
test("condições: modo (viagens, corrida, faturamento) e teto de valor por viagem são validados", () => {
  const t = normalizeTerms(base, NOW); assert.equal(t.mode, "trips"); assert.equal(t.valueCapCents, null);
  const race = normalizeTerms({ ...base, mode: "race", tripGoal: 5 }, NOW); assert.deepEqual([race.mode, race.tripGoal], ["race", 5]);
  throws(() => normalizeTerms({ ...base, mode: "race", tripGoal: 51 }, NOW), /corrida precisa de 1 a 50/); throws(() => normalizeTerms({ ...base, mode: "xx" }, NOW), /Escolha como se vence/);
  const rev = normalizeTerms({ ...base, mode: "revenue", tripGoal: 10 }, NOW); assert.deepEqual([rev.mode, rev.tripGoal], ["revenue", 0], "faturamento não tem meta de viagens");
  assert.equal(normalizeTerms({ ...base, valueCapCents: 350_000 }, NOW).valueCapCents, 350_000); assert.equal(normalizeTerms({ ...base, valueCapCents: 0 }, NOW).valueCapCents, null); assert.equal(normalizeTerms({ ...base, valueCapCents: "" }, NOW).valueCapCents, null);
  throws(() => normalizeTerms({ ...base, valueCapCents: 50 }, NOW), /valor máximo/); throws(() => normalizeTerms({ ...base, valueCapCents: 1.5 }, NOW), /valor máximo/);
  assert.notEqual(termsFingerprint(t), termsFingerprint(race)); assert.notEqual(termsFingerprint(t), termsFingerprint(normalizeTerms({ ...base, valueCapCents: 350_000 }, NOW)));
  assert.equal(termsFingerprint(t), termsFingerprint(normalizeTerms({ ...base, mode: "trips", valueCapCents: null }, NOW)), "padrão não muda a impressão das versões já existentes");
  assert.deepEqual(changedAspects(t, race), ["condições"]); assert.deepEqual(changedAspects(t, normalizeTerms({ ...base, valueCapCents: 350_000 }, NOW)), ["condições"]);
});
test("viagem: acima do teto não conta; no faturamento viagem sem valor não conta", () => {
  const facts = { tripId: "t", driverId: "u1", atMs: base.startsAtMs + H, simulatorId: "sim1", vehicleId: "v1", hasTrailer: false, validated: true, awaiting: false, proMode: true, valueCents: 100_000 };
  const j = (terms: ReturnType<typeof normalizeTerms>, over: Record<string, unknown> = {}) => judgeTrip({ ...facts, ...over }, { participantId: "u1", terms, windowStartMs: terms.startsAtMs, windowEndMs: terms.endsAtMs, alreadyCounted: false }).reason;
  const capped = normalizeTerms({ ...base, valueCapCents: 100_000 }, NOW), revenue = normalizeTerms({ ...base, mode: "revenue" }, NOW);
  assert.equal(j(capped), "", "no teto exato ainda conta"); assert.equal(j(capped, { valueCents: 100_001 }), "value_above_cap"); assert.equal(j(normalizeTerms(base, NOW), { valueCents: 9_999_999 }), "", "sem teto não bloqueia");
  assert.equal(j(revenue, { valueCents: 0 }), "no_value"); assert.equal(j(revenue), ""); assert.equal(j(normalizeTerms({ ...base, mode: "race", tripGoal: 3 }, NOW), { valueCents: 0 }), "", "corrida e viagens não dependem do valor");
});
test("valor MÍNIMO por viagem: só conta viagem a partir do mínimo (no mínimo exato conta), validado e no fingerprint só quando definido", () => {
  const t = normalizeTerms(base, NOW); assert.equal(t.minValueCents, null);
  assert.equal(normalizeTerms({ ...base, minValueCents: 1_000_000 }, NOW).minValueCents, 1_000_000); assert.equal(normalizeTerms({ ...base, minValueCents: 0 }, NOW).minValueCents, null); assert.equal(normalizeTerms({ ...base, minValueCents: "" }, NOW).minValueCents, null);
  throws(() => normalizeTerms({ ...base, minValueCents: 50 }, NOW), /valor mínimo/); throws(() => normalizeTerms({ ...base, minValueCents: 1.5 }, NOW), /valor mínimo/);
  throws(() => normalizeTerms({ ...base, minValueCents: 500_000, valueCapCents: 300_000 }, NOW), /mínimo por viagem não pode ser maior/);
  assert.equal(termsFingerprint(t), termsFingerprint(normalizeTerms({ ...base, minValueCents: null }, NOW)), "sem mínimo a impressão das versões já existentes não muda");
  assert.notEqual(termsFingerprint(t), termsFingerprint(normalizeTerms({ ...base, minValueCents: 1_000_000 }, NOW)));
  assert.deepEqual(changedAspects(t, normalizeTerms({ ...base, minValueCents: 1_000_000 }, NOW)), ["condições"]);
  // Remarcação parcial herda o mínimo atual; enviar null o retira.
  const withMin = normalizeTerms({ ...base, minValueCents: 1_000_000 }, NOW);
  assert.equal(normalizeTerms({ startsAtMs: base.startsAtMs + H }, NOW, withMin).minValueCents, 1_000_000); assert.equal(normalizeTerms({ minValueCents: null }, NOW, withMin).minValueCents, null);
  const facts = { tripId: "t", driverId: "u1", atMs: base.startsAtMs + H, simulatorId: "sim1", vehicleId: "v1", hasTrailer: false, validated: true, awaiting: false, proMode: true, valueCents: 1_000_000 };
  const j = (terms: ReturnType<typeof normalizeTerms>, over: Record<string, unknown> = {}) => judgeTrip({ ...facts, ...over }, { participantId: "u1", terms, windowStartMs: terms.startsAtMs, windowEndMs: terms.endsAtMs, alreadyCounted: false }).reason;
  assert.equal(j(withMin), "", "no mínimo exato (R$ 10.000,00) conta"); assert.equal(j(withMin, { valueCents: 1_500_000 }), "", "acima do mínimo conta");
  assert.equal(j(withMin, { valueCents: 999_999 }), "value_below_min", "um centavo abaixo não conta"); assert.equal(j(withMin, { valueCents: 0 }), "value_below_min", "sem valor lido fica abaixo do mínimo");
  assert.equal(j(normalizeTerms(base, NOW), { valueCents: 1 }), "", "sem mínimo nada é barrado");
  // O desafio antigo com teto continua valendo; mínimo e teto juntos formam uma faixa.
  const band = normalizeTerms({ ...base, minValueCents: 500_000, valueCapCents: 1_500_000 }, NOW);
  assert.equal(j(band, { valueCents: 400_000 }), "value_below_min"); assert.equal(j(band, { valueCents: 1_000_000 }), ""); assert.equal(j(band, { valueCents: 1_500_001 }), "value_above_cap");
});
test("classificação: Faturamento ordena pelo total (não pela quantidade); só aparece o total da disputa", () => {
  const terms = { mode: "revenue" as const, tripGoal: 0 }, c = { modality: "event" as const, members: members2 as never, terms };
  const out = serverStanding(c, { u1: row(5, { valueCents: 200_000 }), u2: row(2, { valueCents: 900_000 }), u3: row(2, { valueCents: 900_000 }) });
  assert.deepEqual(out.map(e => [e.id, e.position, e.outcome]), [["u2", 1, "draw"], ["u3", 1, "draw"], ["u1", 3, "loss"]], "mais viagens com menos faturamento fica atrás; empate de total é empate");
  assert.deepEqual(serverStanding(c, { u1: row(5, { valueCents: 200_000 }), u2: row(9, { valueCents: 100 }) }).map(e => [e.id, e.outcome]).slice(0, 2), [["u1", "win"], ["u2", "loss"]]);
  assert.deepEqual(serverStanding(c, { u1: row(3), u2: row(1) }).map(e => e.outcome), ["draw", "draw", "draw"], "ninguém faturou = empate");
  assert.equal(out[0].valueCents, 900_000);
});
test("classificação: Corrida vence quem chega primeiro à meta; quem não chegou ordena por viagens e por quem fez a última antes", () => {
  const terms = { mode: "race" as const, tripGoal: 3 }, c = { modality: "event" as const, members: members2 as never, terms };
  const out = serverStanding(c, { u1: row(3, { times: [10, 20, 400], lastTripAtMs: 400 }), u2: row(3, { times: [30, 40, 300], lastTripAtMs: 300 }), u3: row(2, { times: [5, 6], lastTripAtMs: 6 }) });
  assert.deepEqual(out.map(e => [e.id, e.position, e.outcome]), [["u2", 1, "win"], ["u1", 2, "loss"], ["u3", 3, "loss"]], "u2 chegou às 300, u1 às 400");
  assert.equal(out[0].finishedAtMs, 300); assert.equal(out[2].finishedAtMs, 0);
  const none = serverStanding(c, { u1: row(2, { times: [10, 50], lastTripAtMs: 50 }), u2: row(2, { times: [20, 30], lastTripAtMs: 30 }), u3: row(1, { times: [1], lastTripAtMs: 1 }) });
  assert.deepEqual(none.map(e => e.id), ["u2", "u1", "u3"], "ninguém chegou: mais viagens e, no empate, quem completou primeiro");
  assert.equal(serverStanding(c, { u1: row(3, { times: [1, 2, 3], lastTripAtMs: 3 }), u2: row(3, { times: [1, 2, 3], lastTripAtMs: 3 }) })[0].outcome, "draw", "mesma hora de chegada empata");
  const pairs = serverStanding({ modality: "pairs", terms, members: { u1: { ...members2.u1, team: "A" }, u2: { ...members2.u2, team: "A" }, u3: { ...members2.u3, team: "B" } } as never }, { u1: row(1, { times: [10], lastTripAtMs: 10 }), u2: row(2, { times: [20, 30], lastTripAtMs: 30 }), u3: row(3, { times: [5, 6, 7], lastTripAtMs: 7 }) });
  assert.deepEqual([pairs[0].id, pairs[0].finishedAtMs], ["team_B", 7], "a dupla soma as viagens dos dois; a chegada é a 3ª viagem da dupla");
  assert.equal(pairs[1].finishedAtMs, 30, "dupla A: 10, 20, 30 → chegou às 30");
});
test("classificação com modos: o cliente calcula IGUAL ao servidor (varredura em todos os modos)", () => {
  let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const mk = (n: number, modality: string) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`u${i + 1}`, { uid: `u${i + 1}`, name: `N${i + 1}`, photoURL: "", companyId: `C${i % 4}`, companyName: `E${i % 4}`, team: modality === "pairs" ? (i % 2 ? "B" : "A") : "", response: "accepted" }]));
  for (let round = 0; round < 400; round++) {
    const modality = (["duel", "event", "pairs", "companies"] as const)[round % 4], n = modality === "duel" ? 2 : modality === "pairs" ? 4 : modality === "event" ? 5 + (round % 2) * 5 : 2 + (round % 3);
    const mode = (["trips", "race", "revenue"] as const)[round % 3], goal = 1 + Math.floor(rnd() * 5), members = mk(n, modality);
    const progress = Object.fromEntries(Object.keys(members).map(uid => { const count = Math.floor(rnd() * 5), times = Array.from({ length: count }, () => 1 + Math.floor(rnd() * 6)).sort((a, b) => a - b); return [uid, row(count, { valueCents: Math.floor(rnd() * 4) * 1000, times, lastTripAtMs: times[times.length - 1] ?? 0 })]; }));
    const c = { modality, members, terms: { mode, tripGoal: mode === "revenue" ? 0 : goal } } as never;
    assert.deepEqual(clientStanding(c, progress), serverStanding(c, progress), `rodada ${round} (${mode})`);
  }
});
test("app: competição sem modo guardado é lida como Mais viagens, sem teto", () => {
  const legacy = normalizeCompetition("c1", { terms: { simulatorId: "sim1", tripGoal: 4, startsAtMs: 1, endsAtMs: 2, transport: {}, vehicles: {} } } as never);
  assert.deepEqual([legacy.terms.mode, legacy.terms.valueCapCents], ["trips", null]);
  const modern = normalizeCompetition("c2", { terms: { simulatorId: "sim1", tripGoal: 0, mode: "revenue", valueCapCents: 250000, startsAtMs: 1, endsAtMs: 2, transport: {}, vehicles: {} } } as never);
  assert.deepEqual([modern.terms.mode, modern.terms.valueCapCents], ["revenue", 250000]);
});
test("valor do teto: pontos de milhar e vírgula ao digitar (25000 → 25.000, depois 25.000,00)", () => {
  assert.equal(maskMoneyInput("25000"), "25.000"); assert.equal(maskMoneyInput("1500000"), "1.500.000"); assert.equal(maskMoneyInput("25000,5"), "25.000,5"); assert.equal(maskMoneyInput("25000,567"), "25.000,56");
  assert.equal(maskMoneyInput("abc"), ""); assert.equal(maskMoneyInput("R$ 3.500,00"), "3.500,00"); assert.equal(maskMoneyInput("007"), "7"); assert.equal(maskMoneyInput(",5"), "0,5");
  assert.equal(finishMoneyInput("25000"), "25.000,00"); assert.equal(finishMoneyInput("25.000,5"), "25.000,50"); assert.equal(finishMoneyInput(""), ""); assert.equal(finishMoneyInput("0,5"), "0,50");
  assert.equal(hasGoal({ mode: "trips", tripGoal: 0 }), false); assert.equal(hasGoal({ mode: "trips", tripGoal: 10 }), true); assert.equal(hasGoal({ mode: "race", tripGoal: 3 }), true); assert.equal(hasGoal({ mode: "revenue", tripGoal: 0 }), false);
});
console.log(`\n${checks} verificações de regras de Competições passaram.`);
