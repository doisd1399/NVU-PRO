import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setDoc, updateDoc, query, limit } from "firebase/firestore";

// Chat de ponta a ponta no emulador: função sendChatMessage (permissões, caixas, avisos, limite) + regras reais do Firestore.
const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require(process.cwd() + "/functions/lib/firebaseAdmin.js");
if (!admin.apps.length) admin.initializeApp({ projectId });
const { sendChatMessage } = require("./lib/chat.js");
const { refreshCompanyAccess } = require("./lib/companyAccess.js");
const { CHAT_RATE_MAX, CHAT_MAX_TEXT } = require("./lib/chatPolicy.js");
const environment = await initializeTestEnvironment({ projectId, firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
const db = admin.firestore();
const send = (data, uid) => sendChatMessage.run(data, { auth: uid ? { uid, token: {} } : undefined });
const failsWith = (promise, code) => assert.rejects(promise, error => { assert.ok(String(error.code).includes(code), `esperado ${code}, veio ${error.code}: ${error.message}`); return true; });
const results = [];
async function test(name, fn) { try { await fn(); results.push("PASS"); console.log(`PASS ${name}`); } catch (error) { results.push("FAIL"); console.error(`FAIL ${name}`, error); } }
const get = path => db.doc(path).get();
const client = uid => environment.authenticatedContext(uid).firestore();

const seed = async () => {
  await environment.clearFirestore();
  const company = (id, owner, extra = {}) => db.doc(`frotas/${id}`).set({ ownerId: owner, userId: owner, companyName: extra.companyName || id, simulatorId: "gto", status: "active", ...extra });
  await company("a", "owner-a", { companyName: "DC Transportes" }); await company("b", "owner-b", { companyName: "CTS" }); await company("z", "owner-z", { companyName: "Arquivada", status: "archived" });
  const user = (id, name, extra = {}) => db.doc(`users/${id}`).set({ name, role: "driver", status: "active", ...extra });
  await user("owner-a", "David Canto", { role: "admin", companyId: "a" }); await user("owner-b", "Dono CTS", { role: "admin", companyId: "b" }); await user("owner-z", "Dono Z", { role: "admin", companyId: "z" });
  await user("adm-a", "Segundo Gestor", { role: "admin", companyId: "a" }); await user("drv-a1", "Caio Lima da Silva", { companyId: "a" }); await user("drv-a2", "Ana Souza", { companyId: "a" });
  await user("drv-b1", "Bia Reis", { companyId: "b" }); await user("stranger", "Estranho");
  const member = (uid, companyId, roles) => db.doc(`companyMembers/${uid}_${companyId}`).set({ userId: uid, companyId, roles, role: roles.includes("admin") ? "admin" : "driver", status: "active" });
  await member("adm-a", "a", ["admin"]); await member("drv-a1", "a", ["driver"]); await member("drv-a2", "a", ["driver"]); await member("drv-b1", "b", ["driver"]);
  for (const [uid, c] of [["owner-a", "a"], ["adm-a", "a"], ["drv-a1", "a"], ["drv-a2", "a"], ["owner-b", "b"], ["drv-b1", "b"], ["owner-z", "z"]]) await refreshCompanyAccess(db, uid, c);
  await db.doc("trabalhos/w1").set({ companyId: "a", driverId: "drv-a1", status: "active", contractName: "BLS - 30" });
  await db.doc("trabalhos/w-other").set({ companyId: "a", driverId: "drv-a2", status: "active", contractName: "Outro" });
};
try {
  await seed();
  const TID = "cd_a_drv-a1";
  await test("gestor escreve ao motorista: mensagem, conversa, caixas, avisos (e nada para quem enviou)", async () => {
    const r = await send({ kind: "company_driver", companyId: "a", driverId: "drv-a1", text: "  Oi Caio, como está o andamento?  " }, "owner-a");
    assert.equal(r.success, true); assert.equal(r.threadId, TID);
    const messages = await db.collection(`chat_threads/${TID}/messages`).get(); assert.equal(messages.size, 1);
    const m = messages.docs[0].data(); assert.deepEqual([m.senderId, m.senderName, m.senderRole, m.text, m.kind], ["owner-a", "David Canto", "manager", "Oi Caio, como está o andamento?", "text"]);
    const thread = (await get(`chat_threads/${TID}`)).data(); assert.deepEqual([...thread.participantIds].sort(), ["adm-a", "drv-a1", "owner-a"]); assert.equal(thread.driverId, "drv-a1"); assert.deepEqual(thread.companyIds, ["a"]);
    const inbox = async uid => (await get(`chat_inbox/${uid}/threads/${TID}`)).data();
    const driver = await inbox("drv-a1"), sender = await inbox("owner-a"), other = await inbox("adm-a");
    assert.deepEqual([driver.unread, sender.unread, other.unread], [1, 0, 1]);
    assert.deepEqual([driver.title, driver.subtitle, driver.peer], ["DC Transportes", "Empresa", { kind: "company", id: "a" }]);
    assert.deepEqual([sender.title, sender.subtitle, sender.peer], ["Caio Silva", "Motorista · DC Transportes", { kind: "driver", id: "drv-a1" }]);
    assert.equal(driver.lastMessage.text, "Oi Caio, como está o andamento?");
    const n = (await get(`notifications/CHAT_${TID}_drv-a1`)).data(); assert.deepEqual([n.userId, n.targetProfile, n.type, n.read], ["drv-a1", "driver", "CHAT_MESSAGE", false]); assert.equal(n.metadata.threadId, TID);
    assert.equal((await get(`notifications/CHAT_${TID}_adm-a`)).data().targetProfile, "corporate"); assert.equal((await get(`notifications/CHAT_${TID}_owner-a`)).exists, false, "quem envia não é avisado");
  });
  await test("o motorista responde à própria empresa: gestores recebem; o contador de quem responde volta a zero", async () => {
    await send({ kind: "company_driver", companyId: "a", text: "Tudo certo, falta pouco." }, "drv-a1");
    const inbox = async uid => (await get(`chat_inbox/${uid}/threads/${TID}`)).data();
    assert.deepEqual([(await inbox("drv-a1")).unread, (await inbox("owner-a")).unread, (await inbox("adm-a")).unread], [0, 1, 2]);
    assert.equal((await db.collection(`chat_threads/${TID}/messages`).get()).size, 2);
    const last = (await inbox("owner-a")).lastMessage; assert.deepEqual([last.text, last.senderId], ["Tudo certo, falta pouco.", "drv-a1"]);
  });
  await test("mensagem sobre um trabalho: só do próprio motorista e empresa; marca kind 'work'", async () => {
    await send({ kind: "company_driver", companyId: "a", driverId: "drv-a1", text: "Pode atualizar o BLS?", jobId: "w1" }, "owner-a");
    const last = (await db.collection(`chat_threads/${TID}/messages`).get()).docs.map(d => d.data()).find(m => m.jobId);
    assert.deepEqual([last.kind, last.jobId, last.workName], ["work", "w1", "BLS - 30"]);
    await failsWith(send({ kind: "company_driver", companyId: "a", driverId: "drv-a1", text: "x", jobId: "w-other" }, "owner-a"), "failed-precondition");
    await failsWith(send({ kind: "company_driver", companyId: "a", driverId: "drv-a1", text: "x", jobId: "nao-existe" }, "owner-a"), "failed-precondition");
  });
  await test("todos podem falar com todos: empresa→motorista de outra empresa, motorista→qualquer empresa, motorista→motorista", async () => {
    // Sem vínculo exigido: o gestor da DC escreve a um motorista de outra empresa e a quem não tem empresa.
    let r = await send({ kind: "company_driver", companyId: "a", driverId: "drv-b1", text: "Olá Bia" }, "owner-a"); assert.equal(r.threadId, "cd_a_drv-b1");
    r = await send({ kind: "company_driver", companyId: "a", driverId: "stranger", text: "Olá" }, "owner-a"); assert.equal(r.threadId, "cd_a_stranger");
    // Motorista escreve a qualquer empresa ativa (inclusive a de outra empresa) como ele mesmo.
    r = await send({ kind: "company_driver", companyId: "b", text: "Oi CTS" }, "drv-a1"); assert.equal(r.threadId, "cd_b_drv-a1");
    r = await send({ kind: "company_driver", companyId: "a", text: "Oi DC" }, "stranger"); assert.equal(r.threadId, "cd_a_stranger");
    assert.equal((await get("chat_inbox/stranger/threads/cd_a_stranger")).data().unread, 0);
    assert.ok((await get("chat_inbox/owner-a/threads/cd_a_stranger")).data().unread >= 1);
    // Motorista ↔ motorista (qualquer empresa), conversa única nos dois sentidos.
    r = await send({ kind: "driver_driver", targetUserId: "drv-b1", text: "Oi Bia, sou o Caio" }, "drv-a1"); assert.equal(r.threadId, "dd_drv-a1_drv-b1");
    const back = await send({ kind: "driver_driver", targetUserId: "drv-a1", text: "Oi Caio!" }, "drv-b1"); assert.equal(back.threadId, "dd_drv-a1_drv-b1");
    assert.equal((await db.collection("chat_threads/dd_drv-a1_drv-b1/messages").get()).size, 2);
    const caio = (await get("chat_inbox/drv-a1/threads/dd_drv-a1_drv-b1")).data(), bia = (await get("chat_inbox/drv-b1/threads/dd_drv-a1_drv-b1")).data();
    assert.deepEqual([caio.title, caio.peer, caio.unread], ["Bia Reis", { kind: "driver", id: "drv-b1" }, 1]); assert.deepEqual([bia.title, bia.peer, bia.unread], ["Caio Silva", { kind: "driver", id: "drv-a1" }, 0]);
  });
  await test("o que continua recusado: falar consigo mesmo, passar por outro, gestor↔gestor da mesma empresa, empresa indisponível, sem login", async () => {
    await failsWith(send({ kind: "company_driver", companyId: "a", driverId: "owner-a", text: "oi" }, "owner-a"), "invalid-argument"); // consigo mesmo
    await failsWith(send({ kind: "company_driver", companyId: "a", driverId: "adm-a", text: "oi" }, "owner-a"), "failed-precondition"); // gestor da própria empresa: use o perfil de motorista
    await failsWith(send({ kind: "driver_driver", targetUserId: "drv-a1", text: "oi" }, "drv-a1"), "invalid-argument");
    await failsWith(send({ kind: "driver_driver", targetUserId: "nao-existe", text: "oi" }, "drv-a1"), "failed-precondition");
    await failsWith(send({ kind: "company_driver", companyId: "a", driverId: "drv-a2", text: "oi" }, "drv-a1"), "permission-denied"); // motorista não fala "como" outro
    await failsWith(send({ kind: "company_driver", companyId: "a", driverId: "drv-a1", text: "oi" }, "stranger"), "permission-denied");
    await failsWith(send({ kind: "company_driver", companyId: "a", driverId: "drv-a1", text: "oi" }, "owner-b"), "permission-denied"); // gestor de outra empresa não fala como a DC
    await failsWith(send({ kind: "company_driver", companyId: "z", text: "oi" }, "drv-a1"), "failed-precondition"); // empresa arquivada
    await failsWith(send({ kind: "company_driver", companyId: "a", text: "oi", jobId: "w1" }, "drv-a1"), "permission-denied"); // só a empresa anexa trabalho
    await failsWith(send({ kind: "company_driver", companyId: "a", driverId: "drv-a1", text: "oi" }, null), "unauthenticated");
  });
  await test("cada mensagem nova gera aviso (um por conversa) e fica pronta para push: notify na mensagem e pushManaged no aviso", async () => {
    const T = "dd_drv-a2_drv-b1";
    await send({ kind: "driver_driver", targetUserId: "drv-b1", text: "primeira" }, "drv-a2");
    const first = (await get(`notifications/CHAT_${T}_drv-b1`)).data();
    assert.deepEqual([first.userId, first.type, first.read, first.pushManaged], ["drv-b1", "CHAT_MESSAGE", false, true]);
    await db.doc(`notifications/CHAT_${T}_drv-b1`).update({ read: true });
    await send({ kind: "driver_driver", targetUserId: "drv-b1", text: "segunda" }, "drv-a2");
    const second = (await get(`notifications/CHAT_${T}_drv-b1`)).data();
    assert.equal(second.read, false, "uma nova mensagem volta a avisar");
    assert.equal((await db.collection("notifications").where("userId", "==", "drv-b1").where("type", "==", "CHAT_MESSAGE").get()).docs.filter(d => d.id.includes(T)).length, 1, "um aviso por conversa");
    const messages = (await db.collection(`chat_threads/${T}/messages`).orderBy("createdAt").get()).docs.map(d => d.data());
    assert.equal(messages.length, 2); for (const m of messages) assert.deepEqual(m.notify.map(n => n.uid), ["drv-b1"]);
    assert.equal((await get(`notifications/CHAT_${T}_drv-a2`)).exists, false, "quem envia não é avisado");
  });
  await test("novos assuntos têm limite por hora (anti-abuso); mensagens numa conversa já aberta não contam", async () => {
    const { CHAT_NEW_THREAD_MAX } = require("./lib/chatPolicy.js");
    await db.doc("chat_limits/drv-a2").delete().catch(() => null);
    for (let n = 0; n < CHAT_NEW_THREAD_MAX + 2; n++) await db.doc(`users/spam-${n}`).set({ name: `Alvo ${n}`, role: "driver", status: "active" });
    // 1 conversa já criada acima (dd com drv-b1): reenviar a ela nunca consome o limite.
    let created = 0, blocked = null;
    for (let n = 0; n < CHAT_NEW_THREAD_MAX + 2; n++) { try { await send({ kind: "driver_driver", targetUserId: `spam-${n}`, text: "oi" }, "drv-a2"); created++; } catch (error) { blocked = error; break; } }
    assert.ok(blocked && String(blocked.code).includes("resource-exhausted"), `o limite de novas conversas é aplicado (criadas=${created}, erro=${blocked?.code} ${blocked?.message})`);
    assert.equal(created, CHAT_NEW_THREAD_MAX);
    await send({ kind: "driver_driver", targetUserId: "drv-b1", text: "conversa já aberta continua liberada" }, "drv-a2");
  });
  await test("empresa ↔ empresa: só gestor; destinatários são os gestores das duas; empresa indisponível recusada", async () => {
    const r = await send({ kind: "company_company", companyId: "a", otherCompanyId: "b", text: "Podemos conversar sobre a parceria?" }, "owner-a");
    assert.equal(r.threadId, "cc_a_b");
    const thread = (await get("chat_threads/cc_a_b")).data(); assert.deepEqual(thread.companyIds, ["a", "b"]); assert.equal(thread.driverId, null); assert.ok(thread.participantIds.includes("owner-b") && thread.participantIds.includes("owner-a"));
    assert.equal((await get("chat_inbox/owner-b/threads/cc_a_b")).data().title, "DC Transportes"); assert.equal((await get("chat_inbox/owner-a/threads/cc_a_b")).data().title, "CTS");
    assert.equal((await get("chat_inbox/owner-b/threads/cc_a_b")).data().unread, 1); assert.equal((await get("chat_inbox/owner-a/threads/cc_a_b")).data().unread, 0);
    await send({ kind: "company_company", companyId: "b", otherCompanyId: "a", text: "Claro!" }, "owner-b"); assert.equal((await get("chat_threads/cc_a_b")).data().participantIds.length >= 3, true);
    await failsWith(send({ kind: "company_company", companyId: "a", otherCompanyId: "b", text: "oi" }, "drv-a1"), "permission-denied");
    await failsWith(send({ kind: "company_company", companyId: "a", otherCompanyId: "a", text: "oi" }, "owner-a"), "invalid-argument");
    await failsWith(send({ kind: "company_company", companyId: "a", otherCompanyId: "z", text: "oi" }, "owner-a"), "failed-precondition");
    await failsWith(send({ kind: "company_company", companyId: "a", otherCompanyId: "nao-existe", text: "oi" }, "owner-a"), "failed-precondition");
  });
  await test("texto vazio, longo demais, tipo inválido e entradas ruins", async () => {
    await failsWith(send({ kind: "company_driver", companyId: "a", driverId: "drv-a1", text: "   " }, "owner-a"), "invalid-argument");
    await failsWith(send({ kind: "company_driver", companyId: "a", driverId: "drv-a1", text: "x".repeat(CHAT_MAX_TEXT + 1) }, "owner-a"), "invalid-argument");
    await failsWith(send({ kind: "outro", companyId: "a", text: "oi" }, "owner-a"), "invalid-argument");
    await failsWith(send({ kind: "company_driver", text: "oi" }, "owner-a"), "invalid-argument");
    assert.deepEqual(await send({ __warm: true }, null), { success: true, warm: true });
  });
  await test("regras: participantes leem; de fora não; ninguém grava conversa/mensagem/caixa pelo cliente", async () => {
    await assertSucceeds(getDocs(query(collection(client("drv-a1"), `chat_threads/${TID}/messages`), limit(10))));
    await assertSucceeds(getDocs(query(collection(client("owner-a"), `chat_threads/${TID}/messages`), limit(10))));
    await assertFails(getDocs(query(collection(client("drv-a2"), `chat_threads/${TID}/messages`), limit(10))));   // outro motorista da mesma empresa
    await assertFails(getDocs(query(collection(client("owner-b"), `chat_threads/${TID}/messages`), limit(10))));  // gestor de outra empresa
    await assertFails(getDocs(query(collection(environment.unauthenticatedContext().firestore(), `chat_threads/${TID}/messages`), limit(10))));
    await assertFails(getDoc(doc(client("drv-a1"), `chat_threads/${TID}`)));
    await assertFails(setDoc(doc(client("drv-a1"), `chat_threads/${TID}/messages/m-forjada`), { senderId: "drv-a1", text: "forjada" }));
    await assertFails(setDoc(doc(client("owner-a"), "chat_threads/cd_a_novo"), { participantIds: ["owner-a"] }));
    await assertFails(setDoc(doc(client("drv-a1"), `chat_inbox/drv-a1/threads/outra`), { unread: 0 }));
    await assertFails(getDoc(doc(client("drv-a1"), "chat_limits/drv-a1")));
  });
  await test("regras: a própria caixa é lida e só o contador pode ser zerado", async () => {
    await assertSucceeds(getDocs(query(collection(client("drv-a1"), "chat_inbox/drv-a1/threads"), limit(20))));
    await assertFails(getDocs(query(collection(client("drv-a2"), "chat_inbox/drv-a1/threads"), limit(20))));
    await assertFails(getDoc(doc(client("owner-b"), `chat_inbox/drv-a1/threads/${TID}`)));
    await assertFails(updateDoc(doc(client("drv-a1"), `chat_inbox/drv-a1/threads/${TID}`), { unread: 5 }));
    await assertFails(updateDoc(doc(client("drv-a1"), `chat_inbox/drv-a1/threads/${TID}`), { title: "Hackeado" }));
    await assertFails(updateDoc(doc(client("drv-a2"), `chat_inbox/drv-a1/threads/${TID}`), { unread: 0 }));
    await assertSucceeds(updateDoc(doc(client("drv-a1"), `chat_inbox/drv-a1/threads/${TID}`), { unread: 0 }));
    assert.equal((await get(`chat_inbox/drv-a1/threads/${TID}`)).data().unread, 0);
  });
  await test("limite de frequência: depois de 20 mensagens no minuto a próxima é recusada com o tempo de espera", async () => {
    await db.doc("chat_limits/owner-b").delete();
    for (let n = 0; n < CHAT_RATE_MAX; n++) await send({ kind: "company_company", companyId: "b", otherCompanyId: "a", text: `m${n}` }, "owner-b");
    await assert.rejects(send({ kind: "company_company", companyId: "b", otherCompanyId: "a", text: "21" }, "owner-b"), error => { assert.ok(String(error.code).includes("resource-exhausted")); assert.ok(error.details.retryAfterMs > 0); return true; });
    await send({ kind: "company_driver", companyId: "a", driverId: "drv-a1", text: "outra pessoa não é afetada" }, "owner-a");
  });
  await test("painel Sênior: quem inspeciona a empresa (sem vínculo) cobra o motorista como a empresa; sem a marca de Sênior continua recusado", async () => {
    await db.doc("users/senior-1").set({ name: "Sênior Teste", role: "senior", roles: ["senior"], status: "active" });
    const asSenior = data => sendChatMessage.run(data, { auth: { uid: "senior-1", token: { senior: true } } });
    const r = await asSenior({ kind: "company_driver", companyId: "a", driverId: "drv-a1", jobId: "w1", text: "Pode atualizar o andamento deste trabalho?" });
    assert.equal(r.success, true); assert.equal(r.threadId, "cd_a_drv-a1");
    const last = (await db.collection("chat_threads/cd_a_drv-a1/messages").orderBy("createdAt", "desc").limit(1).get()).docs[0].data();
    assert.deepEqual([last.senderId, last.senderRole], ["senior-1", "manager"]);
    await failsWith(send({ kind: "company_driver", companyId: "a", driverId: "drv-a1", jobId: "w1", text: "Sem a marca de Sênior" }, "senior-1"), "permission-denied");
  });
} catch (error) { results.push("FAIL"); console.error(error); }
await environment.cleanup();
console.log(`${results.filter(r => r === "PASS").length} passaram, ${results.filter(r => r === "FAIL").length} falharam`);
process.exit(results.includes("FAIL") || results.length === 0 ? 1 : 0);
