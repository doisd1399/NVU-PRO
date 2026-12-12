// Homologação funcional da Arena NVU (Etapa 4, item 4): app REAL (código-fonte, UI real) contra Auth/Firestore/Storage/Functions
// em emulador. O passe usa o PIX DE TESTE do próprio app ("Simular pagamento": nenhum valor real, ambiente 'test').
// Cada passo opera pela interface e confere a PERSISTÊNCIA no Firestore (Admin SDK). Dados descartáveis; nada de produção.
// Execução: npm run test:homolog-arena
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { startApp, startBrowser, openUser } from "./e2e/harness.mjs";
import { seedScenario, PROJECT } from "./e2e/seed.mjs";
import { assert, bodyText, go, makeRunner } from "./e2e/lib.mjs";

const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require(process.cwd() + "/functions/lib/firebaseAdmin.js");
if (!admin.apps.length) admin.initializeApp({ projectId: PROJECT });
const db = admin.firestore();
const out = process.env.HOMOLOG_OUT || path.join(process.cwd(), "reports/homolog-arena");
fs.mkdirSync(out, { recursive: true });
await seedScenario({ admin });
const betaStamp = admin.firestore.FieldValue.serverTimestamp();
for (const [uid, name] of [["murilo", "Murilo"], ["dudu", "Dudu"]]) {
  await db.doc("arena_beta_access/driver/targets/" + uid).set({
    schema: "arena_beta_access_v1",
    targetType: "driver",
    targetId: uid,
    targetName: name,
    targetEmail: uid + "@nvu.test",
    status: "active",
    createdAt: betaStamp,
    grantedAt: betaStamp,
    grantedBy: "homolog-senior",
    revokedAt: null,
    revokedBy: null,
    revocationNote: "",
    note: "Homologação automatizada",
    updatedAt: betaStamp,
    version: 1,
  });
}

const server = await startApp(), browser = await startBrowser();
const errors = [];
const { test, results, summary } = makeRunner();
const snap = async (page, name) => { try { await page.screenshot({ path: path.join(out, `${name}.png`) }); fs.writeFileSync(path.join(out, `${name}.txt`), `URL ${page.url()}\n${await bodyText(page)}`); } catch { /* ignore */ } };
const T = async (id, name, fn, page) => test(`${id} ${name}`, async () => { try { await fn(); } catch (e) { if (page?.()) await snap(page(), `FALHA-${id}`); throw e; } });
const until = async (fn, ms = 30_000, label = "condição") => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error(`tempo esgotado: ${label}`); await new Promise(r => setTimeout(r, 700)); } };
const plain = d => JSON.parse(JSON.stringify(d));
const getDoc = (user, p) => user.page.evaluate(x => window.__e2eGetDoc(x), p);
// O texto de um cartão pode vir em elementos separados (quebras de linha): compara com os espaços normalizados.
const waitText = (page, re, timeout = 25_000) => page.waitForFunction(({ src, flags }) => new RegExp(src, flags).test(document.body.innerText.replace(/\s+/g, " ")), { src: re.source, flags: re.flags }, { timeout });
const clickText = async (page, re, opts = {}) => { const el = page.locator("button,a,[role=button],[role=radio]").filter({ hasText: re }).first(); await el.waitFor({ timeout: opts.timeout ?? 20_000 }); await el.click(); await page.waitForTimeout(opts.wait ?? 700); };
const passCount = async () => (await db.collection("competition_passes").where("ownerId", "==", "murilo").get()).docs.map(d => plain({ id: d.id, ...d.data() }));
const challengeDocs = async () => {
  const cols = (await db.listCollections()).map(c => c.id).filter(id => /^competition/.test(id) && !/pass|profile|event|payout|ledger|setting|pix|refund/.test(id));
  const found = [];
  for (const c of cols) for (const d of (await db.collection(c).get()).docs) { const j = JSON.stringify(d.data()); if (j.includes("murilo") && j.includes("dudu")) found.push({ col: c, id: d.id, ...plain(d.data()) }); }
  return found;
};

