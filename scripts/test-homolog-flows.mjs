// Homologação funcional (Etapa 4): app REAL (código-fonte, UI real) contra Auth/Firestore/Storage/Functions em emulador.
// Cada teste opera pela interface e confere a PERSISTÊNCIA no Firestore (Admin SDK). Dados descartáveis; nada de produção.
// Execução: bash scripts/e2e/run.sh scripts/test-homolog-flows.mjs 900
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { startApp, startBrowser, openUser } from "./e2e/harness.mjs";
import { seedScenario, PROJECT, PASSWORD, emailOf, DC } from "./e2e/seed.mjs";
import { assert, bodyText, enterRole, go, makeRunner, pushRoute, waitText } from "./e2e/lib.mjs";

const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require(process.cwd() + "/functions/lib/firebaseAdmin.js");
if (!admin.apps.length) admin.initializeApp({ projectId: PROJECT });
const db = admin.firestore(), auth = admin.auth();
const out = process.env.HOMOLOG_OUT || path.join(process.cwd(), "reports/homolog-flows");
fs.mkdirSync(out, { recursive: true });
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const photoPath = path.join(out, "foto-teste.png"); fs.writeFileSync(photoPath, PNG);

await seedScenario({ admin });
// Pessoas extras do cenário (descartáveis): candidato que será rejeitado.
for (const [uid, name] of [["cand2", "Candidato Dois"]]) {
  try { await auth.deleteUser(uid); } catch { /* ainda não existe */ }
  await auth.createUser({ uid, email: emailOf(uid), password: PASSWORD, displayName: name, emailVerified: true });
  await db.doc(`users/${uid}`).set({ name, email: emailOf(uid), role: "driver", roles: ["driver"], status: "active", whatsapp: "11988880000", isOnline: false, createdAt: admin.firestore.Timestamp.now() });
}

const server = await startApp(), browser = await startBrowser();
const errors = [];
const appLogs = [];
const captureLogs = (page, who) => page.on("console", m => { const x = m.text(); if (["warning", "error"].includes(m.type()) && !/Failed to load resource|ERR_FAILED/.test(x)) appLogs.push(`${who} ${m.type()}: ${x.slice(0, 400)}`); });
const snapPage = async (page, name) => { try { await page.screenshot({ path: path.join(out, `${name}.png`) }); fs.writeFileSync(path.join(out, `${name}.txt`), `URL ${page.url()}\n` + await bodyText(page)); } catch { /* diagnóstico */ } };
const { test, results, summary } = makeRunner();
const T = async (id, name, fn, page) => test(`${id} ${name}`, async () => { try { await fn(); } catch (e) { if (page?.()) await snapPage(page(), `FALHA-${id}`); throw e; } });
const docs = async (col, ...where) => { let q = db.collection(col); for (const [f, op, v] of where) q = q.where(f, op, v); return (await q.get()).docs.map(d => ({ id: d.id, ...d.data() })); };
const until = async (fn, ms = 30_000, label = "condição") => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error(`tempo esgotado: ${label}`); await new Promise(r => setTimeout(r, 500)); } };

/** Barra inferior do administrador: o primeiro ícone volta à Central de gestão (menu de Operações/Frota/RH...). */
async function adminHome(page) {
  await page.evaluate(() => (document.elementFromPoint(51, 880)?.closest("button,a"))?.click());
  await page.waitForTimeout(1200);
}

/** Seleciona o cartão (radio/botão) de uma lista do seletor; o texto sozinho não aciona a seleção. */
async function pickCard(page, text) {
  const card = page.locator('button, [role="radio"], [role="option"], label').filter({ hasText: text }).first();
  await card.click();
  await page.waitForTimeout(400);
}

async function apply(browser, uid, reason) {
  const u = await openUser(browser, uid, { errors }); await u.page.waitForTimeout(2500);
  await go(u.page, `/apply/${DC}`, 4000);
  await u.page.getByRole("button", { name: /Continuar Inscrição/ }).click();
  await u.page.getByPlaceholder("(11) 90000-0000").waitFor({ timeout: 20_000 });
  await u.page.locator('input[type="file"]').first().setInputFiles(photoPath);
  await u.page.waitForTimeout(1200);
  await u.page.getByPlaceholder("(11) 90000-0000").fill("11977776666");
  await u.page.getByText("Sim, tenho").first().click();
  await u.page.getByPlaceholder("Ex: 5").fill("7");
  await u.page.getByPlaceholder(/Conte um pouco/).fill(reason);
  await u.page.getByRole("button", { name: /Enviar Inscrição/ }).click();
  return u;
}

