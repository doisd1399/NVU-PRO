// Testes CONTROLADOS do chat no cliente (lógica pura + contratos): ids iguais aos do servidor, quem pode falar com quem, listas e avisos.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dayLabel, listTime, normalizeInboxThread, normalizeMessage, previewLine, profilePath, resolveTarget, threadIdCompanyCompany, threadIdCompanyDriver, threadIdDriverDriver, visibleThreads, withDaySeparators, type ChatMessage, type InboxThread } from "../src/lib/chat.ts";
import { inferNotificationTargetProfile, isNotificationVisibleForContext } from "../src/lib/notificationScope.ts";
import { chatNotificationPath, notificationDestination } from "../src/lib/notificationNavigation.ts";
import { cleanChatText, CHAT_MAX_TEXT, CHAT_RATE_MAX, CHAT_RATE_WINDOW_MS, previewOf, rateDecision, shortName, threadIdCompanyCompany as serverCC, threadIdCompanyDriver as serverCD } from "../functions/src/chatPolicy.ts";

const read = (p: string) => readFileSync(p, "utf8");
const NOW = Date.UTC(2026, 10, 16, 15, 0, 0);

test("identificadores da conversa são idênticos no cliente e no servidor (e a ordem das empresas não importa)", () => {
  assert.equal(threadIdCompanyDriver("a", "d1"), serverCD("a", "d1")); assert.equal(threadIdCompanyDriver("a", "d1"), "cd_a_d1");
  assert.equal(threadIdCompanyCompany("b", "a"), "cc_a_b"); assert.equal(threadIdCompanyCompany("a", "b"), serverCC("b", "a"));
});
test("com quem cada um pode falar: gestor→motorista, gestor→outra empresa, motorista→só a própria empresa", () => {
  const admin = { role: "admin" as const, companyId: "a", userId: "owner" }, driver = { role: "driver" as const, companyId: "a", userId: "d1" };
  const toDriver = resolveTarget(admin, { kind: "driver", id: "d9", name: "Ana" }); assert.ok(toDriver.ok && toDriver.threadId === "cd_a_d9" && toDriver.send.kind === "company_driver" && toDriver.send.driverId === "d9");
  const toCompany = resolveTarget(admin, { kind: "company", id: "b", name: "CTS" }); assert.ok(toCompany.ok && toCompany.threadId === "cc_a_b" && toCompany.send.otherCompanyId === "b");
  assert.equal(resolveTarget(admin, { kind: "company", id: "a", name: "Minha" }).ok, false, "gestor não conversa com a própria empresa");
  const own = resolveTarget(driver, { kind: "company", id: "a", name: "DC" }); assert.ok(own.ok && own.threadId === "cd_a_d1" && own.send.driverId === undefined);
  // Todos falam com todos: a identidade segue o perfil ativo (empresa para o empresário, pessoa para o motorista).
  const toOtherCompany = resolveTarget(driver, { kind: "company", id: "b", name: "CTS" }); assert.ok(toOtherCompany.ok && toOtherCompany.threadId === "cd_b_d1" && toOtherCompany.send.companyId === "b" && toOtherCompany.send.driverId === undefined, "motorista fala com qualquer empresa");
  const toPerson = resolveTarget(driver, { kind: "driver", id: "d2", name: "Colega" }); assert.ok(toPerson.ok && toPerson.kind === "driver_driver" && toPerson.threadId === threadIdDriverDriver("d1", "d2") && toPerson.send.targetUserId === "d2", "motorista fala com motorista");
  assert.equal(threadIdDriverDriver("d2", "d1"), threadIdDriverDriver("d1", "d2"), "mesma conversa nos dois sentidos");
  assert.equal(resolveTarget(driver, { kind: "driver", id: "d1", name: "Eu" }).ok, false, "não há conversa consigo mesmo");
  assert.equal(resolveTarget({ ...admin, companyId: "" }, { kind: "driver", id: "d9", name: "Ana" }).ok, false, "sem empresa ativa");
});
test("texto do servidor: limpa controles, limita tamanho, não aceita vazio; prévia curta", () => {
  assert.equal(cleanChatText("  oi\r\n\r\n\r\n\r\ntudo bem?\u0007 "), "oi\n\ntudo bem?"); assert.equal(cleanChatText("   "), null); assert.equal(cleanChatText(42), null);
  assert.equal(cleanChatText("x".repeat(CHAT_MAX_TEXT)), "x".repeat(CHAT_MAX_TEXT)); assert.equal(cleanChatText("x".repeat(CHAT_MAX_TEXT + 1)), null);
  assert.equal(previewOf("a\n\nb   c"), "a b c"); assert.ok(previewOf("y".repeat(300)).length <= 160 && previewOf("y".repeat(300)).endsWith("…")); assert.equal(shortName("caio LIMA da silva"), "Caio Silva"); assert.equal(shortName(""), "Usuário");
});
test("limite de frequência: janela de 60 s, até 20 mensagens, depois renova", () => {
  let state: { windowStartMs: number; count: number } | undefined, t = NOW;
  for (let n = 0; n < CHAT_RATE_MAX; n++) { const d = rateDecision(state, t + n); assert.equal(d.allowed, true); state = d.next; }
  const denied = rateDecision(state, t + 1000); assert.equal(denied.allowed, false); assert.ok(denied.retryAfterMs > 0 && denied.retryAfterMs <= CHAT_RATE_WINDOW_MS);
  assert.equal(rateDecision(state, t + CHAT_RATE_WINDOW_MS + 1).allowed, true, "nova janela"); assert.equal(rateDecision(state, t - 5000).allowed, true, "relógio voltou: renova sem travar");
});
test("normalização das linhas do Firestore: descarta o que está incompleto", () => {
  assert.equal(normalizeInboxThread("t", { kind: "x" }), null); assert.equal(normalizeInboxThread("t", { kind: "company_driver", peer: { kind: "driver" } }), null);
  const row = normalizeInboxThread("t1", { kind: "company_driver", title: "DC", subtitle: "Empresa", peer: { kind: "company", id: "a" }, unread: 2.7, lastMessage: { text: "oi", senderId: "u", senderName: "U" }, lastMessageAt: { toMillis: () => NOW } })!;
  assert.deepEqual([row.title, row.unread, row.lastMessageAtMs, row.peer.id], ["DC", 2, NOW, "a"]); assert.equal(previewLine(row, "u"), "Você: oi"); assert.equal(previewLine(row, "x"), "oi");
  assert.equal(normalizeMessage("m", { text: 5, senderId: "u" }), null); assert.equal(normalizeMessage("m", { text: "oi" }), null);
  const m = normalizeMessage("m", { text: "oi", senderId: "u", senderRole: "driver", jobId: "w1", workName: "BLS", kind: "work", createdAt: { seconds: NOW / 1000 } })!; assert.deepEqual([m.kind, m.jobId, m.createdAtMs, m.senderRole], ["work", "w1", NOW, "driver"]);
});
test("datas: hora hoje, 'Ontem', dd/mm; separadores por dia em ordem cronológica", () => {
  assert.match(listTime(NOW - 3_600_000, NOW), /^\d{2}:\d{2}$/); assert.equal(listTime(NOW - 86_400_000, NOW), "Ontem"); assert.match(listTime(NOW - 5 * 86_400_000, NOW), /^\d{2}\/\d{2}$/); assert.equal(listTime(0, NOW), "");
  assert.equal(dayLabel(NOW, NOW), "Hoje");
  const msg = (id: string, at: number): ChatMessage => ({ id, senderId: "u", senderName: "U", senderCompanyId: "a", senderRole: "manager", text: id, kind: "text", createdAtMs: at });
  const items = withDaySeparators([msg("c", NOW), msg("a", NOW - 2 * 86_400_000), msg("b", NOW - 2 * 86_400_000 + 60_000)], NOW);
  assert.deepEqual(items.map(i => i.type === "day" ? "day" : i.message.id), ["day", "a", "b", "day", "c"]);
});
test("aviso de mensagem leva direto à conversa (empresário e motorista); outros tipos não mudam de destino", () => {
  const rec = (extra: Record<string, unknown> = {}) => ({ userId: "u1", type: "CHAT_MESSAGE", targetProfile: "driver", companyId: "a", metadata: { threadId: "cd_a_u1" }, ...extra });
  assert.equal(chatNotificationPath(rec(), "driver"), "/driver/chat/cd_a_u1"); assert.equal(chatNotificationPath(rec(), "admin"), "/admin/chat/cd_a_u1");
  assert.equal(chatNotificationPath(rec({ metadata: { threadId: "../../x" } }), "driver"), null, "id malicioso é ignorado"); assert.equal(chatNotificationPath(rec({ type: "SYSTEM" }), "driver"), null);
  assert.equal(notificationDestination(rec(), "u1")!.path, "/driver/chat/cd_a_u1"); assert.equal(notificationDestination(rec({ targetProfile: "corporate" }), "u1")!.path, "/admin/chat/cd_a_u1");
  assert.equal(notificationDestination(rec({ type: "NEW_OPERATION", metadata: {} }), "u1")!.path, "/driver");
});
test("contratos: rotas do assistente e do chat nos dois perfis, atalhos no menu, leitura só pela caixa própria, envio só pela função", () => {
  const app = read("src/App.tsx");
  for (const path of ["assistente", "chat", "chat/:threadId"]) assert.equal((app.match(new RegExp(`path="${path}"`, "g")) ?? []).length, 2, `${path} nos dois perfis`);
  const menu = read("src/components/GlobalMenu.tsx"); assert.match(menu, /<MenuShortcuts base=\{isCompany \? "\/admin" : "\/driver"\}/); assert.doesNotMatch(menu, /VoiceAssistantSettings/);
  const shortcuts = read("src/components/MenuShortcuts.tsx"); assert.match(shortcuts, /`\$\{base\}\/assistente`/); assert.match(shortcuts, /`\$\{base\}\/chat`/);
  const service = read("src/services/chatService.ts"); assert.match(service, /collection\(db, "chat_inbox", userId, "threads"\)/); assert.match(service, /"sendChatMessage"/);
  assert.doesNotMatch(service, /setDoc|addDoc|deleteDoc/, "o cliente nunca grava conversa ou mensagem"); assert.match(service, /\{ unread: 0 \}/);
  assert.match(read("src/lib/callableRegions.ts"), /"sendChatMessage"/); assert.match(read("functions/src/index.ts"), /sendChatMessage[^;]*"\.\/chat"/);
  const rules = read("firestore.rules"); assert.match(rules, /match \/chat_threads\/\{threadId\}[\s\S]*allow read, write: if false/); assert.match(rules, /request\.resource\.data\.unread == 0/);
});

