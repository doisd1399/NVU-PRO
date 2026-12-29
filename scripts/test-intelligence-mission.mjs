// Missão ativa, rascunho e progresso (chamado por test-intelligence-ui.mjs, com o mesmo navegador e servidor locais).
import assert from "node:assert/strict";
import path from "node:path";
const URL_BASE = "http://127.0.0.1:4187/scripts/fixtures/intelligence-mission.html";
export async function missionChecks(page, { evidence }) {
  const button = (name, exact = false) => page.getByRole("button", { name, exact }), shot = (name) => page.screenshot({ path: path.join(evidence, name + ".png"), fullPage: true });
  const open = async (query = "") => { await page.goto(URL_BASE + query, { timeout: 60000 }); await page.getByTestId("hub-team").waitFor(); await area("Missões"); await button("Abrir Missão 01").waitFor(); };
  const area = (name) => page.getByRole("navigation", { name: "Áreas do NVU Intelligence" }).getByRole("button", { name }).click();
  const enter = async () => { await button("Abrir Missão 01").click(); await button("Editar Missão 01").waitFor(); };
  const options = async () => { if (await button("Abrir Missão 01").count()) await enter(); await button("Editar Missão 01").click(); await page.getByRole("button", { name: "Excluir" }).waitFor(); };
  // Editar missão: operações, motoristas e planejamento em abas.
  const part = (name) => page.getByRole("group", { name: "Editar", exact: true }).getByRole("button", { name, exact: true }).click();
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  await page.setViewportSize({ width: 390, height: 844 });

  // ── Rascunho: descartado não volta (nem de cópia antiga guardada com outro simulador, nem ao trocar de escopo ou reabrir) ──
  await open();
  const old = await page.evaluate(() => { const draft = { v: 2, step: 5, name: "Rascunho antigo", types: ["carreta"], targets: [], fleet: { truck: { vehicles: [], minimum: 0 }, carreta: { vehicles: [], minimum: 0 }, onibus: { vehicles: [], minimum: 0 } }, audience: "all", driverIds: [], newcomers: true, repeat: false, order: "group", operations: [{ kind: "carreta", item: "s", trips: 1, days: 1 }] };
    localStorage.clear();
    for (const simulator of ["unknown", "wtds"]) localStorage.setItem("nvu.intelligence.v1." + JSON.stringify(["u1", "demo", "admin", simulator]), JSON.stringify(draft));
    localStorage.setItem("nvu.intelligence.v1." + JSON.stringify(["u2", "demo", "admin", "wtds"]), "de outra pessoa"); return Object.keys(localStorage).length; });
  assert.equal(old, 3);
  await open();
  await page.getByText("Rascunho antigo").waitFor();
  page.once("dialog", (d) => d.accept());
  await button("Descartar rascunho").click();
  await page.getByText("Rascunho antigo").waitFor({ state: "detached" });
  await page.evaluate(() => window.setSimulator("wtds")); await page.waitForTimeout(150);
  assert.equal(await page.getByText("Rascunho antigo").count(), 0, "trocar o simulador não traz o rascunho de volta");
  await page.evaluate(() => window.setShown(false)); await page.waitForTimeout(80); await page.evaluate(() => window.setShown(true)); await page.waitForTimeout(150);
  assert.equal(await page.getByText("Rascunho antigo").count(), 0, "voltar à página não traz o rascunho de volta");
  for (const query of ["", "?simulator=wtds"]) { await open(query); assert.equal(await page.getByText("Rascunho antigo").count(), 0, "reabrir não traz o rascunho de volta"); }
  assert.equal(await page.evaluate(() => localStorage.getItem("nvu.intelligence.v1." + JSON.stringify(["u2", "demo", "admin", "wtds"]))), "de outra pessoa", "o de outra pessoa não é tocado");
  // Rascunho em andamento continua guardado, também quando o simulador chega depois.
  await button("Nova missão").click(); await button("Carreta").first().click(); await button("Continuar").click();
  await page.evaluate(() => window.setSimulator("wtds")); await open("?simulator=wtds");
  await page.getByText("Rascunho · Etapa 2 de 5").waitFor();

  // ── Voltar do Android: uma etapa por vez, depois a página inicial, sem sair do aplicativo ──
  await button("Continuar").first().click(); await page.getByText("02 / 05").waitFor();
  await page.evaluate(() => window.androidBack()); await page.getByText("01 / 05").waitFor();
  await page.evaluate(() => window.androidBack()); await page.getByText("Rascunho · Etapa 1 de 5").waitFor();
  assert.equal(await page.evaluate(() => window.exited), undefined);
  page.once("dialog", (d) => d.accept());
  await button("Descartar rascunho").click();

  // ── Missão: números no cartão, a rota na linha do tempo e o prazo do cliente só para ler ──
  await enter(); await page.getByRole("group", { name: "Andamento da missão" }).getByRole("button", { name: "Operações" }).click();
  assert.deepEqual(await page.locator(".iw-head .iw-nums dd").allInnerTexts().then((all) => all.map((t) => t.trim().split(/\s/)[0])), ["9", "90", "3"]);
  // Na empresa, a rota mostra o que está em execução e o concluído; a próxima e as programadas são assunto do motorista. As 9 ficam em Editar missão.
  assert.deepEqual(await page.locator("[data-operation]").evaluateAll((all) => all.map((el) => [el.dataset.operation, el.classList.contains("is-run")])), [["2", true]], "só a operação em execução");
  assert.equal(await page.getByRole("heading", { name: /Próxima operação|Programadas/ }).count(), 0);
  // ── Opções da missão: ao lado do desenho, quantos reboques; as operações ficam só no número de cima ──
  await options();
  assert.deepEqual(await page.locator(".ni-kinds > span").allInnerTexts(), ["1 carroceria", "2 reboques"]);
  assert.equal(await page.getByRole("button", { name: /Editar recompensa/ }).count(), 0, "sem carteiras na lista");
  assert.equal(await page.getByRole("button", { name: /^Editar operação \d+,/ }).count(), 9);
  assert.deepEqual(await page.locator(".ni-tip > span").evaluateAll((all) => all.map((el) => el.getBoundingClientRect().top)).then((t) => t.length === 2 && t[1] > t[0]), true, "dica em duas linhas");
  // Veículos: sem os nomes no cartão e com as regras de troca antes da lista.
  await part("Planejamento");
  const garage = page.locator(".ni-garage-card").filter({ hasText: "Carreta" });
  assert.equal(await garage.getByText("Scania 113").count(), 0);
  await garage.locator(".ni-garage-top").click();
  const at = async (locator) => (await locator.boundingBox()).y;
  assert(await at(garage.getByRole("switch", { name: "Manter o mesmo veículo" })) < await at(garage.getByRole("button", { name: "Iveco S Way" })));
  assert(await at(garage.getByText("Operações até poder trocar")) < await at(garage.getByRole("button", { name: "Iveco S Way" })));
  await shot("mission-page-390");
  // Pagamentos: uma linha por reboque; a mesma regra vale para as operações dele.
  const payments = page.getByRole("region", { name: "Pagamentos" });
  assert.equal(await payments.getByRole("button").count(), 3);
  await payments.getByRole("button", { name: "Configurar pagamento de Baú 3 eixos" }).click();
  let sheet = page.getByRole("dialog", { name: "Pagamentos de Baú 3 eixos" });
  await sheet.getByRole("switch", { name: "Pagar por viagem" }).click(); await sheet.getByLabel("Valor por viagem").pressSequentially("150");
  await sheet.getByText("Mesma regra para as 3 operações").waitFor(); await sheet.getByText("36 viagens × R$ 1,50").waitFor();
  await shot("payments-sheet-390");
  await sheet.getByRole("button", { name: "Salvar", exact: true }).click(); await sheet.waitFor({ state: "detached" });
  let saves = await page.evaluate(() => window.saves.splice(0));
  assert.deepEqual(saves.map((s) => [s.action, s.contractId, s.pay.cents, s.expectedRevision]), [["missionReward", "c1", 150, 5], ["missionReward", "c3", 150, 6], ["missionReward", "c7", 150, 7]]);
  await payments.getByText("R$ 1,50").waitFor();
  await part("Operações");
  // Lápis de uma operação: metas dela e "Mesma regra para as N operações".
  await page.getByRole("button", { name: "Editar operação 01, Rodocaçamba 6 eixos" }).click();
  sheet = page.getByRole("dialog", { name: "Editar operação 01" });
  const same = sheet.getByRole("switch", { name: "Mesma regra para as 3 operações" });
  assert.equal(await same.getAttribute("aria-checked"), "false");
  await sheet.getByRole("button", { name: "Aumentar viagens da operação" }).click();
  await sheet.getByLabel("Valor por viagem").fill("3,00"); await same.click();
  await sheet.getByText(/viagens × R\$ 3,00/).waitFor();
  for (const width of [320, 390, 915]) { await page.setViewportSize({ width, height: width === 915 ? 412 : 810 }); assert(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)); assert(await wide()); await page.screenshot({ path: path.join(evidence, `edit-operation-${width}.png`) }); }
  await page.setViewportSize({ width: 390, height: 844 });
  await sheet.getByRole("button", { name: "Salvar", exact: true }).click(); await sheet.waitFor({ state: "detached" });
  saves = await page.evaluate(() => window.saves.splice(0));
  assert.deepEqual(saves.map((s) => [s.contractId, s.pay.cents]), [["c0", 300], ["c4", 300], ["c6", 300]]);
  assert.deepEqual(await page.evaluate(() => window.contractUpdates), [{ id: "c0", totalDeliveries: 13 }], "só a operação aberta muda de meta");
  // Voltar do Android fecha a folha aberta, não a página.
  await page.getByRole("button", { name: /^Editar operação 03/ }).click(); await page.getByRole("dialog").waitFor();
  assert.equal(await page.getByRole("dialog").getByRole("switch", { name: /Mesma regra para as 3/ }).count(), 1);
  await page.evaluate(() => window.androidBack()); await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.equal(await page.getByRole("button", { name: "Excluir" }).count(), 1, "continua na missão");
  await page.evaluate(() => window.androidBack()); await button("Editar Missão 01").waitFor(); await page.evaluate(() => window.androidBack()); await button("Abrir Missão 01").waitFor();

  // ── Progresso: resposta imediata com servidor lento, trabalho atual na própria página, sem travar ──
  await page.waitForTimeout(1100); await page.evaluate(() => { window.calls = []; });
  const person = (name) => page.locator(".iw-person").filter({ hasText: name }), title = (name) => page.locator(".iw-head").getByRole("heading", { name });
  await area("Intelligence"); await person("Ana Souza").click(); await title("Ana Souza").waitFor({ timeout: 400 });
  const job = page.locator(".iw-op.is-run");
  await job.waitFor({ timeout: 400 }); assert.equal(await job.count(), 1);
  assert.match(await job.innerText(), /Baú 3 eixos/i); assert.match(await job.innerText(), /0 de 12/);
  await job.getByRole("button", { name: "Informações" }).click(); sheet = page.getByRole("dialog", { name: "Informações da operação" });
  assert.match(await sheet.innerText(), /Baú 3 eixos/i); assert.match(await sheet.innerText(), /Scania 113/); assert.match(await sheet.innerText(), /0\s+de 12 viagens/);
  assert.deepEqual(await sheet.locator("[data-action]").evaluateAll((all) => all.map((el) => el.dataset.action)), ["profile", "trips", "vehicle", "cancel"], "as quatro opções de Trabalhos ativos"); assert.equal(await sheet.getByRole("button", { name: /^Editar operação/ }).count(), 1, "o valor por viagem também se define com a operação em andamento");
  await page.evaluate(() => window.androidBack()); await sheet.waitFor({ state: "detached" });
  assert.equal(await button("Trabalho atual").count(), 0, "não leva para outra página");
  await page.getByText("1 de 9 operações").waitFor(); await shot("progress-390");
  const back = async () => { await page.evaluate(() => window.androidBack()); await person("Ana Souza").waitFor(); };
  // Do toque até o texto aparecer, medido na própria página (o robô só toca depois que a animação de entrada para).
  const tap = (name, text) => page.evaluate(([name, text]) => new Promise((done) => { const row = [...document.querySelectorAll(".iw-person")].find((x) => x.textContent.includes(name)), start = performance.now(); row.click();
    const look = () => { const el = document.querySelector(".iw-head"); el?.textContent.includes(name) && el.textContent.includes(text) ? done(performance.now() - start) : performance.now() - start > 5000 ? done(Infinity) : setTimeout(look, 4); }; look(); }), [name, text]);
  await back(); assert(await tap("Bruno Reis", "") < 500, "troca sem esperar o servidor"); await title("Bruno Reis").waitFor();
  assert.equal(await job.count(), 0, "quem não tem trabalho não mostra o do outro");
  // Trocar de novo no meio da consulta: vale o último toque.
  await back(); await person("Carlos Lima").click(); await page.getByText("4 de 9 operações").waitFor(); await page.waitForTimeout(1000);
  assert.equal(await title("Carlos Lima").count(), 1); assert.equal(await page.getByText("4 de 9 operações").count(), 1);
  await back(); assert(await tap("Ana Souza", "1 de 9 operações") < 500, "motorista já visto aparece na hora");
  await back(); await area("Missões"); await button("Abrir Missão 01").waitFor();

  // ── Excluir a missão leva as operações dela ──
  await options(); page.removeAllListeners("dialog");
  let asked = ""; page.once("dialog", (d) => { asked = d.message(); return d.accept(); });
  await page.getByRole("button", { name: "Excluir" }).click();
  await button("Criar com o Intelligence").waitFor();
  assert.match(asked, /9 operações criadas/);
  assert.deepEqual(await page.evaluate(() => [window.saves.splice(0).map((s) => [s.action, s.state]), window.deletedSequences]), [[["setState", "archived"]], [{ id: "f", withMission: true }]]);

  // ── Windows: com a seta do cabeçalho, a de dentro da página some ──
  await page.setViewportSize({ width: 1366, height: 768 }); await open("?windows=1");
  assert.equal(await page.getByRole("button", { name: "Voltar", exact: true }).count(), 0); await options(); await page.getByTestId("windows-back-button").waitFor();
  assert.equal(await page.getByRole("button", { name: "Voltar", exact: true }).count(), 1, "uma seta só");
  await page.screenshot({ path: path.join(evidence, "mission-windows-1366.png") });
  await page.setViewportSize({ width: 1920, height: 1008 }); await page.waitForTimeout(700); await page.screenshot({ path: path.join(evidence, "mission-windows-1920.png") });
  await page.getByTestId("windows-back-button").click(); await button("Editar Missão 01").waitFor(); await page.getByTestId("windows-back-button").click(); await button("Abrir Missão 01").waitFor();
  assert.equal(await page.getByRole("button", { name: "Voltar", exact: true }).count(), 0);
  await area("Intelligence"); await person("Ana Souza").click(); await page.getByText("1 de 9 operações").waitFor(); await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(evidence, "progress-windows-1920.png") });
  await page.setViewportSize({ width: 390, height: 844 }); await open("?light=1"); await options(); await page.waitForTimeout(500); await shot("mission-light-390");
}