let solo, cand2, david, murilo;
try {
  // ───────────── A. Candidatura, aprovação e rejeição ─────────────
  await T("A01", "motorista sem empresa envia a inscrição pelo formulário real e ela persiste como pendente", async () => {
    solo = await apply(browser, "solo", "Quero entrar na equipe da DC (homologação).");
    const app = await until(async () => (await docs("recruitment_applications", ["userId", "==", "solo"]))[0], 40_000, "inscrição de solo");
    assert.equal(app.status, "pending"); assert.equal(app.companyId, DC);
    assert.ok(String(app.applicationPhotoURL || "").length > 10, "foto da inscrição gravada");
  }, () => solo?.page);
  await T("A02", "segundo candidato envia inscrição (para testar a rejeição)", async () => {
    cand2 = await apply(browser, "cand2", "Inscrição a ser rejeitada (homologação).");
    const app = await until(async () => (await docs("recruitment_applications", ["userId", "==", "cand2"]))[0], 40_000, "inscrição de cand2");
    assert.equal(app.status, "pending");
  }, () => cand2?.page);

  david = await openUser(browser, "david", { errors }); captureLogs(david.page, "david"); await david.page.waitForTimeout(1500); await enterRole(david.page, "Administrador");
  await T("A03", "administrador vê as 2 candidaturas pendentes em Recursos Humanos", async () => {
    await david.page.getByRole("button", { name: /^Recursos Humanos/ }).click();
    await waitText(david.page, "Aguardando Avaliação \\(2\\)", 30_000);
    await snapPage(david.page, "A03-rh-pendentes");
  }, () => david?.page);
  const evaluate = async (name) => {
    const card = david.page.locator("div,li,article").filter({ hasText: name }).filter({ has: david.page.getByRole("button", { name: /Avaliar/ }) }).last();
    await card.getByRole("button", { name: /Avaliar/ }).first().click();
    await david.page.waitForTimeout(1500);
  };
  await T("A04", "administrador aprova solo pela interface: inscrição aprovada e vínculo ativo criado", async () => {
    await evaluate("Solo Autônomo");
    await snapPage(david.page, "A04-avaliar");
    await david.page.getByRole("button", { name: /Aprovar/ }).first().click();
    await david.page.waitForTimeout(800);
    await snapPage(david.page, "A04-apos-aprovar-click");
    const confirmBtn = david.page.getByRole("button", { name: /Confirmar|Sim, aprovar|Aprovar/ });
    if (await david.page.getByRole("dialog").count() && await confirmBtn.count()) await confirmBtn.last().click();
    await until(async () => (await docs("recruitment_applications", ["userId", "==", "solo"]))[0]?.status === "approved", 40_000, "inscrição aprovada");
    const member = await until(async () => (await db.doc(`companyMembers/solo_${DC}`).get()).data(), 40_000, `vínculo solo_${DC}`);
    assert.equal(member.status, "active"); assert.ok(member.roles.includes("driver"));
    const access = await until(async () => (await db.doc(`company_access/${DC}/members/solo`).get()).data(), 40_000, "company_access solo");
    assert.equal(access.status, "active");
  }, () => david?.page);
  await T("A05", "administrador rejeita cand2: inscrição rejeitada e NENHUM vínculo criado", async () => {
    await david.page.waitForTimeout(1500);
    await evaluate("Candidato Dois");
    await snapPage(david.page, "A05-avaliar");
    await david.page.getByRole("button", { name: /Rejeitar|Recusar/ }).first().click();
    await david.page.waitForTimeout(800);
    await snapPage(david.page, "A05-apos-rejeitar-click");
    const confirmBtn = david.page.getByRole("button", { name: /Confirmar|Sim, rejeitar|Rejeitar|Recusar/ });
    if (await david.page.getByRole("dialog").count() && await confirmBtn.count()) await confirmBtn.last().click();
    await until(async () => ["rejected", "declined", "refused"].includes((await docs("recruitment_applications", ["userId", "==", "cand2"]))[0]?.status), 40_000, "inscrição rejeitada");
    assert.equal((await db.doc(`companyMembers/cand2_${DC}`).get()).exists, false, "sem vínculo para rejeitado");
    assert.equal((await db.doc(`company_access/${DC}/members/cand2`).get()).exists, false, "sem acesso para rejeitado");
  }, () => david?.page);
  await T("A06", "motorista aprovado recarrega e enxerga o perfil Motorista da empresa DC; rejeitado não", async () => {
    await solo.page.reload({ waitUntil: "domcontentloaded" }); await solo.page.waitForTimeout(3500);
    await waitText(solo.page, "Motorista", 30_000);
    await snapPage(solo.page, "A06-solo-perfis");
    await cand2.page.reload({ waitUntil: "domcontentloaded" }); await cand2.page.waitForTimeout(3500);
    const txt = await bodyText(cand2.page);
    assert.doesNotMatch(txt, /Rotas, entregas e checklist/, "rejeitado não ganha o perfil de motorista da empresa");
    await snapPage(cand2.page, "A06-cand2-perfis");
  }, () => solo?.page);

  // ───────────── B. Administração: operação, veículo e encaminhamento ─────────────
  await T("B01", "administrador cria uma Operação (contrato) pela interface e ela persiste com as 3 entregas", async () => {
    await pushRoute(david.page, "/admin/contract/new");
    await david.page.getByPlaceholder("Ex: Entrega de Grãos Safra 2024").fill("Operação Homologação 3");
    const numbers = david.page.locator('input[type="number"]');
    await numbers.nth(0).fill("10");
    await numbers.nth(1).fill("3");
    await snapPage(david.page, "B01-form");
    await david.page.getByRole("button", { name: /^Criar$/ }).click();
    const contract = await until(async () => (await docs("contratos", ["companyId", "==", DC])).find(c => c.name === "Operação Homologação 3"), 40_000, "contrato criado");
    assert.equal(Number(contract.totalDeliveries), 3);
    globalThis.__contractId = contract.id;
  }, () => david?.page);
  await T("B02", "administrador registra um veículo pela interface e ele persiste na frota da empresa", async () => {
    await pushRoute(david.page, "/admin/fleet", { activeTab: "fleet", activeFleetTab: "vehicles" });
    await david.page.waitForTimeout(1500);
    await david.page.getByRole("button", { name: /Registrar veículo/ }).click();
    await david.page.waitForTimeout(1500);
    await snapPage(david.page, "B02-form-veiculo");
    const fields = await david.page.evaluate(() => [...document.querySelectorAll("input")].map(e => `${e.type}|${e.name}|${e.placeholder}|${e.getAttribute("aria-label")}`));
    fs.writeFileSync(path.join(out, "B02-campos.json"), JSON.stringify(fields));
    await david.page.getByPlaceholder("Ex: Scania R500").fill("Volvo FH Homologação");
    const saveVehicle = david.page.getByRole("button", { name: /Salvar Veículo/ });
    assert(await saveVehicle.isDisabled(), "o cadastro exige dizer se é Truck, Carreta ou Ônibus");
    await david.page.getByRole("radio", { name: "Carreta" }).click();
    await saveVehicle.click();
    const v = await until(async () => (await docs("veiculos", ["companyId", "==", DC])).find(x => /Homologação/.test(x.name || "")), 40_000, "veículo criado");
    assert(v.vehicleCategory === "carreta", `o tipo escolhido fica salvo na frota: ${v.vehicleCategory}`);
    globalThis.__vehicleId = v.id;
  }, () => david?.page);
  await T("B03", "administrador encaminha a operação ao motorista solo: trabalho persistido", async () => {
    await pushRoute(david.page, "/admin/assign");
    await david.page.getByRole("button", { name: /Selecionar operação/ }).click();
    if (!(await david.page.getByText("Operação Homologação 3").count())) await david.page.getByRole("button", { name: /Sem pasta/ }).first().click();
    await pickCard(david.page, "Operação Homologação 3");
    await david.page.getByRole("button", { name: /Usar operação/ }).click();
    await david.page.getByRole("button", { name: /Selecionar veículo/ }).click();
    if (!(await david.page.getByText(/Volvo FH Homologação/).count())) await david.page.getByRole("button", { name: /Sem pasta/ }).last().click();
    await snapPage(david.page, "B03-escolher-veiculo");
    await pickCard(david.page, "Volvo FH Homologação");
    await david.page.getByRole("button", { name: /Usar veículo|Usar/ }).last().click();
    await david.page.getByLabel("Selecionar Solo Autônomo").check();
    await snapPage(david.page, "B03-antes-de-enviar");
    await david.page.getByRole("button", { name: /^Encaminhar trabalho$/ }).last().click();
    const job = await until(async () => (await docs("trabalhos", ["driverId", "==", "solo"]))[0], 40_000, "trabalho de solo");
    assert.equal(job.companyId, DC); assert.equal(job.contractId, globalThis.__contractId);
    globalThis.__jobId = job.id;
  }, () => david?.page);

  // ───────────── C. Motorista: iniciar, viagens, finalizar, histórico ─────────────
  const gtoReceipt = (n, cents) => ({ driverId: "solo", jobId: globalThis.__jobId, companyId: DC, contractId: globalThis.__contractId, attemptId: `homolog-attempt-${n}`,
    contextEpoch: "global-truck:654:abcdef12", origin: "Lages", destination: `Destino ${n}`, simulatorKey: "global-truck", simulatorCode: "GTO", packageId: "com.stargamesapps.gto",
    amountCents: cents, currency: "BRL", bonusEvidence: "OFFER_ONLY",
    receiptText: `Concluído\nValor a receber: R$ ${(cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}\nReceber\nDobrar valor [ADS]`, capturedAt: Date.now() - 3_600_000 * n });
  const driverPanel = async () => {
    await solo.page.reload({ waitUntil: "domcontentloaded" }); await solo.page.waitForTimeout(3500);
    if (await solo.page.getByRole("button", { name: /^Motorista/ }).count()) await enterRole(solo.page, "Motorista");
  };
  await T("C01", "motorista vê o trabalho recebido (operação, veículo, 3 entregas) na fila operacional", async () => {
    await driverPanel();
    await solo.page.getByRole("button", { name: /Ver Trabalhos/ }).click();
    await waitText(solo.page, "Trabalhos recebidos", 20_000);
    const txt = await bodyText(solo.page);
    assert.match(txt, /Operação Homologação 3/); assert.match(txt, /Volvo FH Homologação/); assert.match(txt, /3 entregas/);
    await snapPage(solo.page, "C01-fila");
  }, () => solo?.page);
  await T("C02", "motorista aceita/inicia a operação pela interface: trabalho ativo no servidor e card de operação atual", async () => {
    await solo.page.getByRole("button", { name: /Iniciar operação/ }).first().click();
    await solo.page.waitForTimeout(1200);
    await snapPage(solo.page, "C02-apos-iniciar");
    const confirmBtn = solo.page.getByRole("button", { name: /^(Confirmar|Iniciar|Aceitar|Sim)/ });
    if (await solo.page.getByRole("dialog").count() && await confirmBtn.count()) await confirmBtn.last().click();
    const job = await until(async () => { const j = (await db.doc(`trabalhos/${globalThis.__jobId}`).get()).data(); return j?.status === "active" ? j : null; }, 40_000, "trabalho ativo");
    assert.equal(job.driverId, "solo"); assert.equal(job.companyId, DC);
    await snapPage(solo.page, "C02-ativo");
  }, () => solo?.page);
  await T("C03", "3 viagens registradas pelo caminho real do app (callable registerGtoProReceipt): progresso 1→2→3 e aguardando finalização", async () => {
    const cents = [250000, 310000, 415050];
    for (let n = 1; n <= 3; n++) {
      const r = await solo.page.evaluate(([data]) => window.__e2eCall("registerGtoProReceipt", data), [gtoReceipt(n, cents[n - 1])]);
      assert.equal(Number(r.progress), n, `progresso após a viagem ${n}`);
    }
    const trips = await docs("historico_viagens", ["jobId", "==", globalThis.__jobId]);
    assert.equal(trips.length, 3); assert.deepEqual(trips.map(t => t.valorCents).sort((a, b) => a - b), cents);
    assert.ok(trips.every(t => t.driverId === "solo" && t.companyId === DC && t.serverValidatedAt), "viagens validadas pelo servidor, do motorista/empresa corretos");
    const job = (await db.doc(`trabalhos/${globalThis.__jobId}`).get()).data();
    assert.equal(job.status, "awaiting_completion"); assert.equal(Number(job.progress), 3);
    // Replay idempotente: mesma tentativa não duplica.
    const again = await solo.page.evaluate(([data]) => window.__e2eCall("registerGtoProReceipt", data), [gtoReceipt(3, cents[2])]);
    assert.equal(again.duplicate, true);
    assert.equal((await docs("historico_viagens", ["jobId", "==", globalThis.__jobId])).length, 3);
    // Excesso é bloqueado.
    await assert.rejects(solo.page.evaluate(([data]) => window.__e2eCall("registerGtoProReceipt", data), [gtoReceipt(4, 100000)]));
    assert.equal((await docs("historico_viagens", ["jobId", "==", globalThis.__jobId])).length, 3, "quarta viagem recusada");
  }, () => solo?.page);
  await T("C04", "motorista vê 3 de 3 e finaliza pela interface: trabalho concluído no servidor e resultado exibido", async () => {
    await driverPanel();
    await solo.page.getByRole("button", { name: /^Trabalho atual/ }).click();
    await waitText(solo.page, "Finalizar Operação", 30_000);
    const txt = await bodyText(solo.page);
    assert.match(txt, /3\/3|3 de 3/); await snapPage(solo.page, "C04-antes-finalizar");
    await solo.page.getByRole("button", { name: /Finalizar Operação/ }).click();
    const job = await until(async () => { const j = (await db.doc(`trabalhos/${globalThis.__jobId}`).get()).data(); return j?.status === "completed" ? j : null; }, 40_000, "trabalho concluído");
    assert.ok(job.completedAt, "carimbo de conclusão");
    await solo.page.getByTestId("operation-result").waitFor({ timeout: 30_000 });
    await snapPage(solo.page, "C04-finalizada");
  }, () => solo?.page);
  await T("C05", "histórico do motorista: operação concluída listada e 3 viagens com valores; comprovante (evidência) persistida", async () => {
    await pushRoute(solo.page, "/driver/history"); await solo.page.waitForTimeout(3500);
    await waitText(solo.page, "R\\$\\s*2\\.500,00", 30_000);
    const txt = await bodyText(solo.page);
    assert.match(txt, /R\$\s*3\.100,00/); assert.match(txt, /R\$\s*4\.150,50/);
    assert.match(txt, /VIAGENS\s*3/);
    await snapPage(solo.page, "C05-historico");
    for (const row of await docs("historico_viagens", ["jobId", "==", globalThis.__jobId])) {
      assert.ok(/^[0-9a-f]{16,}$/.test(row.simpleReceiptHash || ""), "hash do comprovante gravado (o texto bruto não é persistido, por desenho)");
      assert.equal(row.simpleReceiptResultScreenConfirmed, true, "tela de resultado confirmada");
      assert.match(row.simpleReceiptCaptureAttemptId || "", /^homolog-attempt-/, "tentativa de captura rastreável");
      assert.ok(row.serverValidatedAt, "validada pelo servidor");
    }
  }, () => solo?.page);
  await T("C06", "notificações: atribuição do trabalho gerou aviso persistido ao motorista (e a página de notificações abre)", async () => {
    const notes = await until(async () => { const n = await docs("notifications", ["userId", "==", "solo"]); return n.length ? n : null; }, 30_000, "notificação do motorista");
    assert.ok(notes.some(n => /trabalho|operação|encaminh/i.test(`${n.title} ${n.message}`)), "aviso de novo trabalho");
    await pushRoute(solo.page, "/driver/notificacoes"); await solo.page.waitForTimeout(2000);
    await snapPage(solo.page, "C06-notificacoes");
  }, () => solo?.page);

  // ───────────── D. Administração: persistência visível e isolamento ─────────────
  await T("D01", "administrador enxerga as 3 viagens do motorista no histórico e o trabalho concluído (sem trabalho ativo de solo)", async () => {
    await pushRoute(david.page, "/admin/fleet", { activeTab: "history" }); await david.page.waitForTimeout(3500);
    await waitText(david.page, "Solo Autônomo", 30_000);
    // O histórico monta em segundo plano (várias fontes); aguarda o conjunto completo, sem aceitar aviso de leitura parcial.
    await waitText(david.page, "R\\$\\s*4\\.150,50", 60_000);
    const txt = await bodyText(david.page);
    assert.match(txt, /R\$\s*4\.150,50/);
    await snapPage(david.page, "D01-admin-historico");
    const active = (await docs("trabalhos", ["driverId", "==", "solo"])).filter(j => j.status === "active");
    assert.equal(active.length, 0);
  }, () => david?.page);
  await T("D02", "relatórios do administrador refletem os ganhos do novo motorista no período", async () => {
    await pushRoute(david.page, "/admin/reports"); await david.page.waitForTimeout(3500);
    await waitText(david.page, "GANHOS", 30_000);
    await waitText(david.page, "357\\.828,50", 60_000);
    const txt = await bodyText(david.page);
    // 348.078,00 (cenário) + 2.500,00 + 3.100,00 + 4.150,50 = 357.828,50
    assert.match(txt, /357\.828,50/); await snapPage(david.page, "D02-relatorios");
  }, () => david?.page);
  const getDoc = (user, path) => user.page.evaluate(p => window.__e2eGetDoc(p), path);
  await T("D03", "isolamento: gestor de OUTRA empresa e candidato rejeitado não leem viagem, trabalho nem operação da DC (regras reais, cliente real)", async () => {
    const other = await openUser(browser, "matowner", { errors }); await other.page.waitForTimeout(2500);
    const tripId = (await docs("historico_viagens", ["jobId", "==", globalThis.__jobId]))[0].id;
    for (const [who, user] of [["gestor da MATECOM", other], ["candidato rejeitado", cand2]]) {
      for (const p of [`historico_viagens/${tripId}`, `trabalhos/${globalThis.__jobId}`, `contratos/${globalThis.__contractId}`]) {
        const r = await getDoc(user, p);
        assert.ok(r.ok === false && /permission-denied/.test(r.denied), `${who} deveria ser negado em ${p}: ${JSON.stringify(r).slice(0, 160)}`);
      }
    }
    // O próprio motorista e o gestor da DC leem normalmente.
    for (const [who, user] of [["motorista", solo], ["gestor DC", david]]) {
      const r = await getDoc(user, `historico_viagens/${tripId}`);
      assert.ok(r.ok && r.exists, `${who} deve ler a própria viagem: ${JSON.stringify(r).slice(0, 160)}`);
    }
    await other.context.close();
  }, () => solo?.page);
  await T("D04", "isolamento de telas: motorista comum não abre o painel administrativo e gestor da MATECOM não vê dados da DC", async () => {
    await pushRoute(solo.page, "/admin/fleet"); await solo.page.waitForTimeout(2500);
    assert.doesNotMatch(solo.page.url(), /\/admin\/fleet$/, "motorista é redirecionado para fora do admin");
    await snapPage(solo.page, "D04-motorista-em-admin");
    const mate = await openUser(browser, "matowner", { errors }); await mate.page.waitForTimeout(2500);
    await enterRole(mate.page, "Administrador"); await pushRoute(mate.page, "/admin/fleet", { activeTab: "history" }); await mate.page.waitForTimeout(3500);
    const txt = await bodyText(mate.page);
    assert.doesNotMatch(txt, /Solo Autônomo|Dudu TV|Operação Homologação 3/, "gestor de outra empresa não vê dados da DC");
    assert.match(txt, /MATECOM/); await snapPage(mate.page, "D04-matecom-historico");
    await mate.context.close();
  }, () => solo?.page);
} finally {
  fs.writeFileSync(path.join(out, "resultado.json"), JSON.stringify({ results, summary: summary(), consoleErrors: errors.slice(0, 40), appLogs: appLogs.slice(0, 80) }, null, 1));
  console.log("RESUMO", JSON.stringify(summary()));
  await browser.close(); await server.close();
  process.exitCode = summary().failed ? 1 : 0;
}
