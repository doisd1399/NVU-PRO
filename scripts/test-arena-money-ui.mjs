// Arena NVU com dinheiro — telas REAIS (as páginas do app) com dados e serviços simulados, CSS de produção (dist) e Chromium.
// Confere níveis e prévia de ganho, duração, pagamento (Pix simulado, carteira, retomada), aceite com pagamento, pote do evento, resultado e revanche.
// O dinheiro de verdade é decidido no servidor (test-competition-money-flow.mts); aqui se confere o que a pessoa vê e o que o app envia.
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
  const map = [[/\/context\/AppContext$/, "appContext.tsx"], [/\/context\/CompanyContext$/, "companyContext.tsx"], [/\/lib\/firebase$/, "firebase.ts"], [/\/services\/competitionService$/, "competitionService.ts"], [/\/services\/competitionProofService$/, "competitionProofService.ts"],
    [/\/services\/chatDirectoryService$/, "chatDirectoryService.ts"], [/\/services\/inviteDirectoryService$/, "inviteDirectoryService.ts"], [/\/services\/vehiclePhotoRepository$/, "vehiclePhotoRepository.ts"], [/\/hooks\/useVehiclePhoto$/, "useVehiclePhoto.ts"], [/\/hooks\/useProfileCover$/, "useProfileCover.ts"]];
  b.onResolve({ filter: /.*/ }, args => { if (args.kind === "entry-point") return; for (const [re, file] of map) if (re.test(args.path) && !args.importer.includes("competitionsUi")) return { path: stub(file) }; });
} };
const bundle = await build({ stdin: { sourcefile: "c.tsx", resolveDir: process.cwd(), loader: "tsx", contents: `
import React from "react"; import { createRoot } from "react-dom/client"; import { BrowserRouter, MemoryRouter, Routes, Route, useLocation, useNavigate } from "react-router-dom"; import { handleSafeAppBack } from "./src/lib/safeBackNavigation";
import CompetitionsPage from "./src/pages/competitions/CompetitionsPage"; import CompetitionDetailPage from "./src/pages/competitions/CompetitionDetailPage";
import CompetitiveProfilePage from "./src/pages/competitions/CompetitiveProfilePage"; import ChallengeCreatePage from "./src/pages/competitions/ChallengeCreatePage";
const Where = () => { const l = useLocation(); (window as any).__path = l.pathname + l.search + (l.state ? "|" + JSON.stringify(l.state) : ""); return null; };
const routes = <>{["driver", "admin"].map(base => <Route key={base} path={"/" + base}>
  <Route path="competicoes" element={<CompetitionsPage />} /><Route path="competicoes/novo" element={<ChallengeCreatePage />} />
  <Route path="competicoes/perfil/:kind/:id" element={<CompetitiveProfilePage />} /><Route path="competicoes/:id" element={<CompetitionDetailPage />} /></Route>)}</>;
// Painel do motorista (de onde se entra na Arena) e o MESMO tratamento do botão Voltar do Android que o App usa (handleSafeAppBack).
const Painel = () => { const go = useNavigate(); return <main><h1>Painel do motorista</h1><button type="button" onClick={() => go("/driver/competicoes")}>Abrir Arena</button></main>; };
(window as any).__nativeBack = () => handleSafeAppBack({ canGoBack: window.history.length > 1, exitApp: () => { (window as any).__exited = true; } });
const browserMode = new URLSearchParams(location.search).get("router") === "browser";
createRoot(document.getElementById("root")!).render(browserMode
  ? <BrowserRouter><Where /><Routes><Route path="/driver/painel" element={<Painel />} />{routes}</Routes></BrowserRouter>
  : <MemoryRouter initialEntries={[location.hash.slice(1) || "/driver/competicoes"]}><Where /><Routes>{routes}</Routes></MemoryRouter>);` },
bundle: true, write: false, jsx: "automatic", platform: "browser", format: "iife", loader: { ".css": "empty", ".jpg": "dataurl", ".webp": "dataurl", ".woff2": "empty" }, plugins: [swap], define: { "process.env.NODE_ENV": '"development"', "import.meta.env": "{}" } });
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
const garageProfile = () => ({ success: true, kind: "driver", id: "u1", name: "Ana Souza", photoURL: "", description: "", companyId: "A", companyName: "DC Transportes", debut: false, stats: null, recent: [],
  favorites: [{ vehicleId: "vA1", available: true, name: "Volvo FH 540", category: "truck", paintCode: "", status: "available", companyId: "A", companyName: "DC Transportes", simulatorId: "sim1", photoOwnerId: "u1" },
    { vehicleId: "vA2", available: true, name: "Scania R450", category: "truck", paintCode: "", status: "available", companyId: "A", companyName: "DC Transportes", simulatorId: "sim1", photoOwnerId: "u1" }] });
