// v105 — perfis (empresa e motorista), card do ranking e navegação, no app REAL contra emuladores (regras reais, funções reais).
import { createRequire } from "node:module";
import { startApp, startBrowser, openUser, shotDir } from "./e2e/harness.mjs";
import { seedScenario, PROJECT } from "./e2e/seed.mjs";
import { assert, bodyText, enterRole, go, pushRoute, waitText, imageLoaded, expandRankingFilters, makeRunner, shot } from "./e2e/lib.mjs";

const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require(process.cwd() + "/functions/lib/firebaseAdmin.js");
if (!admin.apps.length) admin.initializeApp({ projectId: PROJECT });
await seedScenario({ admin });
const server = await startApp(), browser = await startBrowser(), dir = shotDir("v105-profiles"), { test, summary } = makeRunner();
const errors = [];
try {
  // ───────── Empresário (David, DC Transportes) ─────────
  const a = await openUser(browser, "david", { errors }); await a.page.waitForTimeout(1500); await enterRole(a.page, "Administrador");
  await test("ranking empresarial: card da MATECOM mostra a CAPA da empresa e os botões Ver perfil/Mensagem", async () => {
    await go(a.page, "/ranking", 2500); await waitText(a.page, "Matecom");
    await a.page.locator('[data-testid^="podium-place-"][data-participant-id="matecom"]').click();
    await a.page.getByTestId("ranking-profile-actions").waitFor({ timeout: 20_000 });
    const cover = a.page.getByTestId("ranking-company-cover").locator("img");
    await cover.waitFor({ timeout: 20_000 }); await a.page.waitForTimeout(800);
    assert.equal(await imageLoaded(cover), true, "a capa da empresa carregou");
    assert.match(await a.page.getByTestId("ranking-company-cover").textContent(), /Fretes seguros em todo o Brasil/);
    const actions = a.page.getByTestId("ranking-profile-actions");
    assert.equal(await actions.getByRole("button", { name: /Ver perfil/ }).count(), 1); assert.equal(await actions.getByRole("button", { name: /Mensagem/ }).count(), 1);
    await shot(dir, a.page, "01-admin-card-matecom");
  });
  await test("Ver perfil da empresa abre a página do perfil da empresa (não a pública antiga) com os dados do ranking", async () => {
    await a.page.getByTestId("ranking-profile-actions").getByRole("button", { name: /Ver perfil/ }).click();
    await a.page.waitForURL(/\/admin\/empresa\/matecom$/, { timeout: 20_000 });
    await a.page.locator('[data-profile-view="company"]').waitFor({ timeout: 20_000 });
    await waitText(a.page, "MATECOM"); await waitText(a.page, "Perfil da empresa"); await waitText(a.page, "Resumo do período");
    await a.page.waitForFunction(() => /R\$\s*315\.000,00/.test(document.body.innerText), null, { timeout: 25_000 });
    const text = await bodyText(a.page);
    assert.match(text, /Resumo/); assert.match(text, /Estatísticas/); assert.match(text, /GTO/); assert.match(text, /Fretes seguros em todo o Brasil/);
    assert.equal(await a.page.locator('[data-profile-view="company"] [data-nvu-profile-summary-trips]').innerText(), "9");
    assert.equal(await a.page.locator('[data-profile-view="company"] .nvu-profile-summary-photo').count(), 0, "a capa NÃO se repete no Resumo do período");
    assert.equal(await a.page.locator(".nvu-cover-image img").count() >= 1, true, "capa no topo");
    assert.doesNotMatch(text, /PERFIL PÚBLICO|não encontrada|Não foi possível carregar/i);
    await shot(dir, a.page, "02-admin-company-profile-matecom");
  });
  await test("Estatísticas da empresa: posição no ranking entre empresas, sem Carreira/Atividade (dados que não são públicos)", async () => {
    await a.page.getByRole("button", { name: "Estatísticas" }).click();
    await waitText(a.page, "Entre empresas"); await waitText(a.page, "º de 3 empresas");
    const text = await bodyText(a.page);
    assert.doesNotMatch(text, /Carreira|Atividade no período/);
    await shot(dir, a.page, "03-admin-company-statistics");
    await a.page.getByRole("button", { name: "Resumo" }).click();
  });
  await test("voltar (gesto do Android) retorna ao ranking", async () => {
    await a.page.goBack(); await a.page.waitForTimeout(1500);
    assert.match(a.page.url(), /\/ranking$/);
    await shot(dir, a.page, "04-admin-back-to-ranking");
  });
  await test("própria empresa (gestor): abre a página real e editável, não a cópia", async () => {
    await pushRoute(a.page, "/admin/empresa/dc"); await a.page.waitForURL(/\/admin\/fleet$/, { timeout: 15_000 });
    await a.page.getByRole("button", { name: "Editar empresa" }).waitFor({ timeout: 15_000 });
  });
  await test("perfil de motorista da própria empresa (gestor): página completa, com veículo atual e viagens do histórico", async () => {
    await pushRoute(a.page, "/admin/motorista/dudu"); await a.page.locator('[data-profile-page="profile"]').waitFor({ timeout: 20_000 });
    await waitText(a.page, "Dudu"); await a.page.waitForFunction(() => /R\$\s*224\.728,00/.test(document.body.innerText), null, { timeout: 30_000 });
    assert.equal(await a.page.locator('[data-profile-page="profile"] [data-nvu-profile-summary-trips]').last().innerText(), "8");
    await shot(dir, a.page, "05-admin-driver-dudu");
  });
  await test("motorista sem viagens no período mostra estado vazio claro (sem erro), com veículo e empresa", async () => {
    await pushRoute(a.page, "/admin/motorista/murilo"); await a.page.locator('[data-profile-page="profile"]').waitFor({ timeout: 20_000 });
    await waitText(a.page, "Murilo"); await waitText(a.page, "Iveco S Way");
    const text = await bodyText(a.page);
    assert.match(text, /DC Transportes/); assert.doesNotMatch(text, /Não foi possível carregar|não encontrado/i);
    await shot(dir, a.page, "06-admin-driver-murilo");
  });
  await test("motorista de OUTRA empresa (gestor): mesma página em modo leitura, números do ranking e botão Mensagem", async () => {
    const driverProfileStart = Date.now();
    await pushRoute(a.page, "/admin/motorista/thiago"); await a.page.locator('[data-profile-view="driver"]').waitFor({ timeout: 20_000 });
    const driverProfileMs = Date.now() - driverProfileStart; console.log("  TIMING perfil do motorista (rota → tela):", driverProfileMs, "ms");
    assert.ok(driverProfileMs < 5000, `perfil do motorista abre rápido (${driverProfileMs} ms)`);
    await waitText(a.page, "Thiago Silva"); await a.page.waitForFunction(() => /R\$\s*315\.000,00/.test(document.body.innerText), null, { timeout: 30_000 });
    assert.equal(await a.page.locator('[data-profile-view="driver"] [data-nvu-profile-summary-trips]').innerText(), "9");
    await waitText(a.page, "Scania R 540"); await waitText(a.page, "MATECOM");
    assert.equal(await a.page.getByTestId("profile-message-button").count(), 1);
    await shot(dir, a.page, "07-admin-driver-thiago-foreign");
  });

  await test("motorista com vínculo paralelo na minha empresa mas empresa ATUAL de outra (caso do Dudu): abre a visão de leitura com veículo, números do ranking e a empresa atual", async () => {
    // Vínculo antigo/paralelo ativo na DC; o perfil público e o ranking dizem MATECOM.
    await admin.firestore().doc("companyMembers/thiago_dc").set({ userId: "thiago", companyId: "dc", roles: ["driver"], role: "driver", status: "active", createdAt: admin.firestore.FieldValue.serverTimestamp() });
    await a.page.waitForTimeout(2500);
    await pushRoute(a.page, "/admin/motorista/thiago", { returnUrl: "/ranking" });
    await a.page.locator('[data-profile-view="driver"]').waitFor({ timeout: 20_000 });
    await waitText(a.page, "Thiago Silva"); await waitText(a.page, "Scania R 540"); await waitText(a.page, "MATECOM");
    await a.page.waitForFunction(() => /R\$\s*315\.000,00/.test(document.body.innerText), null, { timeout: 30_000 });
    assert.equal(await a.page.locator('[data-profile-view="driver"] [data-nvu-profile-summary-trips]').innerText(), "9", "viagens do ranking (e não as da empresa errada)");
    assert.doesNotMatch(await bodyText(a.page), /Sem veículo em operação/);
    await shot(dir, a.page, "07b-admin-driver-parallel-membership");
    await admin.firestore().doc("companyMembers/thiago_dc").delete();
  });

  // ───────── Motorista (David como motorista) ─────────
  const d = await openUser(browser, "david", { errors }); await d.page.waitForTimeout(1500); await enterRole(d.page, "Motorista");
  await test("motorista: ranking global → card do Thiago → Ver perfil abre o perfil do motorista (mesma página), não o público", async () => {
    await go(d.page, "/ranking", 2500); await waitText(d.page, "Thiago Caetano");
    await d.page.locator('[data-testid^="podium-place-"][data-participant-id="thiago"]').click(); await d.page.getByTestId("ranking-profile-actions").waitFor({ timeout: 20_000 });
    await d.page.getByTestId("ranking-profile-actions").getByRole("button", { name: /Ver perfil/ }).click();
    await d.page.waitForURL(/\/driver\/motorista\/thiago$/, { timeout: 20_000 }); await d.page.locator('[data-profile-view="driver"]').waitFor({ timeout: 20_000 });
    await waitText(d.page, "Thiago Silva"); await waitText(d.page, "Motorista Parceiro"); await waitText(d.page, "Scania R 540");
    await d.page.waitForFunction(() => /R\$\s*315\.000,00/.test(document.body.innerText), null, { timeout: 30_000 });
    assert.doesNotMatch(await bodyText(d.page), /PERFIL PÚBLICO|Não foi possível carregar/i);
    await shot(dir, d.page, "08-driver-thiago-profile");
  });
  await test("motorista: voltar leva ao ranking", async () => { await d.page.goBack(); await d.page.waitForTimeout(1200); assert.match(d.page.url(), /\/ranking$/);
    // Ao voltar, o card do participante reabre (estado restaurado): é o que o usuário espera ao voltar do perfil.
    await d.page.getByTestId("ranking-profile-actions").waitFor({ timeout: 15_000 });
    await d.page.keyboard.press("Escape"); await d.page.getByTestId("ranking-profile-actions").waitFor({ state: "detached", timeout: 10_000 });
  });
  await test("motorista: ranking empresarial → card da DC (a própria empresa) com capa → perfil da empresa", async () => {
    await expandRankingFilters(d.page); await d.page.getByRole("button", { name: /Empresarial/ }).click(); await d.page.waitForTimeout(1500); await waitText(d.page, "Dc Transportes");
    await d.page.locator('[data-testid^="podium-place-"][data-participant-id="dc"]').click(); await d.page.getByTestId("ranking-company-cover").waitFor({ timeout: 20_000 });
    await shot(dir, d.page, "09-driver-card-dc");
    await d.page.getByTestId("ranking-profile-actions").getByRole("button", { name: /Ver perfil/ }).click();
    await d.page.waitForURL(/\/driver\/empresa\/dc$/, { timeout: 20_000 }); await d.page.locator('[data-profile-view="company"]').waitFor({ timeout: 20_000 });
    await waitText(d.page, "DC Transportes"); await waitText(d.page, "Transportando o futuro por você");
    await d.page.waitForFunction(() => /R\$\s*1\.?\d{3}\.?\d{3}|R\$\s*\d/.test(document.body.innerText), null, { timeout: 25_000 });
    await shot(dir, d.page, "10-driver-company-profile-dc");
  });
  console.log("RESULT", JSON.stringify(summary()));
  console.log("ERRORS", JSON.stringify(errors.filter(line => !/ERR_FAILED|Failed to load resource|favicon/.test(line)).slice(0, 12), null, 1));
  if (summary().failed) process.exitCode = 1;
} finally { await browser.close(); await server.close(); }