test("v104: Perfil abre a página certa (motorista/empresa) conforme quem olha", () => {
  assert.equal(profilePath("admin", { kind: "driver", id: "d1" }), "/admin/motorista/d1");
  assert.equal(profilePath("driver", { kind: "driver", id: "d1" }), "/driver/motorista/d1", "mesma página de perfil para todos (não a pública antiga)");
  assert.equal(profilePath("admin", { kind: "company", id: "b" }), "/admin/empresa/b");
  assert.equal(profilePath("driver", { kind: "company", id: "a" }), "/driver/empresa/a");
});

test("v104: rotas de perfil de empresa, card do ranking e contador de RH existem no código", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.equal((app.match(/path="empresa\/:id"/g) || []).length, 2, "rota nas duas áreas (admin e driver)");
  const ranking = readFileSync(new URL("../src/pages/RankingGlobal.tsx", import.meta.url), "utf8");
  assert.ok(ranking.includes("onViewProfile=") && ranking.includes("onMessage=") && !ranking.includes('rankingType !== "entre" && selectedParticipant'), "ranking entre empresas abre o card com Ver perfil/Mensagem");
  const dash = readFileSync(new URL("../src/components/admin/management/ManagementDashboard.tsx", import.meta.url), "utf8");
  assert.ok(dash.includes("hrPending") && dash.includes("nvu-central-count-warn"), "contador de pendências no botão de RH");
  const rec = readFileSync(new URL("../src/pages/admin/fleet/RecruitmentTab.tsx", import.meta.url), "utf8");
  assert.ok(!rec.includes("Veículo Principal") && !rec.includes("Veículo Secundário"), "RH sem veículo principal/secundário");
});