const baseCtx = () => ({
  user: { id: "u1", name: "Ana Souza", role: "driver", roles: ["driver"] }, role: "driver", companyId: "A", companies: [{ id: "A", companyName: "DC Transportes", simulatorId: "sim1", logoUrl: "" }, { id: "B", companyName: "Transportes Beta", simulatorId: "sim1" }],
  simulators: [{ id: "sim1", name: "GTO" }, { id: "sim2", name: "ETS2" }], vehicles: [{ id: "vA1", companyId: "A", name: "Volvo FH 540", plate: "ABC-1D23", status: "available" }, { id: "vA2", companyId: "A", name: "Scania R450", plate: "", status: "available" }, { id: "vA3", companyId: "A", name: "DAF XF", plate: "DAF-0001", status: "maintenance" }],
  directory: { people: [{ kind: "driver", id: "u2", name: "Bia Reis", photoURL: "", subtitle: "Motorista" }, { kind: "driver", id: "u3", name: "Caio Lima", photoURL: "", subtitle: "Motorista" }, { kind: "driver", id: "u4", name: "Davi Melo", photoURL: "", subtitle: "Motorista" }], companies: [{ kind: "company", id: "B", name: "Transportes Beta", photoURL: "", subtitle: "Empresa" }, { kind: "company", id: "C", name: "Logística Alfa", photoURL: "", subtitle: "Empresa", description: "Cargas refrigeradas pela serra" }] },
  drivers: { A: [{ uid: "u1", name: "Ana Souza" }, { uid: "u3", name: "Caio Lima" }], B: [{ uid: "u2", name: "Bia Reis" }] }, mine: [], events: [], drafts: [], competitions: {}, progress: {}, profiles: { "driver:u1": garageProfile() }, history: [], settings: { passPriceCents: 1500 },
  passes: [{ id: "p1", state: "available" }, { id: "p2", state: "available" }, { id: "p3", state: "reserved", competitionId: "ch1" }, { id: "p4", state: "used", competitionId: "ch2" }], wallet: [],
});
async function page(ctx, hash, { width = 390, height = 844 } = {}) {
  const p = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true }); const errors = []; p.on("pageerror", e => errors.push(e.message)); p.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  await p.addInitScript(({ c }) => { window.__ctx = c; window.__calls = []; window.__coverCalls = []; }, { c: ctx });
  await p.goto(`http://127.0.0.1:${port}/#${hash}`); await p.waitForTimeout(450);
  p.errors = errors; return p;
}
const noSideScroll = async (p, label) => {
  const over = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 ? "" : [...document.querySelectorAll("body *")].filter(el => el.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 4).map(el => `${el.tagName}.${String(el.className).slice(0, 40)}`).join(" | "));
  assert.ok(!over, `${label}: sem rolagem lateral (${over})`);
  // Campos, botões e grupos nunca passam do canto direito da tela (o cartão poderia esconder o excesso).
  const wide = await p.evaluate(() => [...document.querySelectorAll(".cmp-input, .cmp-select, .cmp-textarea, .cmp-facts, .arena-btn, .arena-card, .arena-item, .arena-input, .arena-select, .arena-person, .b2p-btn")].filter(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > window.innerWidth - 8).map(el => el.className + ":" + Math.round(el.getBoundingClientRect().right)));
  assert.deepEqual(wide, [], `${label}: elementos encostando/passando da borda direita`);
};
const shot = async (p, name) => { if (shots) await p.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }); };
const calls = p => p.evaluate(() => window.__calls);
const done = async p => { assert.deepEqual(p.errors.filter(e => !/Failed to load resource|favicon/.test(e)), [], "sem erros no console"); await p.close(); };

let checks = 0; const test = async (name, run) => { await run(); checks++; console.log("PASS", name); };
const inner = async l => (await l.innerText()).replace(/[\u00a0\u202f]/g, " ");
const text = async p => (await p.locator("body").innerText()).replace(/ /g, " ");
const has = (t, parts, what = "") => { for (const part of parts) assert.ok(t.toLowerCase().includes(part.toLowerCase()), `${what} falta: ${part}`); };
/** Convite: o card abre a página dedicada de seleção (voltar + busca); escolher fecha a página. */
const chooseGarage = async (p, name = "Volvo FH 540") => { await p.getByTestId("garage-picker").click(); const sheet = p.getByTestId("vehicle-sheet"); await sheet.waitFor(); await p.waitForTimeout(350); await sheet.getByRole("radio", { name }).click(); await sheet.waitFor({ state: "detached" }); };
const pickInvite0 = async (p, term, name, label = "Buscar motorista") => { await p.getByTestId("invite-card").click(); await p.getByTestId("invite-page").waitFor(); await p.getByLabel(label).fill(term); await p.getByRole("button", { name: typeof name === "string" ? `Escolher ${name}` : name }).click(); await p.getByTestId("invite-page").waitFor({ state: "detached" }); };
const pickInvite = async (p, term, name, label = "Buscar motorista") => {
  const room = p.getByRole("radio", { name: "Procurar adversário" }); if (await room.count() && await room.getAttribute("aria-checked") === "true") await p.getByRole("radio", { name: "Convidar motorista" }).click();
  await pickInvite0(p, term, name, label); const garage = p.getByTestId("garage-picker"); if (await garage.count() && await garage.getAttribute("data-empty") === "1") await chooseGarage(p);
};
const tab = (p, label) => p.getByRole("navigation", { name: "Arena NVU", exact: true }).getByRole("button", { name: label }).click().then(() => p.waitForTimeout(200));
const ev = (id, mode, status, extra = {}) => comp(id, status, { kind: "event", modality: "event", title: id === "ev1" ? "Circuito da Serra" : id === "ev2" ? "Duelo de Frotas" : "Estrada Noturna", createdBy: "org", members: { u3: m("u3", "Caio Lima", "A", "DC Transportes"), u4: m("u4", "Davi Melo", "B", "Transportes Beta") }, participantIds: ["u3", "u4"], companyIds: ["A", "B"],
  event: { capacity: 5, mode, title: "x", description: "Prova de regularidade em rota de serra.", feeCents: mode === "fee" ? 1500 : null, prize: mode === "sponsored" ? { totalCents: 100000, shares: [60, 30, 10], sponsorName: "Patrocinador X", funded: true } : null }, ...extra });
