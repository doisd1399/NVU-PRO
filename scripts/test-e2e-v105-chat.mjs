// v105 — chat entre todos (motorista↔motorista, empresa↔motorista, empresa↔empresa, motorista↔empresa de fora), aviso por mensagem,
// push por mensagem (gatilho real no emulador), busca no diretório e botão voltar — no app REAL contra emuladores.
import { createRequire } from "node:module";
import { startApp, startBrowser, openUser, shotDir } from "./e2e/harness.mjs";
import { seedScenario, PROJECT } from "./e2e/seed.mjs";
import { assert, bodyText, enterRole, go, waitText, makeRunner, shot } from "./e2e/lib.mjs";

const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require(process.cwd() + "/functions/lib/firebaseAdmin.js");
if (!admin.apps.length) admin.initializeApp({ projectId: PROJECT });
await seedScenario({ admin });
const db = admin.firestore();
const pages = {};
const server = await startApp(), browser = await startBrowser(), dir = shotDir("v105-chat");
const { test, summary } = makeRunner(async name => {
  for (const [who, page] of Object.entries(pages)) {
    try { console.log(`  [${who}] ${page.url()} :: ${(await page.evaluate(() => document.body.innerText)).replace(/\s+/g, " ").slice(0, 400)}`); await page.screenshot({ path: `${dir}/FAIL-${who}-${name.slice(0, 20).replace(/\W+/g, "_")}.png` }); } catch { /* diagnóstico */ }
  }
});
const errors = [];
const until = async (fn, label, timeout = 25_000) => { const started = Date.now(); for (;;) { const value = await fn(); if (value) return value; if (Date.now() - started > timeout) throw new Error(`Tempo esgotado: ${label}`); await new Promise(resolve => setTimeout(resolve, 400)); } };
const inboxOf = async (uid, threadId) => (await db.doc(`chat_inbox/${uid}/threads/${threadId}`).get()).data();
const sendFromThread = async (page, text) => { await page.getByLabel("Mensagem", { exact: true }).fill(text); await page.getByRole("button", { name: "Enviar mensagem" }).click(); await waitText(page, text); };
const openDirectory = async (page, term) => {
  await page.getByRole("tab", { name: /Diretório/ }).click();
  await page.getByLabel("Buscar no diretório").fill(term);
};
try {
  const david = await openUser(browser, "david", { errors }); await david.page.waitForTimeout(1500); await enterRole(david.page, "Administrador");
  const thiago = await openUser(browser, "thiago", { role: "driver", companyId: "matecom", errors }); await thiago.page.waitForTimeout(1500);
  pages.david = david.page; pages.thiago = thiago.page;

  await test("empresa (David, admin) encontra um motorista de OUTRA empresa pela busca e envia mensagem", async () => {
    await go(david.page, "/admin/chat", 2000); await openDirectory(david.page, "Thiago");
    const section = david.page.locator('section[aria-label="Motoristas"]');
    await section.getByText(/Thiago/).first().waitFor({ timeout: 25_000 });
    await section.getByRole("button", { name: /Enviar mensagem para Thiago/ }).first().click();
    await david.page.waitForURL(/\/admin\/chat\/cd_dc_thiago$/, { timeout: 20_000 });
    await sendFromThread(david.page, "Olá Thiago, vamos conversar sobre uma parceria?");
    await shot(dir, david.page, "01-david-envia-ao-thiago");
    const notice = await until(async () => (await db.doc("notifications/CHAT_cd_dc_thiago_thiago").get()).data(), "aviso para o Thiago");
    assert.deepEqual([notice.userId, notice.type, notice.read, notice.pushManaged], ["thiago", "CHAT_MESSAGE", false, true]);
    assert.equal((await inboxOf("thiago", "cd_dc_thiago")).unread, 1);
  });

  await test("o motorista (Thiago) vê a conversa e o contador na lista, abre (zera o contador e o aviso) e responde; David recebe", async () => {
    await go(thiago.page, "/driver/chat", 2500);
    await thiago.page.getByRole("button", { name: /DC Transportes/ }).first().waitFor({ timeout: 25_000 });
    await thiago.page.locator(`.nvu-chat-row-meta [aria-label="1 não lida(s)"]`).first().waitFor({ timeout: 10_000 });
    await shot(dir, thiago.page, "02-thiago-lista-com-nao-lida");
    await thiago.page.getByRole("button", { name: /DC Transportes/ }).first().click();
    await waitText(thiago.page, "vamos conversar sobre uma parceria");
    await until(async () => (await inboxOf("thiago", "cd_dc_thiago")).unread === 0, "contador zerado");
    await until(async () => (await db.doc("notifications/CHAT_cd_dc_thiago_thiago").get()).get("read") === true, "aviso lido ao abrir a conversa");
    await sendFromThread(thiago.page, "Claro, David! Pode falar.");
    // David já está com esta conversa aberta: o app dele zera o contador na hora (é o que a cena seguinte confere). Aqui basta a entrega.
    await until(async () => (await inboxOf("david", "cd_dc_thiago"))?.lastMessage?.senderId === "thiago", "David recebeu");
    await until(async () => (await db.doc("notifications/CHAT_cd_dc_thiago_david").get()).exists, "aviso para o David");
    await shot(dir, thiago.page, "03-thiago-responde");
  });

  await test("PUSH: cada mensagem disparou o gatilho do servidor (um push por mensagem e destinatário, com chave própria)", async () => {
    await until(async () => (await db.collection("pushDispatches").get()).docs.filter(row => /CHAT_MSG_/.test(row.id)).length >= 2, "dois pushes de chat", 40_000);
    const rows = (await db.collection("pushDispatches").get()).docs.filter(row => /CHAT_MSG_/.test(row.id));
    const ids = rows.map(row => row.id);
    assert.ok(ids.some(id => id.startsWith("thiago_CHAT_MSG_")), `push para o Thiago: ${ids.join(", ")}`);
    assert.ok(ids.some(id => id.startsWith("david_CHAT_MSG_")), `push para o David: ${ids.join(", ")}`);
    assert.equal(new Set(ids).size, ids.length, "sem duplicados");
  });

  await test("David está com a conversa aberta: a resposta chega ao vivo (sem recarregar) e não deixa contador preso; a lista mostra a prévia", async () => {
    await waitText(david.page, "Claro, David! Pode falar.");
    await until(async () => (await inboxOf("david", "cd_dc_thiago"))?.unread === 0, "contador zerado porque a conversa está aberta");
    await until(async () => (await db.doc("notifications/CHAT_cd_dc_thiago_david").get()).get("read") === true, "aviso lido porque a conversa está aberta");
    await go(david.page, "/admin/chat", 2500);
    await david.page.getByRole("button", { name: /Thiago/ }).first().waitFor({ timeout: 25_000 });
    assert.equal(await david.page.locator(".nvu-chat-row-meta [aria-label$=\"não lida(s)\"]").count(), 0);
    await waitText(david.page, "Claro, David! Pode falar.");
  });

  const murilo = await openUser(browser, "murilo", { role: "driver", companyId: "dc", errors }); await murilo.page.waitForTimeout(1500); pages.murilo = murilo.page;
  await test("motorista ↔ motorista de outra empresa: Thiago encontra o Murilo pela busca e conversa; Murilo recebe aviso", async () => {
    await go(thiago.page, "/driver/chat", 2000); await openDirectory(thiago.page, "Murilo");
    const section = thiago.page.locator('section[aria-label="Motoristas"]');
    await section.getByText(/Murilo/).first().waitFor({ timeout: 25_000 });
    await section.getByRole("button", { name: /Enviar mensagem para Murilo/ }).first().click();
    await thiago.page.waitForURL(/\/driver\/chat\/dd_murilo_thiago$/, { timeout: 20_000 });
    await sendFromThread(thiago.page, "E aí Murilo, tudo bem?");
    await until(async () => (await db.doc("notifications/CHAT_dd_murilo_thiago_murilo").get()).exists, "aviso para o Murilo");
    await go(murilo.page, "/driver/chat", 2500);
    await murilo.page.locator(`.nvu-chat-row-meta [aria-label="1 não lida(s)"]`).first().waitFor({ timeout: 25_000 });
    await murilo.page.getByRole("button", { name: /Thiago/ }).first().click();
    await waitText(murilo.page, "E aí Murilo, tudo bem?");
    await sendFromThread(murilo.page, "Tudo certo por aqui!");
    await until(async () => (await inboxOf("thiago", "dd_murilo_thiago"))?.lastMessage?.senderId === "murilo", "Thiago recebeu a resposta do Murilo");
    await shot(dir, murilo.page, "04-murilo-driver-driver");
  });

  await test("motorista escreve para uma EMPRESA que não é a dele (CTS) pela busca; o gestor da CTS recebe", async () => {
    await go(thiago.page, "/driver/chat", 2000); await openDirectory(thiago.page, "CTS");
    const section = thiago.page.locator('section[aria-label="Empresas"]');
    await section.getByText(/CTS/).first().waitFor({ timeout: 25_000 });
    await section.getByRole("button", { name: /Enviar mensagem para CTS/ }).first().click();
    await thiago.page.waitForURL(/\/driver\/chat\/cd_cts_thiago$/, { timeout: 20_000 });
    await sendFromThread(thiago.page, "Boa tarde, CTS. Vocês estão contratando?");
    const notice = await until(async () => (await db.doc("notifications/CHAT_cd_cts_thiago_ctsowner").get()).data(), "aviso para o gestor da CTS");
    assert.deepEqual([notice.type, notice.read], ["CHAT_MESSAGE", false]);
  });

  await test("empresa ↔ empresa pelo card do ranking: Mensagem abre a conversa, envia, e VOLTAR retorna ao ranking com o card aberto", async () => {
    await go(david.page, "/ranking", 2500); await waitText(david.page, "Matecom");
    await david.page.locator('[data-testid^="podium-place-"][data-participant-id="matecom"]').click();
    await david.page.getByTestId("ranking-profile-actions").getByRole("button", { name: /Mensagem/ }).click();
    await david.page.waitForURL(/\/admin\/chat\/cc_dc_matecom$/, { timeout: 20_000 });
    await sendFromThread(david.page, "Olá MATECOM, aqui é a DC Transportes.");
    await until(async () => (await inboxOf("matowner", "cc_dc_matecom"))?.unread === 1, "gestor da MATECOM recebeu");
    assert.equal((await inboxOf("matowner", "cc_dc_matecom")).title, "DC Transportes");
    await shot(dir, david.page, "05-david-empresa-empresa");
    await david.page.getByRole("button", { name: /^Voltar$/ }).click();
    await david.page.waitForURL(/\/ranking$/, { timeout: 15_000 });
    await david.page.getByTestId("ranking-profile-actions").waitFor({ timeout: 15_000 });
  });

  await test("voltar do chat aberto pelo perfil: perfil → Mensagem → Voltar leva ao perfil (não à lista de conversas)", async () => {
    await david.page.keyboard.press("Escape");
    await go(david.page, "/ranking", 2000);
    await david.page.locator('[data-testid^="podium-place-"][data-participant-id="matecom"]').click();
    await david.page.getByTestId("ranking-profile-actions").getByRole("button", { name: /Ver perfil/ }).click();
    await david.page.waitForURL(/\/admin\/empresa\/matecom$/, { timeout: 20_000 });
    await david.page.getByTestId("profile-message-button").click();
    await david.page.waitForURL(/\/admin\/chat\/cc_dc_matecom$/, { timeout: 20_000 });
    await david.page.getByRole("button", { name: /^Voltar$/ }).click();
    await david.page.waitForURL(/\/admin\/empresa\/matecom$/, { timeout: 15_000 });
    await david.page.locator('[data-profile-view="company"]').waitFor({ timeout: 15_000 });
  });

  await test("conversa nunca com você mesmo: o gestor não vê botão de mensagem para a própria empresa", async () => {
    await go(david.page, "/admin/chat", 2000); await openDirectory(david.page, "DC");
    await david.page.locator('section[aria-label="Empresas"]').getByText(/DC Transportes/).first().waitFor({ timeout: 25_000 });
    assert.equal(await david.page.getByRole("button", { name: /Enviar mensagem para DC Transportes/ }).count(), 0);
  });

  await test("v108: ao tocar em Enviar a mensagem aparece na hora (Enviando…), a caixa esvazia, e vira uma só mensagem confirmada; falha oferece Tentar de novo", async () => {
    await go(thiago.page, "/driver/chat/cd_dc_thiago", 2500);
    const box = thiago.page.getByLabel("Mensagem", { exact: true });
    await box.fill("Mensagem de medição v108");
    const started = Date.now();
    await thiago.page.getByRole("button", { name: "Enviar mensagem" }).click();
    await thiago.page.locator('.nvu-chat-bubble.is-outgoing', { hasText: "Mensagem de medição v108" }).waitFor({ timeout: 3000 });
    const feedback = Date.now() - started;
    assert.equal(await box.inputValue(), "", "a caixa esvazia ao enviar");
    console.log("  TIMING toque→mensagem visível:", feedback, "ms");
    assert.ok(feedback < 800, `feedback imediato (${feedback} ms)`);
    await until(async () => (await thiago.page.locator(".nvu-chat-bubble", { hasText: "Mensagem de medição v108" }).count()) === 1 && (await thiago.page.locator(".nvu-chat-bubble.is-outgoing").count()) === 0, "mensagem confirmada sem duplicar", 15_000);
    console.log("  TIMING toque→confirmada (sem duplicar):", Date.now() - started, "ms");
    // Falha de envio: a mensagem fica com "Tentar de novo" e volta a enviar.
    await thiago.page.context().setOffline(true);
    await box.fill("Mensagem offline v108");
    await thiago.page.getByRole("button", { name: "Enviar mensagem" }).click();
    await thiago.page.locator(".nvu-chat-bubble.is-outgoing.is-failed", { hasText: "Mensagem offline v108" }).waitFor({ timeout: 30_000 });
    await thiago.page.context().setOffline(false);
    await thiago.page.getByRole("button", { name: "Tentar de novo" }).click();
    await until(async () => (await thiago.page.locator(".nvu-chat-bubble", { hasText: "Mensagem offline v108" }).count()) === 1 && (await thiago.page.locator(".nvu-chat-bubble.is-outgoing").count()) === 0, "reenvio confirmado", 20_000);
  });

  console.log("RESULT", JSON.stringify(summary()));
  console.log("ERRORS", JSON.stringify(errors.filter(line => !/ERR_FAILED|Failed to load resource|favicon/.test(line)).slice(0, 12), null, 1));
  if (summary().failed) process.exitCode = 1;
} finally { await browser.close(); await server.close(); }
void bodyText;