test("v104: avisos de parceria/recompensa (targetProfile \"admin\" no servidor) aparecem para o gestor e não para o motorista", () => {
  const record = { userId: "u1", companyId: "a", type: "PARTNERSHIP_OFFER", targetProfile: "admin" } as any;
  assert.equal(inferNotificationTargetProfile(record), "corporate");
  assert.equal(isNotificationVisibleForContext(record, { userId: "u1", activeRole: "admin", activeCompanyId: "a" }), true, "gestor vê");
  assert.equal(isNotificationVisibleForContext(record, { userId: "u1", activeRole: "driver", activeCompanyId: "a" }), false, "no papel de motorista não");
  assert.equal(isNotificationVisibleForContext({ ...record, targetProfile: "corporate" }, { userId: "u1", activeRole: "admin", activeCompanyId: "a" }), true);
  assert.equal(inferNotificationTargetProfile({ userId: "u1", type: "REWARD_OFFER", targetProfile: "driver" } as any), "driver", "o valor driver continua valendo");
  assert.equal(notificationDestination(record, "u1")!.path, "/admin/parcerias", "oferta de parceria abre Parcerias");
  assert.equal(notificationDestination({ ...record, type: "REWARD_CAP" }, "u1")!.path, "/admin/fleet");
});

test("v105: conversas do perfil ativo (empresa × pessoa) e rotas de perfil unificadas", () => {
  const t = (id: string, kind: InboxThread["kind"], peerKind: "driver" | "company", companyId: string): InboxThread => ({ threadId: id, kind, title: id, subtitle: "", photoURL: "", companyId, peer: { kind: peerKind, id: "x" }, lastMessage: null, lastMessageAtMs: 0, unread: 1 });
  const all = [t("cd1", "company_driver", "driver", "a"), t("cd2", "company_driver", "company", "b"), t("cc", "company_company", "company", "a"), t("dd", "driver_driver", "driver", ""), t("cdOther", "company_driver", "driver", "z")];
  assert.deepEqual(visibleThreads(all, "admin", "a").map(x => x.threadId), ["cd1", "cc"], "empresário vê a empresa ativa");
  assert.deepEqual(visibleThreads(all, "driver", "a").map(x => x.threadId), ["cd2", "dd"], "motorista vê as conversas como pessoa");
  assert.deepEqual(visibleThreads(all, "admin", "").map(x => x.threadId), ["cd1", "cc", "cdOther"], "sem empresa definida (menu): todas as da empresa");
  assert.equal(normalizeInboxThread("dd_a_b", { kind: "driver_driver", peer: { kind: "driver", id: "b" } })?.kind, "driver_driver");
});

test("v109: aviso de foto do veículo abre a operação em andamento do motorista", () => {
  const record = { userId: "u1", type: "VEHICLE_PHOTO_REQUIRED", targetProfile: "driver", companyId: "a", metadata: { jobId: "j1" } };
  assert.equal(notificationDestination(record, "u1")!.path, "/driver/profile?current=1");
  assert.equal(notificationDestination(record, "outro"), null, "só quem recebeu abre");
});