let murilo, dudu, thiago, challenge;
try {
  murilo = await openUser(browser, "murilo", { errors }); await murilo.page.waitForTimeout(2500);

  await T("AR01", "motorista obtém um passe de organização pelo PIX DE TESTE do app (nenhum valor real) e o passe aparece disponível", async () => {
    await go(murilo.page, "/driver/competicoes?v=desafios", 3500);
    await waitText(murilo.page, /0 passes disponíveis/);
    await clickText(murilo.page, /Obter passe/i); await waitText(murilo.page, /TESTE ARENA NVU/);
    await clickText(murilo.page, /Pagar com Pix/i); await waitText(murilo.page, /Nenhum valor real/);
    await clickText(murilo.page, /Simular pagamento/i, { wait: 2500 });
    const order = await until(async () => (await db.collection("competition_pass_orders").where("ownerId", "==", "murilo").get()).docs.map(d => d.data()).find(o => o.status !== "pending"), 40_000, "pedido de passe confirmado");
    assert.equal(order.environment, "test"); assert.equal(order.provider, "sandbox"); assert.equal(order.totalCents, 1000);
    const passes = await until(async () => { const p = await passCount(); return p.length ? p : null; }, 30_000, "passe criado");
    assert.equal(passes.length, 1); assert.equal(passes[0].ownerId, "murilo");
    await go(murilo.page, "/driver/competicoes?v=desafios", 3000);
    await waitText(murilo.page, /1 passe disponível|1 passes disponíveis/);
  }, () => murilo?.page);

  await T("AR02", "motorista cria o desafio pela interface (adversário, modalidade, janela, regras) e o convite persiste", async () => {
    await go(murilo.page, "/driver/competicoes/novo", 3000);
    await waitText(murilo.page, /Sem prêmio em dinheiro, apostas ou depósitos entre adversários/);
    await clickText(murilo.page, /Escolher adversário/i); await waitText(murilo.page, /Dudu TV/);
    await clickText(murilo.page, /Dudu TV/i);
    await clickText(murilo.page, /^Mais viagens$/); await clickText(murilo.page, /^Em 1 h$/); await clickText(murilo.page, /^24 h$/);
    await clickText(murilo.page, /Revisar convite/i);
    await waitText(murilo.page, /Confirme o convite/); await snap(murilo.page, "AR02-revisao");
    const t = await bodyText(murilo.page);
    assert.match(t, /Dudu TV/); assert.doesNotMatch(t, /Somente Modo PRO/); assert.match(t, /Mais viagens no período/);
    const box = murilo.page.locator('input[type="checkbox"], [role="checkbox"]').first();
    if (await box.count()) await box.click();
    await clickText(murilo.page, /Enviar convite/i, { wait: 3000 });
    challenge = await until(async () => (await challengeDocs())[0], 40_000, "desafio persistido");
    fs.writeFileSync(path.join(out, "AR02-desafio.json"), JSON.stringify(challenge, null, 1).slice(0, 6000));
    const txt = JSON.stringify(challenge);
    assert.match(txt, /murilo/); assert.match(txt, /dudu/);
    assert.doesNotMatch(txt, /thiago|matowner|ctsowner/, "só os dois participantes constam");
    const passesAfterInvite = await passCount();
    fs.writeFileSync(path.join(out, "AR02-passe-apos-convite.json"), JSON.stringify(passesAfterInvite, null, 1));
    assert.equal(passesAfterInvite[0].state, "reserved", `passe reservado ao convidar: ${JSON.stringify(passesAfterInvite[0]).slice(0, 240)}`);
    assert.equal(passesAfterInvite[0].competitionId, challenge.id, "a reserva aponta para o desafio criado");
    assert.equal(passesAfterInvite[0].usedAtMs, 0, "ainda não consumido");
    await go(murilo.page, "/driver/competicoes?v=desafios", 3000);
    await waitText(murilo.page, /1 reservado/);
  }, () => murilo?.page);

  await T("AR03", "adversário vê o convite, aceita pela interface e a aceitação persiste", async () => {
    dudu = await openUser(browser, "dudu", { errors }); await dudu.page.waitForTimeout(2500);
    await go(dudu.page, "/driver/competicoes?v=desafios", 3500);
    await snap(dudu.page, "AR03-dudu-desafios");
    await clickText(dudu.page, /^Convites/i).catch(() => {});
    await waitText(dudu.page, /Murilo Santos/, 20_000);
    await snap(dudu.page, "AR03-dudu-convite");
    await clickText(dudu.page, /Responder/i, { wait: 2000 });
    await snap(dudu.page, "AR03-dudu-detalhe");
    await clickText(dudu.page, /^Aceitar|Aceitar desafio|Aceitar convite|Aceitar e/i, { wait: 3000 });
    await snap(dudu.page, "AR03-dudu-aceitou");
    const again = await until(async () => { const c = (await challengeDocs())[0]; return /accepted|aceit/i.test(JSON.stringify(c)) ? c : null; }, 40_000, "aceitação persistida");
    fs.writeFileSync(path.join(out, "AR03-desafio-aceito.json"), JSON.stringify(again, null, 1).slice(0, 6000));
  }, () => dudu?.page);

  await T("AR03b", "adversário escolhe o veículo da frota e confirma presença; a confirmação persiste com o veículo registrado", async () => {
    await waitText(dudu.page, /Confirmar presença/);
    const pick = dudu.page.locator("select").first();
    if (await pick.count()) await pick.selectOption({ label: /Iveco/.test(await pick.innerText()) ? (await pick.locator("option").allInnerTexts()).find(t => /Iveco/.test(t)) : undefined });
    else { await clickText(dudu.page, /Escolha um veículo/i, { wait: 800 }); await clickText(dudu.page, /Iveco S Way/i, { wait: 800 }); }
    await snap(dudu.page, "AR03b-veiculo-escolhido");
    await clickText(dudu.page, /^Confirmar presença$/i, { wait: 3500 });
    const c = await until(async () => { const x = (await challengeDocs())[0]; return x?.members?.dudu?.presenceVersion > 0 ? x : null; }, 40_000, "presença persistida");
    assert.ok(c.members.dudu.vehicle, `veículo registrado: ${JSON.stringify(c.members.dudu.vehicle)}`);
    assert.match(JSON.stringify(c.members.dudu.vehicle), /Iveco|v-murilo/);
    assert.equal(c.members.murilo.presenceVersion, 0, "o organizador ainda não confirmou presença");
    assert.match(String(c.status), /confirmed|scheduled|accepted|agend|confirm/i);
    await snap(dudu.page, "AR03b-presenca-confirmada");
  }, () => dudu?.page);

  await T("AR04", "isolamento: motorista de outra empresa e dono de outra empresa NÃO leem o desafio; participantes leem", async () => {
    const c = (await challengeDocs())[0]; assert.ok(c, "desafio existe");
    const p = `${c.col}/${c.id}`;
    for (const [who, user] of [["murilo", murilo], ["dudu", dudu]]) { const r = await getDoc(user, p); assert.ok(r.ok && r.exists, `${who} deve ler o desafio: ${JSON.stringify(r).slice(0, 140)}`); }
    thiago = await openUser(browser, "thiago", { errors }); await thiago.page.waitForTimeout(2500);
    const cts = await openUser(browser, "ctsowner", { errors }); await cts.page.waitForTimeout(2500);
    for (const [who, user] of [["thiago", thiago], ["ctsowner", cts]]) { const r = await getDoc(user, p); assert.ok(!r.ok && /permission-denied/.test(r.denied || r.error || ""), `${who} NÃO pode ler o desafio: ${JSON.stringify(r).slice(0, 160)}`); }
    await go(thiago.page, "/driver/competicoes?v=desafios", 3500);
    assert.doesNotMatch(await bodyText(thiago.page), /Murilo Santos|Dudu TV/, "terceiro não vê o desafio na própria Arena");
    await snap(thiago.page, "AR04-thiago-arena");
    await cts.context.close();
  }, () => thiago?.page);

  await T("AR05", "organizador cancela antes de começar: o desafio fica cancelado e o passe NÃO é consumido", async () => {
    const before = await passCount(); assert.equal(before.length, 1);
    await go(murilo.page, "/driver/competicoes?v=desafios", 3500);
    await clickText(murilo.page, /^Agendados/i, { wait: 1500 });
    await snap(murilo.page, "AR05-agendados");
    await clickText(murilo.page, /Abrir sala/i, { wait: 2500 });
    await snap(murilo.page, "AR05-detalhe-organizador");
    await clickText(murilo.page, /Cancelar/i, { wait: 1500 });
    const confirmBtn = murilo.page.locator("button").filter({ hasText: /Confirmar|Sim, cancelar|Cancelar desafio/ }).last();
    if (await confirmBtn.count()) { await confirmBtn.click(); await murilo.page.waitForTimeout(3000); }
    const c = await until(async () => { const x = (await challengeDocs())[0]; return /cancel/i.test(JSON.stringify(x?.status)) ? x : null; }, 40_000, "desafio cancelado");
    assert.match(String(c.status), /cancel/i);
    const after = await passCount();
    fs.writeFileSync(path.join(out, "AR05-passe-apos-cancelar.json"), JSON.stringify(after, null, 1));
    assert.equal(after.length, 1, "o passe continua existindo");
    assert.equal(after[0].state, "available", `passe devolvido: ${JSON.stringify(after[0]).slice(0, 240)}`);
    assert.equal(after[0].usedAtMs, 0, "o passe nunca foi consumido");
    assert.equal(after[0].competitionId, null, "sem vínculo com o desafio cancelado");
    await go(murilo.page, "/driver/competicoes?v=desafios", 3500);
    const t = (await bodyText(murilo.page));
    assert.match(t, /1 passe(s)? disponível|1 passes disponíveis/i, "a interface volta a mostrar 1 passe disponível");
    assert.doesNotMatch(t, /1 reservado/, "sem reserva na interface");
  }, () => murilo?.page);
} finally {
  fs.writeFileSync(path.join(out, "resultado.json"), JSON.stringify({ results, summary: summary(), consoleErrors: errors.slice(0, 40) }, null, 1));
  console.log("RESUMO", JSON.stringify(summary()));
  await browser.close(); await server.close();
  process.exitCode = summary().failed ? 1 : 0;
}
