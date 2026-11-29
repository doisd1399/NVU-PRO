// Competições — telas REAIS (as páginas do app) com dados e serviços simulados, CSS de produção (dist) e Chromium.
// Confere o conteúdo, os botões que aparecem, os dados enviados em cada ação, a ausência de rolagem lateral no celular e salva as capturas.
// Não substitui teste em aparelho real nem o servidor (veja test-competitions.mts, banco simulado).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

let playwright;
try { playwright = await import(process.env.NVU_PLAYWRIGHT_MODULE || "playwright"); }
catch { playwright = await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, "playwright/index.mjs"))); }
const stub = name => path.resolve("scripts/lib/competitionsUi", name);
const swap = { name: "swap", setup(b) {
  const map = [[/\/context\/AppContext$/, "appContext.tsx"], [/\/context\/CompanyContext$/, "companyContext.tsx"], [/\/lib\/firebase$/, "firebase.ts"], [/\/services\/competitionService$/, "competitionService.ts"],
    [/\/services\/chatDirectoryService$/, "chatDirectoryService.ts"], [/\/services\/vehiclePhotoRepository$/, "vehiclePhotoRepository.ts"]];
  b.onResolve({ filter: /.*/ }, args => { if (args.kind === "entry-point") return; for (const [re, file] of map) if (re.test(args.path) && !args.importer.includes("competitionsUi")) return { path: stub(file) }; });
} };
const bundle = await build({ stdin: { sourcefile: "c.tsx", resolveDir: process.cwd(), loader: "tsx", contents: `
import React from "react"; import { createRoot } from "react-dom/client"; import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import CompetitionsPage from "./src/pages/competitions/CompetitionsPage"; import CompetitionDetailPage from "./src/pages/competitions/CompetitionDetailPage";
import CompetitiveProfilePage from "./src/pages/competitions/CompetitiveProfilePage"; import ChallengeCreatePage from "./src/pages/competitions/ChallengeCreatePage";
const Where = () => { const l = useLocation(); (window as any).__path = l.pathname + (l.state ? "|" + JSON.stringify(l.state) : ""); return null; };
const routes = <>{["driver", "admin"].map(base => <Route key={base} path={"/" + base}>
  <Route path="competicoes" element={<CompetitionsPage />} /><Route path="competicoes/novo" element={<ChallengeCreatePage />} />
  <Route path="competicoes/perfil/:kind/:id" element={<CompetitiveProfilePage />} /><Route path="competicoes/:id" element={<CompetitionDetailPage />} /></Route>)}</>;
createRoot(document.getElementById("root")!).render(<MemoryRouter initialEntries={[location.hash.slice(1) || "/driver/competicoes"]}><Where /><Routes>{routes}</Routes></MemoryRouter>);` },
bundle: true, write: false, jsx: "automatic", platform: "browser", format: "iife", loader: { ".css": "empty" }, plugins: [swap], define: { "process.env.NODE_ENV": '"development"', "import.meta.env": "{}" } });
const assets = "dist/assets";
const css = fs.existsSync(assets) ? fs.readdirSync(assets).filter(n => n.endsWith(".css")).map(n => fs.readFileSync(path.join(assets, n), "utf8")).join("\n") : "";
const html = '<!doctype html><html class="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/s.css"></head><body class="nvu-workspace-theme"><div id="root"></div><script src="/app.js"></script></body></html>';
const server = createServer((req, res) => { const t = req.url === "/app.js" ? "text/javascript" : req.url === "/s.css" ? "text/css" : "text/html"; res.writeHead(200, { "Content-Type": t }); res.end(req.url === "/app.js" ? bundle.outputFiles[0].text : req.url === "/s.css" ? css : html); });
await new Promise(r => server.listen(0, "127.0.0.1", r));
const port = server.address().port, shots = process.env.SHOT_DIR || "", browser = await playwright.chromium.launch({ headless: true, args: ["--no-sandbox"], ...(process.env.NVU_CHROMIUM ? { executablePath: process.env.NVU_CHROMIUM } : {}) });
if (shots) fs.mkdirSync(shots, { recursive: true });

// ───────────────────────── dados simulados ─────────────────────────
const NOW = Date.now(), H = 3_600_000;
const m = (uid, name, companyId, companyName, extra = {}) => ({ uid, name, photoURL: "", companyId, companyName, team: "", representative: false, response: "accepted", acceptedVersion: 1, presenceVersion: 0, presenceAtMs: 0, vehicle: null, ...extra });
const veh = (id, name, plate) => ({ vehicleId: id, companyId: "A", name, plate, simulatorId: "sim1", registeredAtMs: NOW - H });
const terms = extra => ({ simulatorId: "sim1", tripGoal: 12, startsAtMs: NOW + 3 * H, endsAtMs: NOW + 27 * H, transport: { cargoType: "Alimentos", notes: "", trailerRule: "any" }, vehicles: { mode: "any", models: [] }, ...extra });
const comp = (id, status, extra = {}) => ({ id, kind: "challenge", modality: "duel", status, title: "Ana × Bia", createdBy: "u2", createdAtMs: NOW - H, updatedAtMs: NOW, version: 1, terms: terms(), participantIds: ["u1", "u2"], invitedIds: [], companyIds: ["A", "B"], companyAuth: {}, proposal: null, passes: {}, event: null, startedAtMs: 0, endedAtMs: 0, closedReason: "", result: null, resultByUid: {}, acceptedVersions: [],
  members: { u2: m("u2", "Bia Reis", "B", "Transportes Beta"), u1: m("u1", "Ana Souza", "A", "DC Transportes", { response: "pending", acceptedVersion: 0 }) }, ...extra });