const hubCtx = () => {
  const c = baseCtx();
  c.mine = [comp("ch1", "invited"), comp("ch2", "live", { title: "Ana × Caio", members: both({ u2: { name: "Caio Lima" }, u1: { presenceVersion: 1, presenceAtMs: 1, vehicle: veh("vA1", "Volvo FH 540", "ABC-1D23") } }), createdBy: "u1", terms: terms({ startsAtMs: NOW - 2 * H }) }),
    comp("ch3", "confirmed", { createdBy: "u1", title: "Dupla × Dupla", modality: "pairs", members: both({ u1: { response: "accepted", acceptedVersion: 1 } }) }), comp("ch4", "preliminary", { title: "Ana × Davi", createdBy: "u1", result: result(), members: both({ u1: { response: "accepted", acceptedVersion: 1 } }) })];
  c.events = [ev("ev1", "fee", "invited"), ev("ev2", "sponsored", "invited", { terms: terms({ startsAtMs: NOW + 9 * 86_400_000, endsAtMs: NOW + 10 * 86_400_000 }) }), ev("ev3", "fee", "completed", { terms: terms({ startsAtMs: NOW - 9 * 86_400_000, endsAtMs: NOW - 8 * 86_400_000 }) })];
  c.history = [comp("h1", "completed", { title: "Ana × Bia", simulatorId: "sim1", endedAtMs: NOW - 5 * 86_400_000, resultByUid: { u1: "win" }, result: { ...result({ status: "final" }), homologatedAtMs: NOW - 4 * 86_400_000 }, members: both({ u1: { response: "accepted" } }) }), comp("h2", "cancelled", { title: "Ana × Davi", endedAtMs: NOW - 30 * 86_400_000, members: both({ u1: { response: "accepted" } }) })];
  c.wallet = [{ id: "w1", competitionId: "ev9", amountCents: 5000, state: "pending" }, { id: "w2", competitionId: "ev8", amountCents: 3000, state: "available" }, { id: "w3", competitionId: "ev7", amountCents: 2500, state: "in_payment" }, { id: "w4", competitionId: "ev6", amountCents: 1000, state: "paid" }];
  c.profiles = { "driver:u1": { success: true, kind: "driver", id: "u1", name: "Ana Souza", photoURL: "", description: "Provas de regularidade e rotas de serra.", companyId: "A", companyName: "DC Transportes", debut: false, stats: { completed: 8, wins: 5, losses: 2, draws: 1 }, recent: [],
    favorites: [{ vehicleId: "vA1", available: true, name: "Volvo FH 540", plate: "ABC-1D23", paintCode: "P-12", status: "available", companyId: "A", companyName: "DC Transportes", simulatorId: "sim1", photoOwnerId: "u1" }, { vehicleId: "vX", available: true, name: "Scania R450", plate: "", paintCode: "", status: "available", companyId: "A", companyName: "", simulatorId: "sim1", photoOwnerId: "u1" }, { vehicleId: "vZ", available: false }] } };
  return c;
};


// ───────────────────────── dinheiro: dados simulados ─────────────────────────
const MIN = 60_000;
const MONEY = (over = {}) => ({ success: true, available: true, environment: "test", minAppVersion: 658, walletCents: 0, dailyRemainingCents: 5000, saque: { minCents: 2000 },
  desafio: { tiers: [{ id: "eco", label: "Econômico", stakeCents: 1000 }, { id: "med", label: "Mediano", stakeCents: 1500 }, { id: "luc", label: "Lucrativo", stakeCents: 2000 }], feeBps: 1500, durationsMin: [40, 60, 90] },
  evento: { entryCents: [1000, 1500, 2000], feeBps: 2500, minParticipants: 5, capacity: 20, brackets: [{ from: 5, to: 9, shares: [65, 35] }, { from: 10, to: 14, shares: [50, 30, 20] }, { from: 15, to: 20, shares: [35, 25, 18, 12, 10] }] }, ...over });
const BRACKETS = MONEY().evento.brackets;
const stakeMoney = (tierId, stakeCents, extra = {}) => ({ kind: "challenge", environment: "test", feeBps: 1500, holds: {}, tierId, stakeCents, minDurationMs: 40 * MIN, entryCents: 0, minParticipants: 0, capacity: 0, brackets: [], settled: null, ...extra });
const hold = (cents, state = "held") => ({ paymentId: "pay_x", amountCents: cents, state, atMs: NOW - H });
const potMoney = (extra = {}) => ({ kind: "event", environment: "test", feeBps: 2500, holds: {}, tierId: "", stakeCents: 0, minDurationMs: 0, entryCents: 1000, minParticipants: 5, capacity: 20, brackets: BRACKETS, settled: null, ...extra });
const potEvent = (count, extra = {}) => { const ids = Array.from({ length: count }, (_, i) => `p${i + 1}`);
  return ev("ev1", "pot", "invited", { title: "Copa do Pote", participantIds: ids, members: Object.fromEntries(ids.slice(0, 2).map(id => [id, m(id, `Piloto ${id}`, "A", "DC Transportes")])), event: { capacity: 20, mode: "pot", title: "x", description: "Evento com pote.", feeCents: null, prize: null }, money: potMoney(), ...extra }); };
const norm = s => s.replace(/[  ]/g, " ");
const ntext = async p => norm(await p.locator("body").innerText());
const pushPay = (p, data) => p.evaluate(d => window.__pushPayment("pay_1", d), data);
const sandboxPay = (extra = {}) => ({ ownerId: "u1", ownerName: "Ana Souza", purpose: "stake", tierId: "eco", amountCents: 1000, competitionId: "", environment: "test", provider: "sandbox", state: "awaiting_payment", createdAtMs: NOW, updatedAtMs: NOW, ...extra });
const callNames = async p => (await calls(p)).map(c => c.name);
/** Abre "Com valor em dinheiro", escolhe o nível e o adversário e chega na revisão (para os testes do pagamento). */
const reachReview = async (p, { tier = "Econômico", duration = "" } = {}) => {
  await p.getByRole("radio", { name: "Com valor em dinheiro" }).click(); await p.getByRole("radio", { name: new RegExp(tier) }).click(); if (duration) await p.getByRole("radio", { name: duration, exact: true }).click();
  await pickInvite(p, "bia", "Bia Reis"); await p.waitForTimeout(150); await p.getByRole("button", { name: "Revisar convite" }).click(); await p.getByRole("checkbox").check();
};