const both = over => ({ u2: m("u2", "Bia Reis", "B", "Transportes Beta", over?.u2), u1: m("u1", "Ana Souza", "A", "DC Transportes", over?.u1) });
const standing = [{ id: "u1", kind: "driver", label: "Ana Souza", valid: 9, position: 1, outcome: "win" }, { id: "u2", kind: "driver", label: "Bia Reis", valid: 7, position: 2, outcome: "loss" }];
const result = (over = {}) => ({ status: "preliminary", computedAtMs: NOW - H, publishedAtMs: NOW - H, contestUntilMs: NOW + 23 * H, standing, tie: false, winnerIds: ["u1"], contests: [], ...over });
const baseCtx = () => ({
  user: { id: "u1", name: "Ana Souza", role: "driver", roles: ["driver"] }, role: "driver", companyId: "A", companies: [{ id: "A", companyName: "DC Transportes", simulatorId: "sim1", logoUrl: "" }, { id: "B", companyName: "Transportes Beta", simulatorId: "sim1" }],
  simulators: [{ id: "sim1", name: "GTO" }, { id: "sim2", name: "ETS2" }], vehicles: [{ id: "vA1", companyId: "A", name: "Volvo FH 540", plate: "ABC-1D23", status: "available" }, { id: "vA2", companyId: "A", name: "Scania R450", plate: "", status: "available" }, { id: "vA3", companyId: "A", name: "DAF XF", plate: "DAF-0001", status: "maintenance" }],
  directory: { people: [{ kind: "driver", id: "u2", name: "Bia Reis", photoURL: "", subtitle: "Motorista" }, { kind: "driver", id: "u3", name: "Caio Lima", photoURL: "", subtitle: "Motorista" }, { kind: "driver", id: "u4", name: "Davi Melo", photoURL: "", subtitle: "Motorista" }], companies: [{ kind: "company", id: "B", name: "Transportes Beta", photoURL: "", subtitle: "Empresa" }] },
  drivers: { A: [{ uid: "u1", name: "Ana Souza" }, { uid: "u3", name: "Caio Lima" }], B: [{ uid: "u2", name: "Bia Reis" }] }, mine: [], events: [], drafts: [], competitions: {}, progress: {}, profiles: {}, history: [], settings: { passPriceCents: 1500 },
  passes: [{ id: "p1", state: "available" }, { id: "p2", state: "available" }, { id: "p3", state: "reserved", competitionId: "ch1" }, { id: "p4", state: "used", competitionId: "ch2" }], wallet: [],
});
async function page(ctx, hash, { width = 390, height = 844 } = {}) {
  const p = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true }); const errors = []; p.on("pageerror", e => errors.push(e.message)); p.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  await p.addInitScript(({ c }) => { window.__ctx = c; window.__calls = []; }, { c: ctx });
  await p.goto(`http://127.0.0.1:${port}/#${hash}`); await p.waitForTimeout(450);
  p.errors = errors; return p;
}
const noSideScroll = async (p, label) => {
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${label}: sem rolagem lateral`);
  // Campos, botões e grupos nunca passam do canto direito da tela (o cartão poderia esconder o excesso).
  const wide = await p.evaluate(() => [...document.querySelectorAll(".cmp-input, .cmp-select, .cmp-textarea, .cmp-seg, .cmp-facts, .cmp-row, .cmp-vehicle, .b2p-btn")].filter(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > window.innerWidth - 8).map(el => el.className + ":" + Math.round(el.getBoundingClientRect().right)));
  assert.deepEqual(wide, [], `${label}: elementos encostando/passando da borda direita`);
};
const shot = async (p, name) => { if (shots) await p.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }); };
const calls = p => p.evaluate(() => window.__calls);
const done = async p => { assert.deepEqual(p.errors.filter(e => !/Failed to load resource|favicon/.test(e)), [], "sem erros no console"); await p.close(); };
let checks = 0; const test = async (name, run) => { await run(); checks++; console.log("PASS", name); };

try {
  // ───── Hub ─────
  await test("hub: cabeçalho da Central, três abas, passes, desafios por situação e busca de perfil", async () => {
    const c = baseCtx();
    c.mine = [comp("ch1", "invited"), comp("ch2", "live", { title: "Ana × Caio", members: both({ u2: { name: "Caio Lima" }, u1: { presenceVersion: 1, presenceAtMs: 1, vehicle: veh("vA1", "Volvo FH 540", "ABC-1D23") } }), createdBy: "u1", terms: terms({ startsAtMs: NOW - 2 * H }) }),
      comp("ch3", "confirmed", { createdBy: "u1", title: "Dupla × Dupla", modality: "pairs", members: both({ u1: { response: "accepted", acceptedVersion: 1 } }) }), comp("ch4", "preliminary", { title: "Ana × Davi", createdBy: "u1", result: result(), members: both({ u1: { response: "accepted", acceptedVersion: 1 } }) })];
    c.wallet = [{ id: "w1", competitionId: "ev1", amountCents: 5000, state: "pending" }, { id: "w2", competitionId: "ev0", amountCents: 3000, state: "available" }];
    const p = await page(c, "/driver/competicoes");
    assert.equal(await p.getByRole("heading", { name: "Competições", level: 1 }).count(), 1);
    assert.deepEqual((await p.getByRole("tab").allInnerTexts()).map(x => x.replace(/\d+$/, "").trim()), ["Desafios", "Eventos", "Histórico"]);
    const text = (await p.locator("body").innerText()).replace(/\u00a0/g, " ");
    for (const part of ["Seus passes", "Disponíveis", "Reservados", "Utilizados", "Aguardando sua resposta", "Em andamento", "Agendados e aguardando aceites", "Resultado em conferência", "Consultar perfil competitivo", "Novo desafio"]) assert.ok(text.toLowerCase().includes(part.toLowerCase()), `falta: ${part}`);
    assert.match(text, /Sua resposta/, "o convite pendente é destacado");
    await p.getByPlaceholder("Digite ao menos 2 letras").fill("bia"); await p.getByText("Bia Reis").first().waitFor();
    await shot(p, "01-competicoes-desafios"); await noSideScroll(p, "hub"); await p.setViewportSize({ width: 360, height: 800 }); await noSideScroll(p, "hub 360");
    await p.getByRole("button", { name: "Desafiar" }).first().click(); await p.waitForTimeout(150);
    assert.match(await p.evaluate(() => window.__path), /^\/driver\/competicoes\/novo\|\{"opponent":\{"kind":"driver","id":"u2","name":"Bia Reis"/, "Desafiar abre a criação com o adversário selecionado");
    await done(p);
  });
  await test("hub: Eventos (patrocínio sem contato inventado) e Histórico (filtros, prêmios pendente/disponível/em pagamento, ambiente de testes)", async () => {
    const ev = (id, mode, status, extra = {}) => comp(id, status, { kind: "event", modality: "event", title: mode === "fee" ? "Maratona NVU" : "Copa Patrocinada", createdBy: "org", participantIds: ["u3", "u4", "u5"], event: { capacity: 5, mode, title: "x", description: "Evento oficial", feeCents: mode === "fee" ? 1500 : null, sponsorName: "Patrocinador X", prize: mode === "sponsored" ? { totalCents: 100000, shares: [60, 30, 10], sponsorName: "Patrocinador X", funded: true } : null }, members: {}, ...extra });
    const c = baseCtx(); c.events = [ev("ev1", "fee", "invited"), ev("ev2", "sponsored", "invited")];
    c.wallet = [{ id: "w1", competitionId: "ev9", amountCents: 5000, state: "pending" }, { id: "w2", competitionId: "ev8", amountCents: 3000, state: "available" }, { id: "w3", competitionId: "ev7", amountCents: 2500, state: "in_payment" }, { id: "w4", competitionId: "ev6", amountCents: 1000, state: "paid" }];
    c.history = [comp("h1", "completed", { title: "Ana × Bia", simulatorId: "sim1", endedAtMs: NOW - 5 * 86_400_000, resultByUid: { u1: "win" }, result: { ...result({ status: "final" }), homologatedAtMs: NOW - 4 * 86_400_000 }, members: both({ u1: { response: "accepted" } }) }), comp("h2", "cancelled", { title: "Ana × Caio", endedAtMs: NOW - 9 * 86_400_000 })];
    let p = await page(c, "/driver/competicoes"); await p.getByRole("tab", { name: "Eventos" }).click(); await p.waitForTimeout(150);
    let text = (await p.locator("body").innerText()).replace(/\u00a0/g, " ");
    assert.match(text, /Maratona NVU/); assert.match(text, /Copa Patrocinada/); assert.match(text, /Prêmio R\$\s?1\.000,00/); assert.match(text, /O contato oficial de patrocínio ainda não foi configurado/);
    assert.equal(await p.getByRole("button", { name: "Quero patrocinar" }).isDisabled(), true, "sem contato configurado o botão não leva a lugar nenhum");
    assert.equal(await p.getByText("Organização", { exact: true }).count(), 0, "quem não é organização não vê o painel de eventos");
    await shot(p, "02-competicoes-eventos-sem-contato"); await noSideScroll(p, "eventos"); await done(p);
    c.settings = { passPriceCents: 1500, sponsorContact: { label: "Contato oficial NVU", kind: "email", value: "patrocinio@exemplo.org" } };
    p = await page(c, "/driver/competicoes"); await p.getByRole("tab", { name: "Eventos" }).click(); await p.waitForTimeout(150);
    assert.match(await p.getByRole("link", { name: /Quero patrocinar/ }).getAttribute("href"), /^mailto:patrocinio@exemplo\.org/); await shot(p, "03-competicoes-eventos-com-contato"); await done(p);
    p = await page(c, "/driver/competicoes"); await p.getByRole("tab", { name: "Histórico" }).click(); await p.waitForTimeout(250);
    text = (await p.locator("body").innerText()).replace(/\u00a0/g, " ");
    for (const part of ["Ambiente de testes", "Pendente (aguarda homologação)", "Disponível", "Em pagamento", "Pago", "Modalidade", "Simulador", "Período", "Resultado", "Vitória"]) assert.ok(text.toLowerCase().includes(part.toLowerCase()), `falta: ${part}`);
    assert.match(text, /a partir de R\$\s?20,01/); assert.match(text, /segunda a domingo/);
    assert.equal(await p.getByRole("button", { name: /Solicitar pagamento da semana/ }).isEnabled(), true, "saldo disponível R$ 30,00 ≥ mínimo");
    await p.getByRole("button", { name: /Solicitar pagamento/ }).click(); await p.waitForTimeout(150); assert.deepEqual((await calls(p)).map(x => x.name), ["requestPayout"]);
    await shot(p, "04-competicoes-historico"); await noSideScroll(p, "histórico"); await done(p);
  });
  await test("hub: organização vê o painel (novo evento, configurações) e o editor de evento 5/10 com formato com taxa ou patrocinado", async () => {
    const c = baseCtx(); c.user = { id: "org", name: "Organização", role: "senior", roles: ["senior"] }; c.drafts = [comp("ev5", "draft", { kind: "event", modality: "event", title: "Rascunho do evento", members: {}, participantIds: [], event: { capacity: 10, mode: "fee", title: "x", description: "", feeCents: null, prize: null } })];
    const p = await page(c, "/driver/competicoes"); await p.getByRole("tab", { name: "Eventos" }).click(); await p.waitForTimeout(150);
    assert.equal(await p.getByText("Organização", { exact: true }).count(), 1); assert.match((await p.locator("body").innerText()).replace(/\u00a0/g, " "), /Rascunho do evento/);
    await p.getByRole("button", { name: /Novo evento/ }).click(); await p.getByText("Novo evento oficial").waitFor();
    assert.deepEqual(await p.getByRole("button", { name: /participantes$/ }).allInnerTexts(), ["5 participantes", "10 participantes"]);
    assert.match(await p.locator(".nvu-voice-sheet").innerText(), /NÃO vira prêmio em dinheiro/);
    // Os campos da janela (fora da página, em portal) mostram borda e fundo: o estilo não depende de variáveis da página.
    const style = await p.locator(".nvu-voice-sheet .cmp-input").first().evaluate(el => { const c = getComputedStyle(el); return [c.borderTopStyle, c.backgroundColor]; });
    assert.equal(style[0], "solid"); assert.notEqual(style[1], "rgba(0, 0, 0, 0)");
    await p.getByRole("button", { name: "Gratuito patrocinado" }).click(); const sheet = await p.locator(".nvu-voice-sheet").innerText();
    assert.match(sheet, /Participar não exige passe/); assert.match(sheet, /Prêmio total/); assert.match(sheet, /Referência do financiamento/); await shot(p, "05-competicoes-organizacao-evento"); await done(p);
  });

  // ───── Detalhe ─────
  const detail = async (id, ctxOver, name, hash = `/driver/competicoes/${id}`) => { const c = baseCtx(); Object.assign(c, ctxOver); const p = await page(c, hash); await p.waitForTimeout(100); return { p, c, text: (await p.locator("body").innerText()).replace(/\u00a0/g, " "), name }; };
  await test("detalhe: convite — Aceitar, Recusar e Propor remarcação (dados enviados corretos)", async () => {
    const { p, text } = await detail("ch1", { competitions: { ch1: comp("ch1", "invited", { acceptedVersions: [] }) } });
    for (const part of ["Aguardando aceites", "Participantes", "Condições e horário", "Critério de vitória", "Maior número de viagens válidas", "Observações", "Não informado", "Bia Reis", "Ana Souza (você)", "Alterar horário, participantes ou condições exige novo aceite de todos"]) assert.ok(text.toLowerCase().includes(part.toLowerCase()), `falta: ${part}`);
    await shot(p, "06-competicao-convite"); await noSideScroll(p, "convite");
    await p.getByRole("button", { name: "Aceitar", exact: true }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "respond", args: ["ch1", "accept"] });
    await p.getByRole("button", { name: "Recusar", exact: true }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[1], { name: "respond", args: ["ch1", "decline"] });
    await p.getByRole("button", { name: "Propor remarcação" }).click(); await p.getByText("Nada muda até todos aceitarem").waitFor(); await p.getByLabel(/Meta de viagens/).fill("20");
    await p.getByRole("button", { name: "Enviar proposta" }).click(); await p.waitForTimeout(100); const proposal = (await calls(p))[2]; assert.equal(proposal.name, "propose"); assert.equal(proposal.args[1].tripGoal, 20); assert.equal(typeof proposal.args[1].startsAtMs, "number");
    await done(p);
  });
  await test("detalhe: presença escolhe veículo da frota (sem os em manutenção) e envia; versões aceitas aparecem", async () => {
    const confirmed = comp("ch1", "confirmed", { version: 2, members: both({ u1: { response: "accepted", acceptedVersion: 2 }, u2: { acceptedVersion: 2 } }), acceptedVersions: [{ version: 2, atMs: NOW - H, acceptedBy: ["u1", "u2"] }] });
    const { p, text } = await detail("ch1", { competitions: { ch1: confirmed } });
    assert.match(text, /Confirme sua presença/); assert.match(text, /Versão 2 aceita por 2 pessoas/);
    const options = await p.locator("select.cmp-select option").allInnerTexts(); assert.ok(options.some(o => o.includes("Volvo FH 540")) && options.some(o => o.includes("Scania R450")) && !options.some(o => o.includes("DAF XF")), "veículo em manutenção não aparece");
    assert.equal(await p.getByRole("button", { name: "Confirmar presença" }).isDisabled(), true); await p.locator("select.cmp-select").selectOption("vA1");
    await p.getByRole("button", { name: "Confirmar presença" }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "confirmPresence", args: ["ch1", "vA1"] }); await shot(p, "07-competicao-presenca"); await done(p);
  });
  await test("detalhe: ao vivo mostra progresso por participante (viagens válidas, meta, em conferência, atualização) e classificação provisória", async () => {
    const live = comp("ch2", "live", { createdBy: "u1", members: both({ u1: { response: "accepted", presenceVersion: 1, presenceAtMs: 1, vehicle: veh("vA1", "Volvo FH 540", "ABC-1D23") }, u2: { presenceVersion: 1, presenceAtMs: 1, vehicle: { ...veh("vB1", "Scania R", ""), companyId: "B" } } }), terms: terms({ startsAtMs: NOW - 2 * H }) });
    const progress = { members: { u1: { valid: 9, awaiting: 1, lastTripAtMs: NOW - H, updatedAtMs: NOW - 600000 }, u2: { valid: 7, awaiting: 0, lastTripAtMs: NOW - 2 * H, updatedAtMs: NOW - 900000 } }, updatedAtMs: NOW - 600000 };
    const { p, text } = await detail("ch2", { competitions: { ch2: live }, progress: { ch2: progress } });
    for (const part of ["Progresso", "9 de 12", "(75%)", "7 de 12", "1 registro aguardando conferência", "Nenhum registro aguardando conferência", "Classificação provisória", "Em andamento", "Veículo: Volvo FH 540 · ABC-1D23", "Atualizado"]) assert.ok(text.toLowerCase().includes(part.toLowerCase()), `falta: ${part}`);
    assert.equal(await p.getByRole("progressbar", { name: "Progresso de Ana Souza" }).getAttribute("aria-valuenow"), "9");
    assert.equal(await p.getByRole("button", { name: "Cancelar desafio" }).count(), 0, "depois do início não cancela");
    await p.getByRole("button", { name: /Atualizar/ }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "syncProgress", args: ["ch2"] });
    await shot(p, "08-competicao-ao-vivo"); await noSideScroll(p, "ao vivo"); await done(p);
  });
  await test("detalhe: resultado preliminar com contestação (24 h) e, depois, homologado", async () => {
    const pre = comp("ch4", "preliminary", { createdBy: "u1", result: result(), resultByUid: { u1: "win", u2: "loss" }, members: both({ u1: { response: "accepted" }, u2: {} }) });
    const progress = { members: { u1: { valid: 9, awaiting: 0, lastTripAtMs: 0, updatedAtMs: NOW - H }, u2: { valid: 7, awaiting: 0, lastTripAtMs: 0, updatedAtMs: NOW - H } }, updatedAtMs: NOW - H };
    let { p, text } = await detail("ch4", { competitions: { ch4: pre }, progress: { ch4: progress } });
    for (const part of ["Resultado preliminar", "Classificação do resultado preliminar", "Vencedor: Ana Souza", "Seu resultado: Vitória", "Você pode contestar até", "24 horas", "Contestar resultado"]) assert.ok(text.toLowerCase().includes(part.toLowerCase()), `falta: ${part}`);
    assert.equal(await p.getByRole("button", { name: /Homologar/ }).count(), 0, "quem não é da organização não homologa");
    await p.getByRole("button", { name: "Contestar resultado" }).click(); await p.getByText("Motivo (mínimo 10 caracteres)").waitFor(); assert.equal(await p.getByRole("button", { name: "Enviar contestação" }).isDisabled(), true);
    await p.getByLabel(/Motivo/).fill("Faltou contar uma viagem minha"); await p.getByRole("button", { name: "Enviar contestação" }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "contest", args: ["ch4", "Faltou contar uma viagem minha"] });
    await shot(p, "09-competicao-resultado-preliminar"); await done(p);
    ({ p, text } = await detail("ch4", { competitions: { ch4: { ...pre, status: "completed", result: { ...result({ status: "final" }), homologatedBy: "org", homologatedAtMs: NOW } } }, progress: { ch4: progress } }));
    assert.match(text, /Classificação final \(homologada\)/i); assert.match(text, /Resultado homologado em/); assert.match(text, /Concluído/); await shot(p, "10-competicao-homologada"); await done(p);
  });
  await test("detalhe: empate aparece como empate; empresas exigem autorização do gestor (botões só para o gestor)", async () => {
    const tie = result({ tie: true, winnerIds: [], standing: standing.map(s => ({ ...s, valid: 8, position: 1, outcome: "draw" })) });
    const t = comp("ch6", "preliminary", { result: tie, resultByUid: { u1: "draw" }, members: both({ u1: { response: "accepted" } }) });
    let { p, text } = await detail("ch6", { competitions: { ch6: t }, progress: { ch6: { members: { u1: { valid: 8 }, u2: { valid: 8 } } } } });
    assert.match(text, /Empate na liderança: registrado como empate/); assert.match(text, /Seu resultado: Empate/); await done(p);
    const cc = comp("ch7", "invited", { modality: "companies", title: "Empresas", companyIds: ["A", "B"], companyAuth: { A: { status: "authorized", byUid: "m", atMs: NOW, version: 1 } }, members: both({ u1: { response: "accepted", acceptedVersion: 1, representative: true }, u2: { representative: true } }) });
    ({ p, text } = await detail("ch7", { competitions: { ch7: cc }, role: "admin", companyId: "B" }, "x", "/admin/competicoes/ch7"));
    assert.match(text, /Autorize ou recuse a representação da sua empresa/); assert.match(text, /gestor autorizou/); assert.match(text, /gestor ainda não autorizou/);
    await p.getByRole("button", { name: "Autorizar" }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "authorize", args: ["ch7", "B", "authorize"] }); await shot(p, "11-competicao-empresas-autorizacao"); await done(p);
  });
  await test("detalhe: evento — inscrição (taxa reserva passe; patrocinado sem passe), vagas e prêmio; sair do evento", async () => {
    const ev = (mode, extra = {}) => comp("ev1", "invited", { kind: "event", modality: "event", title: "Maratona NVU", createdBy: "org", members: { u3: m("u3", "Caio Lima", "A", "DC Transportes"), u4: m("u4", "Davi Melo", "B", "Transportes Beta") }, participantIds: ["u3", "u4"], companyIds: ["A", "B"],
      event: { capacity: 5, mode, title: "Maratona NVU", description: "Evento oficial da NVU", feeCents: mode === "fee" ? 1500 : null, sponsorName: "Patrocinador X", prize: mode === "sponsored" ? { totalCents: 100000, shares: [60, 30, 10], sponsorName: "Patrocinador X", funded: true } : null }, ...extra });
    let { p, text } = await detail("ev1", { competitions: { ev1: ev("fee") } });
    for (const part of ["2 de 5", "Com taxa pelo serviço", "R$ 15,00", "um passe seu fica reservado", "não há premiação em dinheiro", "Inscrever-me (2/5)"]) assert.ok(text.toLowerCase().includes(part.toLowerCase()), `falta: ${part}`);
    await p.getByRole("button", { name: /Inscrever-me/ }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "join", args: ["ev1"] }); await shot(p, "12-evento-com-taxa"); await done(p);
    ({ p, text } = await detail("ev1", { competitions: { ev1: ev("sponsored") } }));
    for (const part of ["Gratuito patrocinado", "Prêmio total", "R$ 1.000,00", "Patrocinador X", "1º 60% · 2º 30% · 3º 10%", "participar não exige passe"]) assert.ok(text.includes(part.replace("participar", "Participar")) || text.toLowerCase().includes(part.toLowerCase()), `falta: ${part}`);
    await shot(p, "13-evento-patrocinado"); await done(p);
    ({ p, text } = await detail("ev1", { competitions: { ev1: ev("sponsored", { members: { u1: m("u1", "Ana Souza", "A", "DC Transportes"), u3: m("u3", "Caio Lima", "A", "DC Transportes") }, participantIds: ["u1", "u3"] }) } }));
    await p.getByRole("button", { name: "Sair do evento" }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "leave", args: ["ev1"] }); await done(p);
  });
  await test("sem conexão: aviso claro e a ação NÃO é enviada", async () => {
    const c = baseCtx(); c.competitions = { ch1: comp("ch1", "invited") }; c.fromCache = true;
    const p = await page(c, "/driver/competicoes/ch1"); await p.context().setOffline(true); await p.evaluate(() => Object.defineProperty(navigator, "onLine", { value: false, configurable: true })); await p.evaluate(() => window.dispatchEvent(new Event("offline")));
    await p.getByRole("button", { name: "Aceitar", exact: true }).click(); await p.waitForTimeout(150);
    assert.match((await p.locator("body").innerText()).replace(/\u00a0/g, " "), /Sem conexão|dados salvos no aparelho/); assert.deepEqual(await calls(p), [], "nada é enviado sem conexão"); await shot(p, "14-competicao-sem-conexao"); await done(p);
  });

  // ───── Perfil competitivo ─────
  await test("perfil: estreante sem estatísticas fictícias, veículos favoritos (até 3) com dados ausentes como 'Não informado', Desafiar", async () => {
    const c = baseCtx();
    c.profiles = {
      "driver:u3": { success: true, kind: "driver", id: "u3", name: "Caio Lima", photoURL: "", description: "", companyId: "A", companyName: "DC Transportes", debut: true, stats: null, recent: [], favorites: [] },
      "driver:u2": { success: true, kind: "driver", id: "u2", name: "Bia Reis", photoURL: "", description: "", companyId: "B", companyName: "Transportes Beta", debut: false, stats: { completed: 7, wins: 4, losses: 2, draws: 1 },
        recent: [{ competitionId: "h1", title: "Bia × Caio", modality: "duel", simulatorId: "sim1", outcome: "win", endedAtMs: NOW - 86_400_000 }, { competitionId: "h2", title: "Dupla × Dupla", modality: "pairs", simulatorId: "sim1", outcome: "draw", endedAtMs: NOW - 5 * 86_400_000 }],
        favorites: [{ vehicleId: "vA1", available: true, name: "Volvo FH 540", plate: "ABC-1D23", paintCode: "P-12", status: "available", companyId: "B", companyName: "Transportes Beta", simulatorId: "sim1", photoOwnerId: "u2" }, { vehicleId: "vX", available: true, name: "Scania R450", plate: "", paintCode: "", status: "available", companyId: "B", companyName: "", simulatorId: "sim1", photoOwnerId: "u2" }, { vehicleId: "vZ", available: false }] },
    };
    let p = await page(c, "/driver/competicoes/perfil/driver/u3"); let text = (await p.locator("body").innerText()).replace(/\u00a0/g, " ");
    assert.match(text, /Perfil estreante/); assert.match(text, /Descrição\s*\nNão informado/); assert.match(text, /Nenhum veículo favorito destacado/); assert.equal(await p.locator(".cmp-stats").count(), 0, "sem cartões de estatística para estreante");
    await shot(p, "15-perfil-competitivo-estreante"); await done(p);
    p = await page(c, "/driver/competicoes/perfil/driver/u2"); text = (await p.locator("body").innerText()).replace(/\u00a0/g, " ");
    for (const part of ["Concluídas", "Vitórias", "Derrotas", "Empates", "Bia × Caio", "Vitória", "Empate", "Veículos favoritos", "Volvo FH 540", "Identificação: ABC-1D23", "Empresa: Transportes Beta", "Simulador: GTO", "Identificação: Não informado", "Empresa: Não informado", "Pintura: Não informado", "Veículo indisponível"]) assert.ok(text.toLowerCase().includes(part.toLowerCase()), `falta: ${part}`);
    assert.equal(await p.locator(".cmp-vehicle").count(), 3); assert.equal(await p.locator(".cmp-vehicle-photo img").count(), 1, "foto só onde existe; no resto 'Foto não informada'"); assert.ok(((await p.locator("body").innerText()).replace(/\u00a0/g, " ")).includes("Foto não informada"));
    await shot(p, "16-perfil-competitivo-com-resultados"); await noSideScroll(p, "perfil"); await p.getByRole("button", { name: "Desafiar" }).click(); await p.waitForTimeout(150); assert.match(await p.evaluate(() => window.__path), /competicoes\/novo\|\{"opponent":\{"kind":"driver","id":"u2"/); await done(p);
    p = await page(c, "/driver/competicoes/perfil/driver/u1"); await p.waitForTimeout(100);
    c.profiles["driver:u1"] = { ...c.profiles["driver:u3"], id: "u1", name: "Ana Souza" }; await done(p);
    const own = await page(c, "/driver/competicoes/perfil/driver/u1"); assert.equal(await own.getByRole("button", { name: "Desafiar" }).count(), 0, "não se desafia a si mesmo"); await own.getByRole("button", { name: "Editar" }).click();
    await own.getByText("Escolha até 3 da frota cadastrada da empresa.").waitFor(); const items = await own.getByRole("checkbox").allInnerTexts(); assert.equal(items.length, 2, "frota da empresa sem os veículos em manutenção"); await own.getByRole("checkbox").first().click(); await own.getByRole("button", { name: "Salvar favoritos" }).click(); await own.waitForTimeout(100);
    assert.deepEqual((await calls(own))[0], { name: "setFavorites", args: ["driver", ["vA1"], undefined] }); await shot(own, "17-favoritos-editor"); await done(own);
  });

  // ───── Criação do desafio ─────
  await test("criação: adversário já selecionado, condições, passe reservado só ao enviar; sem passe não envia", async () => {
    const c = baseCtx();
    let p = await page(c, "/driver/competicoes/novo"); await p.waitForTimeout(50);
    // sem state: precisa escolher adversário
    assert.equal(await p.getByRole("button", { name: "Enviar convites" }).isDisabled(), true); await p.getByLabel("Buscar motorista").fill("bia"); await p.getByText("Bia Reis").first().waitFor(); await p.getByRole("button", { name: /Escolher/ }).first().click();
    const text = (await p.locator("body").innerText()).replace(/\u00a0/g, " ");
    for (const part of ["Motorista × motorista", "Dupla × dupla", "Veículos permitidos", "Sem prêmio em dinheiro, apostas ou depósitos", "Convidados não precisam de passe", "Ver perfil competitivo", "2 passes disponíveis"]) assert.ok(text.toLowerCase().includes(part.toLowerCase()), `falta: ${part}`);
    assert.equal(await p.getByText("Empresas", { exact: true }).count(), 0, "empresas só para o gestor");
    await p.getByLabel("Meta de viagens").fill("15"); await shot(p, "18-novo-desafio"); await noSideScroll(p, "novo"); await p.setViewportSize({ width: 360, height: 800 }); await noSideScroll(p, "novo 360"); await p.setViewportSize({ width: 390, height: 844 });
    await p.getByRole("button", { name: "Enviar convites" }).click(); await p.waitForTimeout(150);
    const call = (await calls(p))[0]; assert.equal(call.name, "create"); assert.equal(call.args[0].modality, "duel"); assert.deepEqual(call.args[0].opponentIds, ["u2"]); assert.equal(call.args[0].terms.tripGoal, 15); assert.equal(call.args[0].requestId, "req-fixed"); assert.equal(call.args[0].terms.vehicles.mode, "any");
    assert.match(await p.evaluate(() => window.__path), /^\/driver\/competicoes\/ch_new/); await done(p);
    c.passes = [{ id: "p3", state: "reserved", competitionId: "ch1" }, { id: "p4", state: "used", competitionId: "ch2" }];
    p = await page(c, "/driver/competicoes/novo", {}); await p.getByLabel("Buscar motorista").fill("bia"); await p.getByRole("button", { name: /Escolher/ }).first().click();
    assert.equal(await p.getByRole("button", { name: "Enviar convites" }).isDisabled(), true); assert.match((await p.locator("body").innerText()).replace(/\u00a0/g, " "), /Você precisa de um passe de organização disponível/); await shot(p, "19-novo-desafio-sem-passe"); await done(p);
  });
  await test("criação (gestor): confronto de empresas pede representante por empresa; dupla pede parceiro e dois adversários", async () => {
    const c = baseCtx(); c.role = "admin"; c.user = { id: "mA", name: "Gestor A", role: "admin", roles: ["admin"] };
    const p = await page(c, "/admin/competicoes/novo"); assert.deepEqual(p.errors, [], "a página de criação do gestor abre sem erros"); await p.getByRole("radio", { name: "Empresas" }).click();
    assert.match((await p.locator("body").innerText()).replace(/\u00a0/g, " "), /um motorista representante por empresa/); assert.equal(await p.getByRole("button", { name: "Enviar convites" }).isDisabled(), true);
    await p.getByLabel("Buscar empresa").fill("beta"); await p.getByRole("button", { name: /Escolher/ }).first().click(); assert.equal(await p.getByLabel("Representante de Transportes Beta").count(), 1); await shot(p, "20-novo-desafio-empresas");
    await p.getByRole("radio", { name: "Dupla × dupla" }).click(); assert.match((await p.locator("body").innerText()).replace(/\u00a0/g, " "), /seu parceiro/i); assert.match((await p.locator("body").innerText()).replace(/\u00a0/g, " "), /dupla adversária/i); await done(p);
  });
  console.log(`\n${checks} verificações das telas de Competições passaram (páginas reais, dados e serviços simulados).`);
} finally { await browser.close(); server.close(); }