try {
  await test("novo desafio com valor: 3 níveis com a prévia do que cada lado recebe, durações opcionais e revisão que NÃO usa passe", async () => {
    const c = baseCtx(); c.money = MONEY(); c.passes = []; const p = await page(c, "/driver/competicoes/novo");
    assert.doesNotMatch(await ntext(p), /Você precisa de um passe/, "antes de escolher o valor, o passe ainda é o padrão"); has(await ntext(p), ["Valor do desafio", "Usar passes", "Com valor em dinheiro"], "bloco do valor"); assert.doesNotMatch(await ntext(p), /Sem valor/, "o texto antigo saiu"); assert.equal(await p.getByTestId("pass-tier-picker").getByRole("radio").count(), 3, "com dinheiro liberado, Usar passes também mostra as três faixas com contador");
    assert.equal(await p.getByTestId("tier-picker").count(), 0, "sem escolher 'com valor', os níveis não aparecem"); assert.equal(await p.getByRole("radio", { name: "40 min", exact: true }).count(), 1, "as durações sugeridas (a partir de 40 min) existem em todo desafio");
    await p.getByRole("radio", { name: "Com valor em dinheiro" }).click(); await p.waitForTimeout(100);
    const picker = norm(await p.getByTestId("tier-picker").innerText());
    has(picker, ["Econômico", "R$ 10,00", "+ R$ 7,00", "Vencedor recebe R$ 17,00", "Mediano", "R$ 15,00", "+ R$ 10,50", "R$ 25,50", "Lucrativo", "R$ 20,00", "+ R$ 14,00", "R$ 34,00", "taxa NVU de 15%", "Se empatar", "devolve", "Se perder", "− R$ 10,00", "− R$ 20,00", "vença 59% das disputas"], "níveis");
    assert.equal(await p.getByRole("radio", { name: /Econômico/ }).getAttribute("aria-checked"), "true", "o primeiro nível já vem escolhido");
    await p.getByRole("radio", { name: /Mediano/ }).click(); assert.equal(await p.getByRole("radio", { name: /Mediano/ }).getAttribute("aria-checked"), "true"); assert.equal(await p.getByRole("radio", { name: /Econômico/ }).getAttribute("aria-checked"), "false");
    has(await ntext(p), ["Ambiente de testes: nenhum pagamento real é feito ou recebido"], "aviso do ambiente");
    assert.deepEqual(await p.getByRole("radiogroup", { name: "Duração" }).getByRole("radio").allInnerTexts(), ["40 min", "1 h", "1 h 30", "Escolher"], "durações sugeridas: 40 min, 1 h, 1 h 30 ou escolher");
    await shot(p, "40-arena-novo-valor-niveis"); await noSideScroll(p, "níveis"); await p.setViewportSize({ width: 360, height: 800 }); await noSideScroll(p, "níveis 360"); await p.setViewportSize({ width: 1100, height: 900 }); await noSideScroll(p, "níveis 1100"); await p.setViewportSize({ width: 390, height: 844 });
    await p.getByRole("radio", { name: "Usar passes" }).click(); assert.equal(await p.getByTestId("tier-picker").count(), 0); assert.equal(await p.getByRole("radio", { name: "40 min", exact: true }).count(), 1, "voltar a 'sem valor' mantém as durações sugeridas");
    await p.getByRole("radio", { name: "Com valor em dinheiro" }).click(); await p.getByRole("radio", { name: /Lucrativo/ }).click(); await p.getByRole("radio", { name: "1 h 30", exact: true }).click();
    await pickInvite(p, "bia", "Bia Reis"); await p.waitForTimeout(100); await p.getByRole("button", { name: "Revisar convite" }).click();
    const review = await ntext(p); has(review, ["Valor do desafio", "Lucrativo · R$ 20,00 cada"], "revisão com valor"); assert.doesNotMatch(review, /Passe de organização|Não usa passe/, "sem a linha do passe"); assert.doesNotMatch(review, /reservado ao enviar/, "sem passe reservado"); assert.doesNotMatch(review, /Você precisa de um passe/, "com valor, zero passes não bloqueia");
    const pay = p.getByRole("button", { name: "Pagar R$ 20,00 e enviar convite" }); assert.equal(await pay.count(), 1); assert.equal(await pay.isDisabled(), true, "sem confirmar a leitura não segue"); await p.getByRole("checkbox").check(); assert.equal(await pay.isDisabled(), false, "com a leitura confirmada e zero passes, o envio com valor é liberado");
    await shot(p, "41-arena-novo-valor-revisao"); await noSideScroll(p, "revisão com valor"); assert.deepEqual(await callNames(p), [], "nada é enviado antes do pagamento"); await done(p);
  });

  await test("pagar o desafio (Pix simulado): termos obrigatórios, pagamento criado com o nível certo e SÓ DEPOIS o desafio é enviado com o pagamento anexado", async () => {
    const c = baseCtx(); c.money = MONEY(); c.passes = []; const p = await page(c, "/driver/competicoes/novo"); await reachReview(p, { tier: "Mediano", duration: "40 min" });
    await p.getByRole("button", { name: "Pagar R$ 15,00 e enviar convite" }).click(); const screen = p.getByTestId("money-pay"); await screen.waitFor(); assert.equal(await screen.getAttribute("data-step"), "choose");
    const body = norm(await screen.innerText()); has(body, ["Desafio Mediano", "R$ 15,00", "Fica retido até o resultado", "Carteira da Arena", "(insuficiente)", "Pix (simulado)", "Nenhum valor real", "Tenho 18 anos ou mais", "não é aposta nem jogo de azar", "Ambiente de testes", "Teste"], "tela de pagamento");
    assert.equal(await screen.getByRole("radio", { name: /Carteira da Arena/ }).isDisabled(), true, "sem saldo, a carteira não pode ser escolhida"); assert.equal(await screen.getByRole("radio", { name: /Pix/ }).getAttribute("aria-checked"), "true");
    const cta = screen.getByRole("button", { name: "Continuar (teste)" }); assert.equal(await cta.isDisabled(), true, "sem aceitar os termos não segue"); await p.waitForTimeout(600); await shot(p, "42-arena-pagar-termos"); await noSideScroll(p, "pagar"); await p.setViewportSize({ width: 360, height: 800 }); await noSideScroll(p, "pagar 360"); await p.setViewportSize({ width: 390, height: 844 });
    await screen.getByRole("checkbox").check(); assert.equal(await cta.isDisabled(), false); await cta.click(); await p.waitForTimeout(150);
    assert.deepEqual((await calls(p)).map(x => [x.name, x.args[0]]), [["createPayment", { purpose: "stake", tierId: "med", method: "pix", acceptTerms: true, requestId: "req-fixed" }]], "o pedido leva o nível, a forma e o aceite dos termos");
    await pushPay(p, sandboxPay({ tierId: "med", amountCents: 1500 })); await p.waitForTimeout(150); assert.equal(await screen.getAttribute("data-step"), "pay"); has(norm(await screen.innerText()), ["Pagamento de teste", "PAGAMENTO DE TESTE", "Simular pagamento", "Cancelar pagamento"], "etapa do pagamento"); assert.deepEqual(await callNames(p), ["createPayment"], "o desafio ainda NÃO foi enviado");
    await shot(p, "43-arena-pagar-simular"); await screen.getByRole("button", { name: "Simular pagamento" }).click(); await p.waitForTimeout(250);
    const log = await calls(p); assert.deepEqual(log.map(x => x.name), ["createPayment", "confirmPaymentSandbox", "create"], "criar pagamento → confirmar → enviar o desafio");
    assert.deepEqual(log[1].args, ["pay_1"]); const sent = log[2].args[0]; assert.deepEqual(sent.money, { tierId: "med", paymentId: "pay_1" }, "o desafio carrega o nível e o pagamento confirmado"); assert.deepEqual(sent.opponentIds, ["u2"]);
    assert.equal(sent.terms.endsAtMs - sent.terms.startsAtMs, 40 * MIN, "a duração sugerida escolhida (40 min) vai no convite");
    assert.match(await p.evaluate(() => window.__path), /^\/driver\/competicoes\/ch_new/, "abre a sala do desafio"); await done(p);
  });

  await test("pagar o desafio com a carteira: um toque, sem Pix; pagamento já confirmado é retomado sem cobrar de novo", async () => {
    const c = baseCtx(); c.money = MONEY({ walletCents: 5000 }); c.passes = []; c.payResult = { state: "confirmed", provider: "wallet", amountCents: 1000 }; let p = await page(c, "/driver/competicoes/novo"); await reachReview(p, { tier: "Econômico" });
    await p.getByRole("button", { name: "Pagar R$ 10,00 e enviar convite" }).click(); const screen = p.getByTestId("money-pay"); await screen.waitFor();
    assert.equal(await screen.getByRole("radio", { name: /Carteira da Arena/ }).getAttribute("aria-checked"), "true", "com saldo, a carteira vem escolhida"); has(norm(await screen.innerText()), ["Saldo R$ 50,00"], "saldo");
    const cta = screen.getByRole("button", { name: "Pagar R$ 10,00 com a carteira" }); await screen.getByRole("checkbox").check(); await cta.click(); await p.waitForTimeout(250);
    const log = await calls(p); assert.deepEqual(log.map(x => x.name), ["createPayment", "create"], "carteira confirma na hora: sem etapa de Pix"); assert.equal(log[0].args[0].method, "wallet"); assert.deepEqual(log[1].args[0].money, { tierId: "eco", paymentId: "pay_1" }); await done(p);
    const r = baseCtx(); r.money = MONEY(); r.passes = []; r.payments = [{ id: "pay_9", ownerId: "u1", purpose: "stake", tierId: "eco", amountCents: 1000, competitionId: "", environment: "test", provider: "sandbox", state: "confirmed", createdAtMs: NOW - H, updatedAtMs: NOW - H, confirmedAtMs: NOW - H }];
    p = await page(r, "/driver/competicoes/novo"); await reachReview(p, { tier: "Econômico" }); await p.getByRole("button", { name: "Pagar R$ 10,00 e enviar convite" }).click(); const again = p.getByTestId("money-pay"); await again.waitFor();
    has(norm(await again.getByTestId("money-pay-resume").innerText()), ["Você já tem este pagamento confirmado", "Pago", "R$ 10,00"], "retomada"); await again.getByRole("button", { name: "Usar este pagamento" }).click(); await p.waitForTimeout(250);
    const used = await calls(p); assert.deepEqual(used.map(x => x.name), ["create"], "não cobra de novo"); assert.deepEqual(used[0].args[0].money, { tierId: "eco", paymentId: "pay_9" }); await done(p);
  });

  await test("limites e avisos: sem liberação nada de dinheiro aparece; Faturamento não tem valor; limite diário bloqueia com o motivo; recusa do servidor aparece na tela", async () => {
    const off = baseCtx(); let p = await page(off, "/driver/competicoes/novo"); assert.equal(await p.getByTestId("money-block").count(), 0, "chave desligada: nada de dinheiro"); assert.doesNotMatch(await ntext(p), /Com valor em dinheiro|Ambiente de testes|Se vencer/); assert.equal(await p.getByTestId("pass-block").count(), 1, "só passes: as três faixas com contador"); assert.equal(await p.getByTestId("pass-tier-picker").getByRole("radio").count(), 3);
    await pickInvite(p, "bia", "Bia Reis"); await p.getByRole("button", { name: "Revisar convite" }).click(); has(await ntext(p), ["Enviar convite"], "revisão sem valor"); assert.doesNotMatch(await ntext(p), /Passe de organização|reservado ao enviar/, "sem a linha do passe"); assert.equal(await p.getByRole("button", { name: "Enviar convite" }).count(), 1); await done(p);
    const c = baseCtx(); c.money = MONEY({ dailyRemainingCents: 500 }); p = await page(c, "/driver/competicoes/novo"); await p.getByRole("radio", { name: "Faturamento" }).click(); await p.waitForTimeout(100);
    has(await ntext(p), ["O valor em dinheiro vale em duelo e dupla × dupla, nos modos Mais viagens e Corrida."], "faturamento sem valor"); assert.equal(await p.getByTestId("tier-picker").count(), 0); assert.equal(await p.getByRole("radio", { name: "Com valor em dinheiro" }).count(), 0, "sem a opção de valor em Faturamento");
    await p.getByRole("radio", { name: "Mais viagens" }).click(); await reachReview(p, { tier: "Econômico" }); await p.getByRole("button", { name: "Pagar R$ 10,00 e enviar convite" }).click(); const screen = p.getByTestId("money-pay"); await screen.waitFor(); await screen.getByRole("checkbox").check();
    has(norm(await screen.innerText()), ["Seu limite diário de disputas não comporta mais R$ 10,00 hoje."], "limite diário"); assert.equal(await screen.getByRole("button", { name: "Continuar (teste)" }).isDisabled(), true, "o botão fica desligado e o MOTIVO aparece escrito"); await done(p);
    const bad = baseCtx(); bad.money = MONEY(); bad.passes = []; bad.payError = { code: "failed-precondition", message: "functions/failed-precondition: AGE_TERMS: É preciso aceitar os termos para pagar." };
    p = await page(bad, "/driver/competicoes/novo"); await reachReview(p, { tier: "Econômico" }); await p.getByRole("button", { name: "Pagar R$ 10,00 e enviar convite" }).click(); const err = p.getByTestId("money-pay"); await err.waitFor(); await err.getByRole("checkbox").check(); await err.getByRole("button", { name: "Continuar (teste)" }).click(); await p.waitForTimeout(200);
    assert.match(norm(await err.innerText()), /É preciso aceitar os termos para pagar/); assert.doesNotMatch(await err.innerText(), /AGE_TERMS/, "sem código técnico na tela"); assert.deepEqual(await callNames(p), [], "nada foi enviado"); await err.getByRole("button", { name: "Voltar" }).click(); await p.waitForTimeout(100); assert.equal(await p.getByTestId("money-pay").count(), 0, "Voltar fecha o pagamento e a revisão continua"); has(await ntext(p), ["Confirme o convite"], "revisão mantida"); await done(p);
  });

  await test("convite com valor: o convidado vê o que paga e o que pode ganhar, e aceita com 'Pagar e aceitar'; sem liberação o botão fica desligado", async () => {
    const c = baseCtx(); c.money = MONEY(); c.competitions = { ch1: comp("ch1", "invited", { money: stakeMoney("eco", 1000, { holds: { u2: hold(1000) } }) }) };
    const p = await page(c, "/driver/competicoes/ch1"); const summary = norm(await p.getByTestId("challenge-money").innerText()); has(summary, ["Desafio com valor (ambiente de testes)", "R$ 10,00", "cada participante", "Vencedor recebe R$ 17,00", "taxa NVU de 15%", "o valor volta inteiro para a carteira", "Nenhum passe é usado", "Duração mínima: 40 min"], "resumo do valor");
    assert.equal(await p.getByRole("button", { name: "Aceitar", exact: true }).count(), 0, "o aceite passa pelo pagamento"); const accept = p.getByRole("button", { name: "Pagar R$ 10,00 e aceitar" }); assert.equal(await accept.isDisabled(), false); await shot(p, "44-arena-convite-valor"); await noSideScroll(p, "convite com valor");
    await accept.click(); const screen = p.getByTestId("money-pay"); await screen.waitFor(); has(norm(await screen.innerText()), ["Ana × Bia", "R$ 10,00"], "pagamento do convite"); await screen.getByRole("checkbox").check(); await screen.getByRole("button", { name: "Continuar (teste)" }).click(); await p.waitForTimeout(150);
    await pushPay(p, sandboxPay()); await p.waitForTimeout(120); await screen.getByRole("button", { name: "Simular pagamento" }).click(); await p.waitForTimeout(250);
    const log = await calls(p); assert.deepEqual(log.map(x => x.name), ["createPayment", "confirmPaymentSandbox", "respond"]); assert.deepEqual(log[0].args[0], { purpose: "stake", tierId: "eco", method: "pix", acceptTerms: true, requestId: "req-fixed" }); assert.deepEqual(log[2].args, ["ch1", "accept", "pay_1"], "aceita com o pagamento anexado"); await done(p);
    const off = baseCtx(); off.competitions = c.competitions; const q = await page(off, "/driver/competicoes/ch1"); assert.equal(await q.getByRole("button", { name: "Pagar R$ 10,00 e aceitar" }).isDisabled(), true, "dinheiro não liberado para esta pessoa: não aceita"); assert.equal(await q.getByRole("button", { name: "Recusar" }).isDisabled(), false, "recusar continua possível"); await done(q);
    const free = baseCtx(); free.competitions = { ch1: comp("ch1", "invited") }; const r = await page(free, "/driver/competicoes/ch1"); assert.equal(await r.getByRole("button", { name: "Aceitar", exact: true }).count(), 1, "sem valor, o aceite de sempre"); assert.equal(await r.getByTestId("challenge-money").count(), 0); await done(r);
  });

  await test("evento com pote: o pote cresce a cada inscrição, mostra as inscrições que faltam, a faixa de premiação e a inscrição paga abre o pagamento", async () => {
    const few = baseCtx(); few.money = MONEY(); few.competitions = { ev1: potEvent(3) }; let p = await page(few, "/driver/competicoes/ev1");
    assert.equal(norm(await p.getByTestId("pot-value").innerText()), "R$ 22,50", "3 inscrições de R$ 10,00 menos 25%"); const missing = norm(await p.getByTestId("pot-missing").innerText()); has(missing, ["Faltam 2 inscrições para o evento acontecer", "mínimo 5", "todas as inscrições são devolvidas"], "faltam inscrições");
    has(norm(await p.getByTestId("event-pot").innerText()), ["3 de 20 inscritos", "inscrição R$ 10,00", "Premiação acumulada", "Previsão da premiação", "Com 5 inscritos", "pote R$ 37,50", "1º R$ 24,38", "2º R$ 13,12", "Com 10 inscritos", "Com 15 inscritos", "Taxa de organização NVU: 25%", "Quem fica na premiação recebe mais do que pagou"], "pote com 3");
    assert.equal(await p.getByTestId("pot-prizes").count(), 0, "abaixo do mínimo não há tabela de prêmios"); await shot(p, "45-arena-evento-pote-3"); await noSideScroll(p, "pote 3");
    await p.getByRole("button", { name: "Inscrever-se" }).click(); await p.getByRole("button", { name: "Pagar R$ 10,00 e se inscrever" }).waitFor(); const sheet = await ntext(p); has(sheet, ["Confirme sua vaga", "Inscrição de R$ 10,00", "não usa passe", "volta inteiro para a sua carteira"], "folha da inscrição"); assert.doesNotMatch(sheet, /1 passe reservado/);
    const go = p.getByRole("button", { name: "Pagar R$ 10,00 e se inscrever" }); assert.equal(await go.isDisabled(), true, "sem confirmar a leitura não segue"); await p.getByRole("checkbox").check(); await go.click(); const screen = p.getByTestId("money-pay"); await screen.waitFor();
    has(norm(await screen.innerText()), ["Inscrição · Copa do Pote", "R$ 10,00", "Se o evento não chegar ao mínimo de inscritos, volta para a sua carteira"], "pagamento da inscrição"); await screen.getByRole("checkbox").check(); await screen.getByRole("button", { name: "Continuar (teste)" }).click(); await p.waitForTimeout(150);
    assert.deepEqual((await calls(p))[0].args[0], { purpose: "event_entry", entryCents: 1000, method: "pix", acceptTerms: true, requestId: "req-fixed" }, "a inscrição vai sem nível: o valor é o da inscrição");
    await pushPay(p, sandboxPay({ purpose: "event_entry", tierId: "" })); await p.waitForTimeout(120); await screen.getByRole("button", { name: "Simular pagamento" }).click(); await p.waitForTimeout(250);
    const log = await calls(p); assert.deepEqual(log.map(x => x.name), ["createPayment", "confirmPaymentSandbox", "join"]); assert.deepEqual(log[2].args, ["ev1", "pay_1"], "inscreve com o pagamento anexado"); await done(p);
    const ok = baseCtx(); ok.money = MONEY(); ok.competitions = { ev1: potEvent(6) }; p = await page(ok, "/driver/competicoes/ev1"); assert.equal(norm(await p.getByTestId("pot-value").innerText()), "R$ 45,00", "6 × R$ 10,00 menos 25%"); assert.equal(await p.getByTestId("pot-missing").count(), 0);
    const prizes = norm(await p.getByTestId("pot-prizes").innerText()); has(prizes, ["1º lugar · 65%", "R$ 29,25", "2º lugar · 35%", "R$ 15,75"], "premiação com 6"); has(norm(await p.getByTestId("event-pot").innerText()), ["O evento está confirmado com 6 inscritos", "Com 10 inscritos a premiação sobe para 3 colocações"], "evento confirmado");
    await shot(p, "46-arena-evento-pote-6"); await noSideScroll(p, "pote 6"); await p.setViewportSize({ width: 360, height: 800 }); await noSideScroll(p, "pote 360"); await p.setViewportSize({ width: 1100, height: 900 }); await noSideScroll(p, "pote 1100"); await done(p);
  });

  await test("resultado com valor: retido, prévia, prêmio recebido, sem prêmio, devolução; 'Pedir revanche' reabre o desafio com as mesmas pessoas e o mesmo nível", async () => {
    const final = (over = {}) => comp("h1", "completed", { title: "Ana × Bia", endedAtMs: NOW - 2 * H, resultByUid: { u1: "win", u2: "loss" }, result: { ...result({ status: "final" }), homologatedAtMs: NOW - H }, members: both({ u1: { response: "accepted" }, u2: { response: "accepted" } }),
      money: stakeMoney("eco", 1000, { holds: { u1: hold(1000, "settled"), u2: hold(1000, "settled") }, settled: { atMs: NOW - H, feeCents: 300, reason: "winner" } }), moneyProjection: { reason: "winner", feeCents: 300, entries: { u1: { kind: "prize", amountCents: 1700 } } }, ...over });
    const c = baseCtx(); c.money = MONEY(); c.competitions = { h1: final() }; let p = await page(c, "/driver/competicoes/h1");
    let box = norm(await p.getByTestId("money-result").innerText()); has(box, ["Você recebeu", "R$ 17,00 entraram na sua carteira da Arena"], "vencedor"); await shot(p, "47-arena-resultado-valor"); await noSideScroll(p, "resultado com valor");
    has(await ntext(p), ["Revanche", "Pedir revanche", "o mesmo nível"], "revanche"); await p.getByRole("button", { name: "Pedir revanche" }).click(); await p.waitForTimeout(250);
    const where = await p.evaluate(() => window.__path); assert.match(where, /^\/driver\/competicoes\/novo\|/); const state = JSON.parse(where.split("|")[1]).rematch; assert.equal(state.modality, "duel"); assert.equal(state.tierId, "eco"); assert.equal(state.scoring, "trips"); assert.deepEqual(state.opponents.map(o => o.id), ["u2"], "mesmas pessoas");
    has(await ntext(p), ["Bia Reis"], "adversário preenchido"); assert.equal(await p.getByRole("radio", { name: /Econômico/ }).getAttribute("aria-checked"), "true", "mesmo nível já escolhido"); assert.equal(await p.getByRole("radio", { name: "Com valor em dinheiro" }).getAttribute("aria-checked"), "true");
    assert.deepEqual(await callNames(p), [], "a revanche não cobra nada até a pessoa pagar de novo"); await done(p);
    const lost = baseCtx(); lost.money = MONEY(); lost.competitions = { h1: final({ resultByUid: { u1: "loss", u2: "win" }, moneyProjection: { reason: "winner", feeCents: 300, entries: { u2: { kind: "prize", amountCents: 1700 } } } }) }; p = await page(lost, "/driver/competicoes/h1");
    box = norm(await p.getByTestId("money-result").innerText()); has(box, ["Sem prêmio desta vez", "Você colocou R$ 10,00", "a revanche está a um toque"], "perdedor"); assert.doesNotMatch(box, /Você recebeu/); await done(p);
    const draw = baseCtx(); draw.money = MONEY(); draw.competitions = { h1: final({ resultByUid: { u1: "draw", u2: "draw" }, moneyProjection: { reason: "draw", feeCents: 0, entries: { u1: { kind: "refund", amountCents: 1000 }, u2: { kind: "refund", amountCents: 1000 } } } }) }; p = await page(draw, "/driver/competicoes/h1");
    box = norm(await p.getByTestId("money-result").innerText()); has(box, ["Valor devolvido", "R$ 10,00 voltaram para a sua carteira da Arena (sem taxa)"], "empate devolve sem taxa"); await done(p);
    const live = baseCtx(); live.money = MONEY(); live.competitions = { h1: comp("h1", "preliminary", { title: "Ana × Bia", result: result(), resultByUid: {}, members: both({ u1: { response: "accepted" }, u2: { response: "accepted" } }), money: stakeMoney("eco", 1000, { holds: { u1: hold(1000), u2: hold(1000) } }), moneyProjection: { reason: "winner", feeCents: 300, entries: { u1: { kind: "prize", amountCents: 1700 } } } }) };
    p = await page(live, "/driver/competicoes/h1"); box = norm(await p.getByTestId("money-result").innerText()); has(box, ["A receber (prévia)", "R$ 17,00 entram na carteira quando o resultado for homologado"], "prévia"); assert.equal(await p.getByRole("button", { name: "Pedir revanche" }).count(), 0, "revanche só depois de concluído"); await done(p);
    const held = baseCtx(); held.money = MONEY(); held.competitions = { ch2: comp("ch2", "live", { members: both({ u1: { response: "accepted", presenceVersion: 1, presenceAtMs: 1, vehicle: veh("vA1", "Volvo FH 540", "ABC-1D23") }, u2: { response: "accepted" } }), terms: terms({ startsAtMs: NOW - H }), money: stakeMoney("eco", 1000, { holds: { u1: hold(1000), u2: hold(1000) } }) }) };
    p = await page(held, "/driver/competicoes/ch2"); has(norm(await p.getByTestId("money-result").innerText()), ["Valor retido", "R$ 10,00 ficam retidos até o resultado ser homologado"], "retido"); await done(p);
  });

  await test("carteira: o extrato mostra prêmio, devolução e pagamento com a carteira, e o saque vale a partir de R$ 20,00", async () => {
    const c = hubCtx(); c.money = MONEY({ walletCents: 3200 });
    c.wallet = [{ id: "w1", competitionId: "h1", amountCents: 1700, state: "available", kind: "prize" }, { id: "w2", competitionId: "h2", amountCents: 1000, state: "available", kind: "refund" }, { id: "w3", competitionId: "h3", amountCents: -1500, state: "available", kind: "spend" }, { id: "w4", competitionId: "h4", amountCents: 2000, state: "available", kind: "prize" }];
    const p = await page(c, "/driver/competicoes?v=pagamento"); await p.waitForTimeout(150); const t = await ntext(p); has(t, ["Prêmio · ", "Devolução · ", "Pagamento com a carteira · ", "R$ 32,00", "a partir de R$ 20,00", "os gestores são avisados"], "extrato e saque");
    assert.equal(await p.getByRole("button", { name: /Solicitar pagamento da semana/ }).isDisabled(), false, "com R$ 32,00 o saque está liberado"); await shot(p, "48-arena-carteira-extrato"); await noSideScroll(p, "carteira"); await done(p);
    const exact = hubCtx(); exact.wallet = [{ id: "w1", competitionId: "x", amountCents: 2000, state: "available", kind: "prize" }]; const q = await page(exact, "/driver/competicoes?v=pagamento"); await q.waitForTimeout(150);
    assert.equal(await q.getByRole("button", { name: /Solicitar pagamento da semana/ }).isDisabled(), false, "exatamente R$ 20,00 já pode sacar (a partir de)"); await done(q);
  });

  console.log(`\n${checks} verificações das telas do dinheiro da Arena passaram (páginas reais, dados e serviços simulados).`);
} finally { await browser.close(); server.close(); }
