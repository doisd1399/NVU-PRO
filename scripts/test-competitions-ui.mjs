// Arena NVU (Competições) — telas REAIS (as páginas do app) com dados e serviços simulados, CSS de produção (dist) e Chromium.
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
  const map = [[/\/context\/AppContext$/, "appContext.tsx"], [/\/context\/CompanyContext$/, "companyContext.tsx"], [/\/lib\/firebase$/, "firebase.ts"], [/\/services\/competitionService$/, "competitionService.ts"], [/\/services\/competitionProofService$/, "competitionProofService.ts"],
    [/\/services\/chatDirectoryService$/, "chatDirectoryService.ts"], [/\/services\/inviteDirectoryService$/, "inviteDirectoryService.ts"], [/\/vehiclePhotoRepository$/, "vehiclePhotoRepository.ts"], [/\/hooks\/useVehiclePhoto$/, "useVehiclePhoto.ts"], [/\/hooks\/useProfileCover$/, "useProfileCover.ts"]];
  b.onResolve({ filter: /.*/ }, args => { if (args.kind === "entry-point") return; for (const [re, file] of map) if (re.test(args.path) && !args.importer.includes("competitionsUi")) return { path: stub(file) }; });
} };
const bundle = await build({ stdin: { sourcefile: "c.tsx", resolveDir: process.cwd(), loader: "tsx", contents: `
import React from "react"; import { createRoot } from "react-dom/client"; import { BrowserRouter, MemoryRouter, Routes, Route, useLocation, useNavigate } from "react-router-dom"; import { handleSafeAppBack } from "./src/lib/safeBackNavigation";
import CompetitionsPage from "./src/pages/competitions/CompetitionsPage"; import CompetitionDetailPage from "./src/pages/competitions/CompetitionDetailPage";
import CompetitiveProfilePage from "./src/pages/competitions/CompetitiveProfilePage"; import ChallengeCreatePage from "./src/pages/competitions/ChallengeCreatePage"; import RoomsPage from "./src/pages/competitions/RoomsPage";
const Where = () => { const l = useLocation(); (window as any).__path = l.pathname + l.search + (l.state ? "|" + JSON.stringify(l.state) : ""); return null; };
const routes = <>{["driver", "admin"].map(base => <Route key={base} path={"/" + base}>
  <Route path="competicoes" element={<CompetitionsPage />} /><Route path="competicoes/novo" element={<ChallengeCreatePage />} /><Route path="competicoes/salas" element={<RoomsPage />} />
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
const html = '<!doctype html><html class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/s.css"></head><body class="nvu-workspace-theme"><div id="root"></div><script src="/app.js"></script></body></html>';
// as fontes do build (Urbanist, Saira) vêm de dist/assets como no app: as medidas de largura e quebra de linha batem com o aparelho
const fontOf = url => { const name = /^\/assets\/([\w.-]+\.woff2)$/.exec(url || "")?.[1], file = name && path.join(assets, name); return file && fs.existsSync(file) ? file : ""; };
const server = createServer((req, res) => { const font = fontOf(req.url); if (font) { res.writeHead(200, { "Content-Type": "font/woff2" }); res.end(fs.readFileSync(font)); return; } const t = req.url === "/app.js" ? "text/javascript" : req.url === "/s.css" ? "text/css" : "text/html"; res.writeHead(200, { "Content-Type": t }); res.end(req.url === "/app.js" ? bundle.outputFiles[0].text : req.url === "/s.css" ? css : html); });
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
/** Garagem de Ana (perfil competitivo): é daqui que saem os veículos dos desafios, cada um com a sua categoria. */
const garageProfile = () => ({ success: true, kind: "driver", id: "u1", name: "Ana Souza", photoURL: "", description: "", companyId: "A", companyName: "DC Transportes", debut: false, stats: null, recent: [],
  favorites: [{ vehicleId: "vA1", available: true, name: "Volvo FH 540", category: "truck", paintCode: "", status: "available", companyId: "A", companyName: "DC Transportes", simulatorId: "sim1", photoOwnerId: "u1" },
    { vehicleId: "vA2", available: true, name: "Scania R450", category: "truck", paintCode: "", status: "available", companyId: "A", companyName: "DC Transportes", simulatorId: "sim1", photoOwnerId: "u1" },
    { vehicleId: "vA5", available: true, name: "Mercedes Actros", category: "carreta", paintCode: "", status: "available", companyId: "A", companyName: "DC Transportes", simulatorId: "sim1", photoOwnerId: "u1" }] });
const SVG_PHOTO = "data:image/svg+xml;utf8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='120' height='80'><rect width='120' height='80' fill='#153c45'/></svg>");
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
// a captura mostra a tela já montada: as entradas animadas (finitas) vão ao fim; as contínuas (radar, faixas) seguem como estão
const shot = async (p, name) => { if (!shots) return; await p.evaluate(() => document.fonts.ready.then(() => undefined)); await p.evaluate(() => document.getAnimations().forEach(a => { if (Number.isFinite(a.effect?.getComputedTiming?.().endTime)) a.finish(); })); await p.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }); };
const calls = p => p.evaluate(() => window.__calls);
const done = async p => { assert.deepEqual(p.errors.filter(e => !/Failed to load resource|favicon/.test(e)), [], "sem erros no console"); await p.close(); };

let checks = 0; const only = process.env.ONLY ? new RegExp(process.env.ONLY, "i") : null; const test = async (name, run) => { if (only && !only.test(name)) return; await run(); checks++; console.log("PASS", name); };
const inner = async l => (await l.innerText()).replace(/[\u00a0\u202f]/g, " ");
const text = async p => (await p.locator("body").innerText()).replace(/ /g, " ");
const has = (t, parts, what = "") => { for (const part of parts) assert.ok(t.toLowerCase().includes(part.toLowerCase()), `${what} falta: ${part}`); };
/** Convite: o card abre a página dedicada de seleção (voltar + busca); escolher fecha a página. */
// A roda de hora/minuto reage ao teclado (setas): é o caminho determinístico — tocar em um item depende de a roda já ter assentado a rolagem anterior, e isso varia com o minuto atual.
const wheelPick = async (p, sheet, name, value) => { const box = sheet.getByRole("listbox", { name }); await box.focus(); for (let i = 0; i < 70; i++) { const now = await box.locator('[aria-selected="true"]').innerText(); if (now === value) { await p.waitForTimeout(260); if ((await box.locator('[aria-selected="true"]').innerText()) === value) return; continue; } await p.keyboard.press(Number(now) < Number(value) ? "ArrowDown" : "ArrowUp"); await p.waitForTimeout(150); } assert.equal(await box.locator('[aria-selected="true"]').innerText(), value, `roda ${name}`); };
const chooseGarage = async (p, name = "Volvo FH 540") => { const trigger = p.getByTestId("garage-picker"); await trigger.click(); const sheet = p.getByTestId("vehicle-sheet"); await sheet.waitFor(); await p.waitForTimeout(350); await sheet.getByRole("radio", { name }).click(); await sheet.waitFor({ state: "detached" }); };
const pickInvite = async (p, term, name, label = "Buscar motorista") => {
  // a criação abre em "Procurar adversário": para convidar alguém, troca para "Convidar motorista" (só quando ainda está na sala aberta)
  const room = p.getByRole("radio", { name: "Procurar adversário" }); if (await room.count() && await room.getAttribute("aria-checked") === "true") await p.getByRole("radio", { name: "Convidar motorista" }).click();
  await pickInvite0(p, term, name, label); const garage = p.getByTestId("garage-picker"); if (await garage.count() && await garage.getAttribute("data-empty") === "1") await chooseGarage(p);
};
const pickInvite0 = async (p, term, name, label) => { await p.getByTestId("invite-card").click(); await p.getByTestId("invite-page").waitFor(); await p.getByLabel(label).fill(term); await p.getByRole("button", { name: typeof name === "string" ? `Escolher ${name}` : name }).click(); await p.getByTestId("invite-page").waitFor({ state: "detached" }); };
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
    favorites: [{ vehicleId: "vA1", available: true, name: "Volvo FH 540", category: "truck", paintCode: "P-12", status: "available", companyId: "A", companyName: "DC Transportes", simulatorId: "sim1", photoOwnerId: "u1" }, { vehicleId: "vX", available: true, name: "Scania R450", category: "carreta", paintCode: "", status: "available", companyId: "A", companyName: "", simulatorId: "sim1", photoOwnerId: "u1" }, { vehicleId: "vZ", available: false }] } };
  return c;
};

try {
  // ───── Arena: Início, Calendário, Desafios, Perfil ─────
  await test("início: Arena NVU com a próxima largada, as 8 seções, números, convites e passes; as 4 abas; tema escuro padrão da NVU; sem rolagem lateral", async () => {
    const p = await page(hubCtx(), "/driver/competicoes");
    assert.equal(await p.getByRole("heading", { name: "Arena NVU", level: 1 }).count(), 1); assert.equal(await p.getByText("Sua Arena").count(), 0, "o nome antigo some"); assert.equal(await p.locator(".arena-brand").count(), 0, "sem o título pequeno acima"); assert.equal(await p.getByText("Arena NVU", { exact: true }).count(), 1, "o nome aparece uma vez só (o título)");
    const iconBox = await p.locator(".arena-cine-title svg").boundingBox(), titleBox = await p.locator(".arena-cine-title").boundingBox(); assert.ok(iconBox && titleBox && Math.abs(iconBox.x - titleBox.x) < 2 && Math.abs(iconBox.y + iconBox.height / 2 - (titleBox.y + titleBox.height / 2)) < 10, "ícone do botão da Arena à esquerda do título");
    const hero = p.getByTestId("arena-cinematic-hero"); assert.equal(await hero.count(), 1, "área cinematográfica no início"); const heroBox = await hero.boundingBox(); assert.ok(heroBox.x === 0 && heroBox.width === 390, "de ponta a ponta"); assert.equal(await hero.getByRole("heading", { name: "Arena NVU", level: 1 }).count(), 1, "o título fica sobre a foto");
    has(await hero.innerText(), ["Em andamento", "Termina em", "Você × Caio", "Acompanhar"], "dados reais da próxima largada sobre a foto");
    // 1.0.672: só o essencial sobre a foto — UM painel com a situação e o tempo, uma linha (quem · quando · simulador) e o botão
    const next = hero.getByTestId("arena-next"); assert.equal(await next.count(), 1, "um painel só"); assert.equal(await next.locator(".arena-cine-meta").count(), 1, "uma linha de detalhes");
    assert.equal(await next.locator(".arena-cine-pill").innerText().then(v => v.trim().toLowerCase()), "em andamento"); assert.match((await next.locator(".arena-cine-clock").innerText()).replace(/\s+/g, " "), /^termina em \d+ ?d ?\d+ ?h$/i, "o tempo em destaque (dias e horas)");
    // 1.0.673: compacto como na 1.0.672, mas com respiro entre as linhas (antes as margens eram anuladas e o texto ficava colado no botão) e sem traço colorido
    const air = await p.evaluate(() => { const t = document.querySelector(".arena-cine-title").getBoundingClientRect(), n = document.querySelector(".arena-cine-next"), nr = n.getBoundingClientRect(), cs = getComputedStyle(n), m = n.querySelector(".arena-cine-meta"), top = n.querySelector(".arena-cine-top").getBoundingClientRect(), mr = m.getBoundingClientRect(), b = n.querySelector(".arena-btn").getBoundingClientRect();
      return { gap: nr.top - t.bottom, pad: parseFloat(cs.paddingTop), toMeta: mr.top - top.bottom, toBtn: b.top - mr.bottom, h: nr.height, meta: m.textContent.replace(/\s+/g, " ").trim(), image: cs.backgroundImage, rule: getComputedStyle(m).borderTopWidth }; });
    assert.ok(air.gap >= 11 && air.gap <= 14, `título a ${air.gap}px do painel`); assert.equal(air.pad, 12); assert.ok(air.toMeta >= 8 && air.toBtn >= 11, `respiro entre as linhas (${air.toMeta}px e ${air.toBtn}px)`);
    assert.ok(air.h <= 156, `painel compacto (${air.h}px; na 1.0.672 eram ~134px sem respiro)`); assert.equal(air.meta, "Você × Caio · GTO", "uma linha: quem · simulador"); assert.equal(air.image, "none", "sem traço colorido no painel"); assert.equal(air.rule, "0px", "sem fio separando as linhas");
    const heroText = await hero.innerText(); for (const gone of [/motorista\s*×\s*motorista/i, /de Brasília/, /Aguardando os demais aceites/, /Presença confirmada com/]) assert.doesNotMatch(heroText, gone, `sem excesso de texto (${gone})`);
    const panel = await next.boundingBox(), cta = await hero.getByRole("button", { name: "Acompanhar" }).boundingBox(); assert.ok(cta.height >= 44 && cta.height <= 48 && cta.width > panel.width - 40, `botão na largura do painel (${cta.width}×${cta.height})`);
    const tiles = await p.locator(".arena-sectile").evaluateAll(list => list.slice(0, 3).map(el => { const r = el.getBoundingClientRect(); return [Math.round(r.y), Math.round(r.height)]; })); assert.equal(tiles[0][0], tiles[1][0], "duas colunas"); assert.ok(tiles[2][0] > tiles[0][0], "a terceira desce de linha"); assert.ok(tiles[0][1] <= 72, `cartões compactos (${tiles[0][1]}px, antes 106px)`);
    // variação A (1.0.672): o ícone numa caixinha à esquerda e o texto ao lado, alinhados (antes o ícone ficava centralizado e o texto à esquerda)
    const align = await p.locator("[data-section=eventos]").evaluate(el => { const b = el.getBoundingClientRect(), ic = el.querySelector(".arena-sectile-ic").getBoundingClientRect(), t = el.querySelector(".arena-sectile-t").getBoundingClientRect(); return { icLeft: ic.left - b.left, icW: ic.width, textLeft: t.left - ic.right, mid: Math.abs((ic.top + ic.height / 2) - (b.top + b.height / 2)), textMid: Math.abs((t.top + t.height / 2) - (b.top + b.height / 2)) }; });
    assert.ok(align.icLeft <= 14 && align.icW >= 30 && align.icW <= 38, `ícone em caixinha à esquerda (${JSON.stringify(align)})`); assert.ok(align.textLeft >= 6 && align.textLeft <= 14, "texto logo ao lado do ícone"); assert.ok(align.mid <= 2 && align.textMid <= 2, "ícone e texto centralizados na altura do cartão");
    assert.deepEqual(await p.getByRole("navigation", { name: "Arena NVU", exact: true }).getByRole("button").evaluateAll(list => list.map(b => b.getAttribute("aria-label"))), ["Início", "Eventos", "Desafios", "Perfil"], "a dock padrão do NVU (ícones, nome em cada botão) com os quatro destinos da Arena");
    assert.deepEqual(await p.getByRole("navigation", { name: "Seções da Arena NVU" }).getByRole("button").evaluateAll(list => list.map(b => b.querySelector("strong").textContent)), ["Eventos", "Desafios", "Garagem", "Destaques", "Passe", "Pagamento"], "as seis seções (sem Transporte e Veículo), na ordem pedida");
    assert.equal(await p.locator("[data-section=transporte], [data-section=veiculo]").count(), 0, "Transporte e Veículo saíram do início");
    
    assert.match(await p.locator("[data-section=desafios]").innerText(), /1/, "o Desafios avisa o convite pendente");
    const t = await text(p); has(t, ["Você × Caio", "Em andamento", "termina em", "Acompanhar", "Suas competições", "Concluídas", "Aguardando sua resposta", "Sua resposta", "Responder", "2 disponíveis", "Criar desafio"], "início"); assert.equal(await p.locator(".arena-passbar").count(), 0, "o passe tem a própria seção: sem barra repetida no Início");
    assert.match(await p.locator(".arena-tile").first().innerText(), /^1\s+Em andamento/); assert.match(await p.locator(".arena-tile").nth(1).innerText(), /^8\s+Concluídas/, "concluídas vêm do perfil homologado");
    assert.equal(await p.evaluate(() => document.documentElement.style.getPropertyValue("--nvu-page")), "#111213", "no escuro a Arena usa o grafite neutro (tema Rota) também no cabeçalho do app");
    assert.deepEqual(await p.locator(".arena").evaluate(el => { const s = getComputedStyle(el); return [s.backgroundColor, s.color]; }), ["rgb(17, 18, 19)", "rgb(238, 240, 241)"], "fundo grafite #111213 e texto #eef0f1 (sem o tom azulado)");
    await shot(p, "01-arena-inicio"); await noSideScroll(p, "início"); await p.setViewportSize({ width: 360, height: 800 }); await noSideScroll(p, "início 360"); await p.setViewportSize({ width: 390, height: 844 });
    await p.getByRole("button", { name: "Responder" }).click(); await p.waitForTimeout(150); assert.match(await p.evaluate(() => window.__path), /^\/driver\/competicoes\/ch1$/); await done(p);
    const empty = baseCtx(); const q = await page(empty, "/driver/competicoes"); const et = await text(q); has(et, ["Nenhuma saída marcada", "Ver calendário"], "sem largada"); await q.getByRole("button", { name: "Ver calendário" }).click(); await q.waitForTimeout(150); assert.equal(await q.getByRole("heading", { name: "Eventos", level: 1 }).count(), 1); await done(q);
  });
  await test("eventos: filtros, meses, cartaz como capa, patrocínio sem contato inventado e com contato (mailto)", async () => {
    const c = hubCtx(); let p = await page(c, "/driver/competicoes"); await tab(p, "Eventos");
    let t = await text(p); has(t, ["Eventos", "Próximas", "Em andamento", "Concluídas", "Circuito da Serra", "Duelo de Frotas", "3 vagas", "prêmio R$ 1.000,00", "Patrocínio", "O contato oficial de patrocínio ainda não foi configurado"], "calendário");
    assert.equal(await p.getByRole("button", { name: "Quero patrocinar" }).isDisabled(), true, "sem contato configurado o botão não leva a lugar nenhum"); assert.equal(await p.getByText("Sala de comando").count(), 0, "quem não é organização não vê a sala de comando");
    assert.ok((await p.locator(".arena-group").count()) >= 1, "eventos agrupados por mês");
    await p.getByRole("radio", { name: "Concluídas" }).click(); t = await text(p); assert.match(t, /Estrada Noturna/i); assert.doesNotMatch(t, /Duelo de Frotas/);
    await p.getByRole("radio", { name: "Próximas" }).click(); await p.waitForTimeout(300); await shot(p, "02-arena-calendario"); await p.getByRole("button", { name: /Duelo de Frotas/ }).click(); await p.waitForTimeout(150); assert.match(await p.evaluate(() => window.__path), /^\/driver\/competicoes\/ev2$/);
    await noSideScroll(p, "calendário"); await done(p);
    c.settings = { passPriceCents: 1500, sponsorContact: { label: "Contato oficial NVU", kind: "email", value: "patrocinio@exemplo.org" } };
    p = await page(c, "/driver/competicoes"); await tab(p, "Eventos"); assert.match(await p.getByRole("link", { name: /Quero patrocinar/ }).getAttribute("href"), /^mailto:patrocinio@exemplo\.org/); await done(p);
  });
  await test("desafios: Convites, Ativos e Agendados; Criar desafio; radar leva ao desafio com o adversário escolhido", async () => {
    const p = await page(hubCtx(), "/driver/competicoes"); await tab(p, "Desafios");
    assert.equal(await p.getByRole("radio", { name: /Convites/ }).getAttribute("aria-checked"), "true", "com convite pendente a aba abre em Convites");
    let t = await text(p); has(t, ["Convites", "Ativos", "Agendados", "Criar desafio", "Salas abertas", "Convidar um adversário", "Responder", "Sua resposta", "2 passes disponíveis", "1 reservado"], "desafios");
    await p.getByRole("radio", { name: /Ativos/ }).click(); t = await text(p); has(t, ["Ana × Caio", "Acompanhar", "Ana × Davi"], "ativos");
    await p.getByRole("radio", { name: /Agendados/ }).click(); assert.match(await text(p), /Dupla × Dupla/);
    await shot(p, "03-arena-desafios"); await noSideScroll(p, "desafios");
    await p.getByPlaceholder("Procure um motorista ou empresa").fill("bia"); await p.getByRole("button", { name: "Escolher Bia Reis" }).waitFor(); await p.getByRole("button", { name: "Escolher Bia Reis" }).click(); await p.waitForTimeout(150);
    assert.match(await p.evaluate(() => window.__path), /^\/driver\/competicoes\/novo\|\{"opponent":\{"kind":"driver","id":"u2","name":"Bia Reis"/, "Desafiar abre a criação com o adversário selecionado"); await done(p);
    const q = await page(hubCtx(), "/driver/competicoes"); await tab(q, "Desafios"); await q.getByRole("button", { name: "Criar desafio" }).click(); await q.waitForTimeout(150); assert.equal(await q.evaluate(() => window.__path), "/driver/competicoes/novo"); await done(q);
  });
  await test("perfil: números homologados, garagem (galeria, lista e ficha) e histórico com prêmios (ambiente de testes) e filtros", async () => {
    const p = await page(hubCtx(), "/driver/competicoes"); await tab(p, "Perfil"); await p.waitForTimeout(150);
    let t = await text(p); has(t, ["Motorista · DC Transportes", "Ana Souza", "Disputas", "Vitórias", "Derrotas", "Empates", "Abrir minha garagem", "Abrir histórico"], "perfil");
    assert.equal(await p.getByRole("button", { name: /^Desafiar/ }).count(), 0, "não se desafia a si mesmo"); const cover = await p.locator(".arena-pbanner").boundingBox(), coverImg = await p.locator(".arena-pbanner-media > img").evaluate(el => [getComputedStyle(el).objectFit, el.naturalWidth > 0]); assert.equal(cover.x, 0); assert.equal(cover.width, 390, "capa de ponta a ponta"); assert.ok(cover.y <= 1 && cover.height >= 170 && cover.height <= 300, `capa encostada no topo (${cover.y}, ${cover.height}px)`); assert.deepEqual(coverImg, ["cover", true], "imagem cobre sem deformar");
    const idBox = await p.locator(".arena-id h2").boundingBox(), avaBox = await p.locator(".arena-pbanner .arena-ava").boundingBox(); assert.ok(avaBox.y + avaBox.height > cover.y + cover.height - 2 && idBox.y > avaBox.y + avaBox.height - 4, "avatar sobre a base da capa e o nome logo abaixo, sem sobreposição");
    await shot(p, "04-arena-perfil"); await noSideScroll(p, "perfil");
    await p.getByRole("button", { name: "Abrir minha garagem" }).click(); await p.waitForTimeout(250); assert.match(await p.evaluate(() => window.__path), /v=garagem/, "o perfil próprio abre a Garagem (onde a foto é trocada)");
    await p.getByRole("button", { name: "Voltar" }).click(); await p.waitForTimeout(200);
    await p.getByRole("button", { name: "Abrir histórico" }).click(); await p.waitForTimeout(250);
    t = await text(p); has(t, ["Suas competições", "Ambiente de testes", "Pendente (aguarda homologação)", "Disponível", "Em pagamento", "Pago", "Todas", "Eventos", "Desafios", "Ana × Bia", "Vitória", "Mais filtros"], "histórico");
    assert.match(t, /a partir de R\$\s?20,00/); assert.match(t, /segunda a domingo/); assert.equal(await p.getByRole("button", { name: /Solicitar pagamento da semana/ }).isEnabled(), true, "saldo disponível R$ 30,00 ≥ mínimo");
    await p.getByRole("button", { name: "Mais filtros" }).click(); has(await text(p), ["Modalidade", "Simulador", "Período", "Resultado"], "filtros");
    await p.getByRole("button", { name: /Solicitar pagamento/ }).click(); await p.waitForTimeout(150); assert.deepEqual((await calls(p)).map(x => x.name), ["requestPayout"]);
    await p.getByRole("radio", { name: "Eventos" }).click(); assert.doesNotMatch(await text(p), /Ana × Bia/, "filtro Eventos esconde desafios");
    await shot(p, "06-arena-historico"); await noSideScroll(p, "histórico"); await done(p);
  });
  await test("perfil: a capa (a do perfil normal, ou a cena padrão) vai de ponta a ponta POR TRÁS do cabeçalho transparente com ícones brancos; a de outra pessoa vem da cópia pública", async () => {
    const svg = (w, h, c) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${c}"/></svg>`)}`;
    const c = hubCtx(); c.covers = { "driver:u1": svg(800, 300, "#2a9d9f"), "driver:u3": svg(800, 300, "#c0392b") };
    c.profiles["driver:u3"] = { success: true, kind: "driver", id: "u3", name: "Caio Lima", photoURL: "", description: "", companyId: "A", companyName: "DC Transportes", debut: true, stats: null, recent: [], favorites: [] };
    // cabeçalho do app simulado (fixo, 64 px, fundo claro, menu e avisos): a capa precisa ficar atrás dele
    const withHeader = p => p.evaluate(() => { const h = document.createElement("header"); h.className = "nvu-native-header"; h.setAttribute("style", "position:fixed;top:0;left:0;right:0;height:64px;background:rgb(255,255,255);color:rgb(20,20,20);z-index:50;display:flex;gap:8px;align-items:center;padding:0 12px"); h.innerHTML = '<button type="button" aria-label="Menu" style="color:rgb(20,20,20);background:rgb(240,240,240)">≡</button><button type="button" aria-label="Avisos" style="color:rgb(20,20,20)">🔔</button>'; document.body.appendChild(h); window.dispatchEvent(new Event("resize")); });
    let p = await page(c, "/driver/competicoes"); await tab(p, "Perfil"); await p.waitForTimeout(250); await withHeader(p); await p.waitForTimeout(200);
    const cover = await p.locator(".arena-pbanner").boundingBox(), media = await p.locator(".arena-pbanner-media > img").boundingBox(), img = await p.locator(".arena-pbanner-media > img").evaluate(el => [el.getAttribute("src").startsWith("data:image/svg"), el.naturalWidth > 0, getComputedStyle(el).objectFit]);
    assert.equal(await p.getByTestId("arena-profile-cover").getAttribute("data-cover"), "own", "usa a capa do perfil normal");
    assert.deepEqual(img, [true, true, "cover"], "é a imagem do perfil, sem deformar"); assert.equal(cover.x, 0); assert.equal(cover.width, 390, "de ponta a ponta");
    assert.ok(cover.y <= 1, `encostada no topo da tela, atrás do cabeçalho (y=${cover.y})`); assert.ok(Math.abs(media.width - cover.width) < 1 && Math.abs(media.height - cover.height) < 1, "a imagem preenche toda a área da capa");
    assert.equal(await p.evaluate(() => document.documentElement.dataset.nvuArenaHero), "photo", "celular: foto atrás do cabeçalho (marca da Arena)");
    const header = await p.evaluate(() => { const h = document.querySelector(".nvu-native-header"), b = h.querySelector("button"); return { bg: getComputedStyle(h).backgroundColor, ink: getComputedStyle(b).color, top: document.querySelector(".arena-pbanner").style.getPropertyValue("--pb-top") }; });
    assert.equal(header.bg, "rgba(0, 0, 0, 0)", "cabeçalho transparente sobre a capa"); assert.equal(header.ink, "rgb(255, 255, 255)", "ícones do cabeçalho brancos"); assert.equal(header.top, "64px", "a capa conhece a base do cabeçalho");
    const back = await p.locator(".arena-pbanner-back").count(); assert.equal(back, 0, "no hub o perfil é uma aba: sem botão de voltar");
    const avaBox = await p.locator(".arena-pbanner .arena-ava").boundingBox(), idBox = await p.locator(".arena-id h2").boundingBox(); assert.ok(avaBox.y < cover.y + cover.height && avaBox.y + avaBox.height > cover.y + cover.height, "a foto da pessoa sobrepõe a base da capa"); assert.ok(idBox.y > avaBox.y + avaBox.height - 4, "o nome fica abaixo da foto");
    const own = (await p.evaluate(() => window.__coverCalls)).find(x => x.profileId === "u1"); assert.deepEqual(own, { scope: "driver", profileId: "u1", publicSource: false }, "o próprio perfil lê a capa do perfil");
    await shot(p, "04b-arena-perfil-capa"); await noSideScroll(p, "perfil com capa");
    // rolando para baixo da capa, o cabeçalho volta a ser sólido e os ícones à cor de sempre
    await p.evaluate(() => window.scrollTo(0, 900)); await p.waitForTimeout(250);
    const solid = await p.evaluate(() => ({ mark: document.documentElement.dataset.nvuArenaHero, bg: getComputedStyle(document.querySelector(".nvu-native-header")).backgroundColor }));
    if (await p.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 300)) { assert.equal(solid.mark, "solid", "rolou para baixo da capa: cabeçalho sólido"); assert.equal(solid.bg, "rgb(255, 255, 255)"); }
    await p.evaluate(() => window.scrollTo(0, 0)); await tab(p, "Início"); await p.waitForTimeout(200);
    assert.notEqual(await p.evaluate(() => document.documentElement.dataset.nvuArenaHero), undefined, "o início da Arena segue com a sua própria marca"); await done(p);
    // sem capa cadastrada: a cena padrão da Arena, também atrás do cabeçalho
    c.covers = {}; p = await page(c, "/driver/competicoes"); await tab(p, "Perfil"); await p.waitForTimeout(250);
    assert.equal(await p.getByTestId("arena-profile-cover").getAttribute("data-cover"), "scene"); const scene = await p.locator(".arena-pbanner").boundingBox(); assert.equal(scene.width, 390); assert.ok(scene.y <= 1, "sem capa: a cena padrão também vai até o topo"); assert.equal(await p.evaluate(() => document.documentElement.dataset.nvuArenaHero), "photo"); await done(p);
    // perfil de outra pessoa: capa pública (nunca o documento privado), de ponta a ponta, com botão de voltar sobre a imagem logo abaixo do cabeçalho
    c.covers = { "driver:u3": svg(800, 300, "#c0392b") }; p = await page(c, "/driver/competicoes/perfil/driver/u3"); await p.waitForTimeout(250); await withHeader(p); await p.waitForTimeout(200);
    assert.equal(await p.getByTestId("arena-profile-cover").getAttribute("data-cover"), "own"); const other = await p.locator(".arena-pbanner").boundingBox(); assert.equal(other.x, 0); assert.equal(other.width, 390); assert.ok(other.y <= 1);
    const backBox = await p.locator(".arena-pbanner-back").boundingBox(); assert.ok(backBox.y >= 64 && backBox.y < 100 && backBox.width >= 40, `botão voltar sobre a capa, logo abaixo do cabeçalho (y=${backBox.y})`); assert.equal(await p.locator(".arena-top").count(), 0, "sem linha de voltar separada acima da capa");
    assert.ok((await p.evaluate(() => window.__coverCalls)).some(x => x.profileId === "u3" && x.publicSource === true), "o perfil de outra pessoa usa a cópia pública");
    await shot(p, "04c-arena-perfil-outro"); await noSideScroll(p, "perfil de outra pessoa"); await p.getByRole("button", { name: "Voltar" }).click(); await p.waitForTimeout(250); assert.match(await p.evaluate(() => window.__path), /^\/driver\/competicoes/, "Voltar sai do perfil"); await done(p);
    // computador: cabeçalho sólido de sempre, capa de ponta a ponta no conteúdo, sem ficar atrás dele
    p = await page(c, "/driver/competicoes/perfil/driver/u3", { width: 1100, height: 800 }); await p.waitForTimeout(250);
    assert.equal(await p.evaluate(() => document.documentElement.dataset.nvuArenaHero), "inline", "computador: sem cabeçalho transparente"); const wide = await p.locator(".arena-pbanner").boundingBox(); assert.equal(wide.width, 1100); assert.ok(wide.height >= 170 && wide.height <= 280, `altura da capa no computador (${wide.height})`); await done(p);
  });
  await test("perfil de outra pessoa: estreante sem estatística fictícia, Desafiar leva ao novo desafio; perfil do outro mostra números", async () => {
    const c = hubCtx(); c.profiles["driver:u3"] = { success: true, kind: "driver", id: "u3", name: "Caio Lima", photoURL: "", description: "", companyId: "A", companyName: "DC Transportes", debut: true, stats: null, recent: [], favorites: [] };
    c.profiles["driver:u2"] = { ...c.profiles["driver:u1"], id: "u2", name: "Bia Reis", companyName: "Transportes Beta", stats: { completed: 7, wins: 4, losses: 2, draws: 1 }, recent: [{ competitionId: "h1", title: "Bia × Caio", modality: "duel", simulatorId: "sim1", outcome: "win", endedAtMs: NOW - 86_400_000 }] };
    let p = await page(c, "/driver/competicoes/perfil/driver/u3"); let t = await text(p); has(t, ["Perfil estreante", "Caio Lima", "Não informado"], "estreante"); assert.equal(await p.locator(".arena-tile").count(), 0, "sem cartões de estatística para estreante"); await done(p);
    p = await page(c, "/driver/competicoes/perfil/driver/u2"); t = await text(p); has(t, ["Bia Reis", "Transportes Beta", "Disputas", "Últimas disputas", "Bia × Caio", "Vitória", "Desafiar motorista", "Ver garagem"], "perfil do rival");
    await p.getByRole("button", { name: "Ver garagem" }).click(); await p.waitForTimeout(250); t = await text(p); has(t, ["Favoritos", "3 veículos", "Volvo FH 540", "Scania R450", "Veículo indisponível", "Foto não informada"], "garagem do rival");
    assert.doesNotMatch(t, /ABC-1D23|P-12|Placa|Sem placa/i, "garagem do rival: sem placa e pintura abaixo do nome"); assert.equal(await p.getByTestId("vehicle-card").count(), 3, "cartões no formato do trabalho atual"); assert.equal(await p.getByRole("button", { name: /Substituir foto|Adicionar foto/ }).count(), 0, "de outra pessoa não se troca a foto");
    await shot(p, "05-arena-garagem-rival"); await noSideScroll(p, "garagem rival"); await p.getByRole("button", { name: "Lista" }).click(); await p.getByRole("button", { name: /Volvo FH 540/ }).click(); await p.waitForTimeout(250); t = await text(p); has(t, ["Volvo FH 540", "Garagem de Bia", "Truck", "P-12", "GTO"], "ficha"); await noSideScroll(p, "ficha");
    await p.getByRole("button", { name: "Voltar" }).click(); await p.waitForTimeout(200); await p.getByRole("button", { name: "Voltar" }).click(); await p.waitForTimeout(200); assert.ok((await text(p)).toLowerCase().includes("desafiar motorista"), "volta ao perfil");
    await shot(p, "07-arena-perfil-rival"); await noSideScroll(p, "perfil rival"); await p.getByRole("button", { name: "Desafiar motorista" }).click(); await p.waitForTimeout(150); assert.match(await p.evaluate(() => window.__path), /competicoes\/novo\|\{"opponent":\{"kind":"driver","id":"u2"/); await done(p);
  });
  await test("organização: sem o cartão Organização na Arena (Início e Perfil); o contato de patrocínio fica no Painel Sênior; eventos NÃO são criados aqui", async () => {
    const c = baseCtx(); c.user = { id: "org", name: "Organização NVU", role: "senior", roles: ["senior"] }; c.settings = { passPriceCents: null, sponsorContact: null }; c.passes = [];
    c.drafts = [comp("ev5", "draft", { kind: "event", modality: "event", title: "Rascunho do evento", members: {}, participantIds: [], event: { capacity: 10, mode: "fee", title: "x", description: "", feeCents: null, prize: null } })]; c.profiles = { "driver:org": { success: true, kind: "driver", id: "org", name: "Organização NVU", photoURL: "", description: "", companyId: "", companyName: "", debut: true, stats: null, recent: [], favorites: [] } };
    const p = await page(c, "/driver/competicoes"); let t = await text(p);
    assert.doesNotMatch(t, /Defina o contato de patrocínio|Contato de patrocínio\. Eventos/i, "sem o cartão Organização no Início"); assert.equal(await p.getByRole("button", { name: "Configurar", exact: true }).count(), 0, "sem Configurar no Início");
    await tab(p, "Perfil"); await p.waitForTimeout(150); assert.equal(await p.getByRole("button", { name: "Configurar", exact: true }).count(), 0, "sem Configurar no Perfil"); assert.doesNotMatch(await text(p), /Defina o contato de patrocínio/i);
    assert.equal(await p.getByText("Configurações da organização").count(), 0, "a folha antiga de configurações saiu da Arena");
    await tab(p, "Eventos"); t = await text(p); has(t, ["Painel Sênior", "Arena NVU › Eventos"], "org eventos"); assert.equal(await p.getByRole("button", { name: /Novo evento/ }).count(), 0, "a Arena não cria evento");
    assert.doesNotMatch(t, /Sala de comando|Rascunho do evento/, "sem sala de comando nem rascunhos na Arena"); await shot(p, "08-arena-organizacao-eventos"); await done(p);
    const q = await page(hubCtx(), "/driver/competicoes"); await tab(q, "Eventos"); assert.doesNotMatch(await text(q), /Painel Sênior/, "quem não é da organização não vê o aviso do painel"); await done(q);
  });
  await test("passe com o saldo da carteira: com prêmio na carteira, a compra sai do saldo na hora; sem saldo suficiente, só Pix", async () => {
    const c = baseCtx(); c.passes = []; c.money = { success: true, available: false, environment: "test", minAppVersion: 658, walletCents: 2500, dailyRemainingCents: 0, saque: { minCents: 2000 } };
    const p = await page(c, "/driver/competicoes?v=desafios"); await p.getByRole("button", { name: "Obter passe" }).click(); const buy = p.getByTestId("pass-checkout"); await buy.waitFor(); await p.waitForTimeout(700);
    const methods = buy.getByTestId("buy-methods"); await methods.waitFor(); has(await inner(methods), ["Saldo da carteira", "Você tem R$ 25,00", "Pix"], "formas de pagamento");
    assert.equal(await buy.getByTestId("buy-method-wallet").getAttribute("aria-checked"), "true", "com saldo, a carteira vem escolhida"); assert.equal(await buy.getByTestId("buy-wallet").innerText(), "Pagar com saldo");
    await p.getByRole("button", { name: "Mais um passe" }).click(); await p.getByRole("button", { name: "Mais um passe" }).click(); await p.waitForTimeout(100);
    assert.equal(await buy.getByTestId("buy-method-wallet").isDisabled(), true, "3 × R$ 10,00 passa do saldo"); assert.match(await inner(buy.getByTestId("buy-method-wallet")), /insuficiente/); assert.equal(await buy.getByRole("button", { name: "Pagar com Pix" }).count(), 1, "sem saldo, volta para o Pix");
    await p.getByRole("button", { name: "Menos um passe" }).click(); await p.getByRole("button", { name: "Menos um passe" }).click(); await buy.getByRole("radio", { name: /Lucrativo/ }).click(); await p.waitForTimeout(100);
    await noSideScroll(p, "passe com saldo"); await shot(p, "09c-arena-passe-com-saldo"); await buy.getByTestId("buy-wallet").click(); await p.getByTestId("pass-obtained").waitFor();
    assert.deepEqual((await calls(p)).map(x => [x.name, x.args]), [["buyPassesWithWallet", [1, "lucrativo", "req-fixed"]]], "só a compra com saldo (sem Pix)"); await done(p);
    // sem saldo na carteira: a escolha de forma de pagamento nem aparece
    const none = baseCtx(); none.passes = []; const q = await page(none, "/driver/competicoes?v=desafios"); await q.getByRole("button", { name: "Obter passe" }).click(); await q.getByTestId("pass-checkout").waitFor(); await q.waitForTimeout(500);
    assert.equal(await q.getByTestId("buy-methods").count(), 0); assert.equal(await q.getByRole("button", { name: "Pagar com Pix" }).count(), 1); await done(q);
  });
  await test("pagamento: passe em um toque no ambiente de testes (pedido + confirmação simulada), com o preço de teste identificado", async () => {
    const c = baseCtx(); c.passes = []; c.settings = { passPriceCents: null, sponsorContact: null };
    const p = await page(c, "/driver/competicoes?v=desafios"); assert.match(await text(p), /0 passes disponíveis/);
    await p.getByRole("button", { name: "Obter passe" }).click(); const buy = p.getByTestId("pass-checkout"); await buy.waitFor(); await p.waitForTimeout(900);
    has(await inner(buy), ["Obter passe", "Teste", "R$ 10,00", "Passe de organização", "1 passe vale 1 desafio", "Só é usado quando o desafio começa", "Volta para você", "Quantidade", "Você tem 0 passes", "Total", "Pagar com Pix"], "obter passe");
    assert.doesNotMatch(await buy.innerText(), /Passes de organização/, "tela do passe, não de passes");
    await p.getByRole("button", { name: "Mais um passe" }).click(); await p.getByRole("button", { name: "Mais um passe" }).click();
    assert.equal(await p.getByTestId("buy-qty").innerText(), "3"); assert.equal((await p.getByTestId("buy-sum").innerText()).replace(/\s/g, " "), "R$ 30,00", "total acompanha a quantidade");
    assert.match(await buy.locator(".pass-stub").innerText(), /3 passes/, "o bilhete mostra a quantidade");
    await p.getByRole("button", { name: "Menos um passe" }).click(); await p.getByRole("button", { name: "Menos um passe" }).click(); assert.equal(await p.getByRole("button", { name: "Menos um passe" }).isDisabled(), true, "mínimo 1");
    await noSideScroll(p, "obter passe"); await shot(p, "09-arena-obter-passe");
    await p.getByRole("button", { name: "Pagar com Pix" }).click(); await p.getByRole("button", { name: "Simular pagamento" }).waitFor();
    has(await inner(buy), ["Pagar com Pix", "Valor do Pix", "R$ 10,00", "PIX DE TESTE", "Nenhum valor real", "Simular pagamento"], "pix de teste"); assert.equal(await buy.locator(".b2p-qr").count(), 0, "teste não mostra código Pix real");
    await p.waitForTimeout(600); await shot(p, "09a-arena-pix-teste"); await p.getByRole("button", { name: "Simular pagamento" }).click(); await p.waitForTimeout(250);
    assert.deepEqual((await calls(p)).map(x => x.name), ["buyPasses", "confirmSandboxOrder"], "o comprador conclui a compra de teste sem depender da organização"); assert.deepEqual((await calls(p))[0].args, [1, "req-fixed", "economico"]);
    // tela do passe obtido: título, bilhete 3D, texto honesto (ambiente de testes) e botões; fecha com Esc
    const screen = p.getByTestId("pass-obtained"); await screen.waitFor(); await p.waitForTimeout(1600);
    has(await screen.innerText(), ["Você ganhou um novo passe!", "PASSE", "ARENA NVU", "Ambiente de testes", "nenhuma cobrança real", "Criar desafio", "Ver meus passes"], "passe obtido");
    assert.equal(await p.getByTestId("pass-checkout").count(), 0, "a tela de compra fecha");
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "sem rolagem lateral"); const box = await p.getByTestId("pass-ticket").boundingBox(); assert.ok(box.width >= 200 && box.width <= 262 && box.height / box.width > 1.3, `bilhete vertical ${Math.round(box.width)}×${Math.round(box.height)}`);
    const btn = await screen.getByRole("button", { name: "Criar desafio" }).boundingBox(); assert.ok(btn.height >= 40 && btn.height <= 48 && btn.width < 260, `botão discreto (${btn.width}×${btn.height})`);
    await shot(p, "09b-arena-passe-obtido"); await p.keyboard.press("Escape"); await p.waitForTimeout(200); assert.equal(await p.getByTestId("pass-obtained").count(), 0, "Esc fecha");
    await done(p);
    // vários passes + atalhos dos botões
    c.credited = 3; const q = await page(c, "/driver/competicoes?v=desafios"); await q.getByRole("button", { name: "Obter passe" }).click(); await q.getByRole("button", { name: "Pagar com Pix" }).click(); await q.getByRole("button", { name: "Simular pagamento" }).click(); await q.getByTestId("pass-obtained").waitFor();
    has(await q.getByTestId("pass-obtained").innerText(), ["Você ganhou 3 novos passes!", "3 passes"], "plural"); await q.getByTestId("pass-obtained").getByRole("button", { name: "Ver meus passes" }).click(); await q.waitForTimeout(250);
    assert.equal(await q.getByTestId("pass-obtained").count(), 0); assert.match(await q.evaluate(() => window.__path), /v=passe/, "vai para a seção Passe"); await done(q);
    const r = await page(c, "/driver/competicoes?v=desafios"); await r.getByRole("button", { name: "Obter passe" }).click(); await r.getByRole("button", { name: "Pagar com Pix" }).click(); await r.getByRole("button", { name: "Simular pagamento" }).click(); await r.getByTestId("pass-obtained").waitFor();
    await r.getByTestId("pass-obtained").getByRole("button", { name: "Criar desafio" }).click(); await r.waitForTimeout(250); assert.match(await r.evaluate(() => window.__path), /\/driver\/competicoes\/novo/, "Criar desafio abre o novo desafio"); await done(r);
  });

  await test("Pix real para a conta da NVU: QR e copia e cola do servidor, o comprovante só avisa a NVU, o passe chega quando ela confirma", async () => {
    const pixCode = "00020101021126360014br.gov.bcb.pix0114123456780001995204000053039865405" + "30.005802BR5914NVU TECNOLOGIA6009SAO PAULO62150511NVU1A2B3C4D6304ABCD";
    const c = baseCtx(); c.passes = []; c.settings = { passPriceCents: 1500, financeMode: "live", pixReady: true, sponsorContact: null };
    c.orderEnv = "live"; c.orderTotal = 3000; c.orderPix = { code: pixCode, reference: "NVU1A2B3C4D", holder: "NVU Tecnologia", keyMasked: "**.345.678/****-**" };
    for (const theme of ["dark", "light"]) {
      const p = await page(c, "/driver/competicoes?v=passe"); if (theme === "light") await p.evaluate(() => document.documentElement.classList.remove("dark"));
      await p.getByRole("button", { name: "Obter passe" }).click(); const buy = p.getByTestId("pass-checkout"); await buy.waitFor(); await p.waitForTimeout(900);
      const tiers = p.getByTestId("buy-tiers"); assert.deepEqual((await tiers.getByRole("radio").allInnerTexts()).map(x => x.replace(/\s+/g, " ")), ["Econômico R$ 10,00 leva R$ 17,00", "Mediano R$ 15,00 leva R$ 25,50", "Lucrativo R$ 20,00 leva R$ 34,00"], "três faixas fixas, cada uma com o que o vencedor leva (2 × valor − taxa de 15%)"); assert.match((await p.getByTestId("buy-win").innerText()).replace(/\s/g, " "), /Vencendo o desafio, você recebe R\$ 17,00/, "a faixa Econômico mostra o prêmio de quem vence"); assert.equal(await tiers.getByRole("radio", { name: /Econômico/ }).getAttribute("aria-checked"), "true", "começa na primeira faixa");
      await tiers.getByRole("radio", { name: /Mediano/ }).click(); assert.equal((await p.getByTestId("buy-price").innerText()).replace(/\s/g, " "), "R$ 15,00", "o preço acompanha a faixa"); assert.match((await p.getByTestId("buy-win").innerText()).replace(/\s/g, " "), /R\$ 25,50/, "o prêmio acompanha a faixa");
      let t = await inner(buy); has(t, ["Obter passe", "R$ 15,00", "Pagar com Pix", "Mediano"], "pix real"); assert.equal(await buy.locator(".buy-env").count(), 0, "sem selo de teste no pagamento real");
      await p.getByRole("button", { name: "Mais um passe" }).click(); assert.equal((await p.getByTestId("buy-sum").innerText()).replace(/\s/g, " "), "R$ 30,00");
      await shot(p, `09d-arena-obter-passe-real-${theme}`);
      await p.getByRole("button", { name: "Pagar com Pix" }).click(); await p.getByRole("button", { name: "Enviar comprovante" }).waitFor();
      t = await inner(buy); has(t, ["Pagar com Pix", "R$ 30,00", "2 passes", "Copiar código Pix", "Recebedor", "NVU Tecnologia", "Pedido", "NVU1A2B3C4D", "Enviar comprovante", "Cancelar pedido"], "tela do Pix");
      assert.doesNotMatch(t, /TESTE|Simular/, "nada de teste no Pix real");
      assert.equal(await buy.locator(".buy-qr svg").count(), 1, "QR Code do Pix"); const qr = await buy.locator(".buy-qr").boundingBox(); assert.ok(qr.width >= 180 && qr.width <= 240, `QR legível (${qr.width})`);
      assert.deepEqual((await calls(p)).find(x => x.name === "buyPasses").args, [2, "req-fixed", "mediano"], "pede 2 passes na faixa escolhida");
      await noSideScroll(p, "pix"); await p.waitForTimeout(600); await shot(p, `09e-arena-pix-${theme}`);
      if (theme === "light") { await done(p); continue; }
      assert.equal(await p.getByRole("button", { name: "Enviar comprovante" }).isDisabled(), true, "sem arquivo não envia");
      await p.getByTestId("pass-proof-file").setInputFiles({ name: "comprovante.png", mimeType: "image/png", buffer: Buffer.from("x") }); await p.getByText("comprovante.png").waitFor();
      await p.getByRole("button", { name: "Enviar comprovante" }).click(); await p.getByText("Comprovante enviado", { exact: true }).waitFor();
      const declared = (await calls(p)).find(x => x.name === "declareOrderPaid").args; assert.equal(declared[0], "po_1"); assert.match(declared[1].storagePath, /^competition_proofs\/u1\/po_1\./, "comprovante na pasta do comprador"); assert.equal((await calls(p)).some(x => /confirm/i.test(x.name)), false, "o app não confirma pagamento real");
      has(await inner(buy), ["Pagamento enviado", "A NVU confere e libera seu passe", "R$ 30,00", "NVU1A2B3C4D", "Voltar para a Arena"], "conferência"); await p.waitForTimeout(600); await shot(p, "09f-arena-pix-conferencia");
      // a NVU confirma no Painel Sênior: o pedido muda para pago e a tela do passe abre sozinha
      await p.evaluate(() => window.__pushOrder("po_1", { ownerId: "u1", quantity: 2, totalCents: 3000, status: "paid", environment: "live", provider: "pix" })); await p.getByTestId("pass-obtained").waitFor();
      const won = await p.getByTestId("pass-obtained").innerText(); has(won, ["Você ganhou 2 novos passes!"], "chegou"); assert.doesNotMatch(won, /Ambiente de testes|TESTE/, "passe real sem marca de teste");
      assert.equal(await p.getByTestId("pass-checkout").count(), 0); await done(p);
    }
    // Pix recusado pela NVU (não encontrado no extrato): a tela avisa
    const q = await page(c, "/driver/competicoes?v=passe"); await q.getByRole("button", { name: "Obter passe" }).click(); await q.getByRole("button", { name: "Pagar com Pix" }).click(); await q.getByRole("button", { name: "Enviar comprovante" }).waitFor();
    await q.evaluate(() => window.__pushOrder("po_1", { ownerId: "u1", quantity: 1, totalCents: 1500, status: "canceled", environment: "live", provider: "pix" })); await q.getByText("Este pedido foi cancelado").waitFor(); await done(q);
    // cancelar antes de pagar
    const r = await page(c, "/driver/competicoes?v=passe"); await r.getByRole("button", { name: "Obter passe" }).click(); await r.getByRole("button", { name: "Pagar com Pix" }).click(); await r.getByRole("button", { name: "Cancelar pedido" }).click(); await r.waitForTimeout(200);
    assert.deepEqual((await calls(r)).find(x => x.name === "cancelOrder").args, ["po_1"]); assert.equal(await r.getByTestId("pass-checkout").count(), 0); await done(r);
  });
  await test("Pix real: a leitura do comprovante libera o passe na hora; sem confirmação sozinha, o app diz o motivo e envia para a NVU", async () => {
    const pixCode = "00020101021126360014br.gov.bcb.pix0114123456780001995204000053039865405" + "15.005802BR5914NVU TECNOLOGIA6009SAO PAULO62150511NVU1A2B3C4D6304ABCD";
    const base = () => { const c = baseCtx(); c.passes = []; c.settings = { passPriceCents: 1500, financeMode: "live", pixReady: true, sponsorContact: null }; c.orderEnv = "live"; c.orderTotal = 1500; c.orderPix = { code: pixCode, reference: "NVU1A2B3C4D", holder: "NVU Tecnologia", keyMasked: "**.345.678/****-**" }; return c; };
    const open = async c => { const p = await page(c, "/driver/competicoes?v=passe"); await p.getByRole("button", { name: "Obter passe" }).click(); await p.getByRole("button", { name: "Pagar com Pix" }).click(); await p.getByRole("button", { name: "Enviar comprovante" }).waitFor(); return p; };
    const send = async p => { await p.getByTestId("pass-proof-file").setInputFiles({ name: "lido.png", mimeType: "image/png", buffer: Buffer.from("x") }); await p.getByRole("button", { name: "Enviar comprovante" }).click(); };
    const ok = base(); ok.autoApproved = true; const a = await open(ok); await send(a); await a.getByTestId("pass-obtained").waitFor(); has(await a.getByTestId("pass-obtained").innerText(), ["Você ganhou um novo passe!"], "passe liberado pela leitura"); assert.equal(await a.getByTestId("pass-checkout").count(), 0); await done(a);
    const no = base(); no.reasons = ["Valor do comprovante não confere"]; const b = await open(no); await send(b); await b.getByTestId("buy-reasons").waitFor();
    has(await inner(b.getByTestId("pass-checkout")), ["Comprovante enviado", "Não deu para conferir sozinho", "Valor do comprovante não confere"], "motivo da conferência manual"); assert.equal(await b.getByTestId("pass-obtained").count(), 0); await done(b);
  });
  await test("Pix em aberto aparece na seção Passe e reabre a tela do Pix; tela baixa (360×640) mostra o botão principal", async () => {
    const pixCode = "00020101021126360014br.gov.bcb.pix0114123456780001995204000053039865405" + "15.005802BR5914NVU TECNOLOGIA6009SAO PAULO62150511NVU9F8E7D6C6304ABCD";
    const c = baseCtx(); c.settings = { passPriceCents: 1500, financeMode: "live", pixReady: true, sponsorContact: null };
    c.openOrders = [{ id: "po_9", ownerId: "u1", quantity: 1, totalCents: 1500, unitCents: 1500, status: "pending", environment: "live", provider: "pix", buyerDeclaredAtMs: 0, createdAtMs: NOW, pix: { code: pixCode, reference: "NVU9F8E7D6C", holder: "NVU Tecnologia", keyMasked: "x" } },
      { id: "po_8", ownerId: "u1", quantity: 2, totalCents: 3000, unitCents: 1500, status: "pending", environment: "live", provider: "pix", buyerDeclaredAtMs: NOW, createdAtMs: NOW - 1, pix: { code: pixCode, reference: "NVU11112222", holder: "NVU Tecnologia", keyMasked: "x" } },
      // Pix gerado há mais de 5 min e sem comprovante: já não é o que a pessoa está fazendo, então some da lista
      { id: "po_7", ownerId: "u1", quantity: 1, totalCents: 1500, unitCents: 1500, status: "pending", environment: "live", provider: "pix", buyerDeclaredAtMs: 0, createdAtMs: NOW - 10 * 60_000, pix: { code: pixCode, reference: "NVUVELHO000", holder: "NVU Tecnologia", keyMasked: "x" } }];
    c.mine = [comp("ch1", "confirmed", { passes: { u1: "p3" }, members: both({ u1: { response: "accepted", acceptedVersion: 1 } }) })];
    const p = await page(c, "/driver/competicoes?v=passe"); await p.getByTestId("open-order").first().waitFor();
    has(await text(p), ["Pix aguardando pagamento", "1 passe · NVU9F8E7D6C", "Pix em conferência", "2 passes · NVU11112222", "Passes em desafios", "Ana × Bia", "Reservado · começa"], "pedidos em aberto e passes em uso"); assert.equal(await p.getByTestId("open-order").count(), 2, "o Pix sem comprovante com mais de 5 min não aparece"); assert.doesNotMatch(await text(p), /NVUVELHO000/); assert.equal(await p.getByTestId("pass-in-use").count(), 1); await shot(p, "09g-arena-passe-pix-em-aberto");
    await p.getByTestId("open-order").first().getByRole("button", { name: "Pagar" }).click(); await p.getByRole("button", { name: "Enviar comprovante" }).waitFor(); assert.equal(await p.locator(".buy-qr svg").count(), 1, "reabre o Pix com o QR"); await p.keyboard.press("Escape"); await p.waitForTimeout(150);
    await p.getByTestId("open-order").nth(1).getByRole("button", { name: "Ver" }).click(); await p.getByText("Comprovante enviado", { exact: true }).waitFor(); await done(p);
    c.orderEnv = "live"; c.orderTotal = 1500; c.orderPix = { code: pixCode, reference: "NVU9F8E7D6C", holder: "NVU Tecnologia", keyMasked: "x" };
    const small = await page(c, "/driver/competicoes?v=passe", { width: 360, height: 640 }); await small.getByRole("button", { name: "Obter passe" }).click(); await small.getByTestId("pass-checkout").waitFor(); await small.waitForTimeout(900);
    const cta = await small.getByRole("button", { name: "Pagar com Pix" }).boundingBox(); assert.ok(cta.y + cta.height <= 640 && cta.height >= 48, `botão visível em 360×640 (${Math.round(cta.y + cta.height)})`); await noSideScroll(small, "360×640");
    await small.getByRole("button", { name: "Pagar com Pix" }).click(); await small.getByRole("button", { name: "Enviar comprovante" }).waitFor(); const paid = await small.getByRole("button", { name: "Enviar comprovante" }).boundingBox(); assert.ok(paid.y + paid.height <= 640, "Enviar comprovante visível em tela baixa");
    await small.waitForTimeout(600); await shot(small, "09h-arena-pix-360"); await done(small);
  });
  await test("passe obtido: bilhete 3D de verdade (perspectiva, camadas em profundidade, inclinação ao toque), só transform/opacity animados, tema claro e movimento reduzido", async () => {
    const c = baseCtx(); c.passes = []; c.settings = { passPriceCents: null, sponsorContact: null };
    const obtain = async p => { await p.getByRole("button", { name: "Obter passe" }).click(); await p.getByRole("button", { name: "Pagar com Pix" }).click(); await p.getByRole("button", { name: "Simular pagamento" }).click(); await p.getByTestId("pass-obtained").waitFor(); };
    let p = await page(c, "/driver/competicoes?v=desafios");
    // desempenho: quadros durante a apresentação com CPU 4× mais lenta (entrada + brilho + flutuação) e sem filtros caros no bilhete
    const cdp = await p.context().newCDPSession(p); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await p.evaluate(() => { window.__fr = []; let last = 0; const loop = t => { if (last) window.__fr.push(t - last); last = t; requestAnimationFrame(loop); }; requestAnimationFrame(loop); });
    await obtain(p); await p.waitForTimeout(3200);
    const perf = await p.evaluate(() => { const f = window.__fr.slice(5).sort((a, b) => a - b); const filters = [...document.querySelectorAll(".arena-pass *")].filter(el => { const cs = getComputedStyle(el); return (cs.filter && cs.filter !== "none") || (cs.backdropFilter && cs.backdropFilter !== "none"); }).length; return { n: f.length, p95: f[Math.floor(f.length * .95)], long: f.filter(x => x > 50).length, filters }; });
    console.log(`   quadros do bilhete (CPU 4×): p95 ${perf.p95.toFixed(1)} ms · acima de 50 ms: ${perf.long}/${perf.n} · elementos com filter/backdrop-filter: ${perf.filters}`);
    assert.equal(perf.filters, 0, "sem filter/backdrop-filter na tela do passe"); assert.ok(perf.p95 < 34, `fluidez (p95 ${perf.p95.toFixed(1)} ms)`); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    const anims = await p.evaluate(() => document.getAnimations().filter(a => a.effect?.target?.closest?.(".arena-pass")).map(a => ({ name: a.animationName, props: [...new Set(a.effect.getKeyframes().flatMap(k => Object.keys(k)).filter(k => !["offset", "easing", "composite", "computedOffset"].includes(k)))] })));
    assert.ok(anims.length >= 5, `animações de apresentação (${anims.map(a => a.name).join(", ")})`); for (const a of anims) assert.ok(a.props.every(k => ["opacity", "transform"].includes(k)), `${a.name}: só transform/opacity (${a.props})`);
    const geo = await p.evaluate(() => { const q = sel => getComputedStyle(document.querySelector(sel)); const z = [...document.querySelectorAll(".pass-slab")].map(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m43); return { persp: q(".pass-stage").perspective, flyStyle: q(".pass-fly").transformStyle, tiltStyle: q(".pass-tilt").transformStyle, ticketStyle: q(".pass-ticket").transformStyle, z }; });
    assert.notEqual(geo.persp, "none", "perspectiva no palco"); assert.deepEqual([geo.flyStyle, geo.tiltStyle, geo.ticketStyle], ["preserve-3d", "preserve-3d", "preserve-3d"]); assert.deepEqual(geo.z.sort((x, y) => x - y), [-6, -4, -2], "três lajes de espessura em profundidade");
    await p.waitForTimeout(1500); const stage = await p.locator(".pass-stage").boundingBox();
    await p.mouse.move(stage.x + stage.width * .92, stage.y + stage.height * .2); await p.waitForTimeout(260);
    const tilt = await p.evaluate(() => ({ ry: parseFloat(document.querySelector(".pass-stage").style.getPropertyValue("--pass-ry")), rx: parseFloat(document.querySelector(".pass-stage").style.getPropertyValue("--pass-rx")) })); assert.ok(tilt.ry > 5 && tilt.rx > 3, `inclina na direção do toque (${tilt.ry}°, ${tilt.rx}°)`);
    await p.mouse.move(2, 2); await p.waitForTimeout(260); assert.equal(await p.evaluate(() => document.querySelector(".pass-stage").style.getPropertyValue("--pass-ry")), "0deg", "volta ao centro");
    await done(p);
    // tema claro: fundo claro, texto escuro; o bilhete continua grafite
    p = await page(c, "/driver/competicoes?v=desafios"); await p.evaluate(() => document.documentElement.classList.remove("dark")); await p.waitForTimeout(150); await obtain(p); await p.waitForTimeout(1700);
    const light = await p.evaluate(() => { const o = document.querySelector(".arena-pass"); return { bg: getComputedStyle(o).backgroundImage, title: getComputedStyle(o.querySelector("h1")).color, face: getComputedStyle(o.querySelector(".pass-face")).backgroundImage.slice(0, 60), btn: getComputedStyle(o.querySelector(".pass-btn[data-v=primary]")).backgroundColor }; });
    assert.match(light.bg, /255, 255, 255/, "fundo claro (neutro)"); assert.equal(light.title, "rgb(23, 23, 23)"); assert.match(light.face, /repeating-linear-gradient|linear-gradient/, "bilhete grafite nos dois temas"); assert.equal(light.btn, "rgb(23, 23, 23)", "botão preto no claro");
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); await shot(p, "09c-arena-passe-obtido-claro");
    await p.setViewportSize({ width: 360, height: 640 }); await p.waitForTimeout(200); const small = await p.getByRole("button", { name: "Ver meus passes" }).boundingBox(); assert.ok(small.y + small.height <= 640, "em tela baixa (360×640) os botões continuam visíveis sem rolar"); await done(p);
    // movimento reduzido: sem animações, tudo já visível
    p = await page(c, "/driver/competicoes?v=desafios"); await p.emulateMedia({ reducedMotion: "reduce" }); await obtain(p); await p.waitForTimeout(150);
    const still = await p.evaluate(() => ({ running: document.getAnimations().filter(a => a.effect?.target?.closest?.(".arena-pass") && a.playState === "running").length, copy: getComputedStyle(document.querySelector(".pass-copy")).opacity, fly: getComputedStyle(document.querySelector(".pass-fly")).opacity }));
    assert.deepEqual([still.running, still.copy, still.fly], [0, "1", "1"], "reduzir movimento: nada animado e tudo visível"); await done(p);
  });

  // ───── Criação do desafio ─────
  await test("novo desafio: abre como sala que procura adversário; veículo da Garagem (sem placa); proposta enxuta; revisão e envio como sala aberta", async () => {
    const c = baseCtx(); let p = await page(c, "/driver/competicoes/novo"); await p.waitForTimeout(50);
    has(await text(p), ["Novo desafio", "Procurar adversário", "Convidar motorista", "Dupla", "Sua proposta", "Seu veículo (da Garagem)", "Como vence", "Mais opções"], "novo");
    assert.doesNotMatch(await text(p), /Regulamento|Reboque|Veículos do desafio|Qualquer da frota|ABC-1D23|Placa|Meta de viagens|Observações/, "sem regulamento, reboque, placas nem campos de sobra");
    assert.equal(await p.getByRole("radio", { name: "Procurar adversário" }).getAttribute("aria-checked"), "true", "abre como sala que procura adversário");
    assert.equal(await p.getByTestId("invite-card").count(), 0, "na sala aberta não se escolhe adversário"); assert.equal(await p.getByRole("radio", { name: "Empresa" }).count(), 0, "empresa só para o gestor");
    assert.equal(await p.getByTestId("pro-mode-rule").count(), 0, "sem o aviso do Modo PRO nesta página"); assert.ok((await p.getByTestId("simulator-pill").innerText()).trim().length > 0, "simulador em botão à direita");
    assert.deepEqual(await p.getByRole("radiogroup", { name: "Duração" }).getByRole("radio").allInnerTexts(), ["40 min", "1 h", "1 h 30", "Escolher"], "duração sugerida: 40 min, 1 h, 1 h 30 ou escolher");
    assert.equal(await p.getByRole("radio", { name: "1 h", exact: true }).first().getAttribute("aria-checked") !== null, true); assert.deepEqual(await p.getByRole("radiogroup", { name: "Início" }).getByRole("radio").allInnerTexts(), ["Em 30 min", "Em 1 h", "Em 3 h", "Escolher"]);
    assert.doesNotMatch(await text(p), /24 h|3 dias|7 dias|Amanhã/, "sem as durações antigas");
    assert.equal(await p.getByRole("button", { name: "Revisar sala" }).isDisabled(), true, "sem veículo da Garagem não revisa"); has(await text(p), ["Escolha o veículo da sua Garagem"], "aviso do veículo");
    await p.getByTestId("garage-picker").click(); const sheet = p.getByTestId("vehicle-sheet"); await sheet.waitFor(); await p.waitForTimeout(350);
    const rows = await sheet.getByTestId("vehicle-row").allInnerTexts(); assert.equal(rows.length, 3, "só os 3 veículos da Garagem"); assert.ok(rows.some(r => /Volvo FH 540[\s\S]*Truck/.test(r)) && rows.some(r => /Mercedes Actros[\s\S]*Carreta/.test(r)), "cada veículo mostra a categoria"); assert.ok(!rows.some(r => /ABC-1D23|Sem placa|DAF/.test(r)), "sem placa e sem veículo fora da Garagem");
    await sheet.getByRole("radio", { name: "Volvo FH 540" }).click(); await sheet.waitFor({ state: "detached" }); has(await text(p), ["Categoria do desafio: Truck"], "categoria vem do veículo");
    await p.getByRole("button", { name: /Mais opções/ }).click(); await p.getByTestId("transport-input").fill("Contêineres"); has(await text(p), ["Transporte (opcional)", "Valor mínimo por viagem"], "mais opções");
    await shot(p, "10-arena-novo-desafio"); await noSideScroll(p, "novo"); await p.setViewportSize({ width: 360, height: 800 }); await noSideScroll(p, "novo 360"); await p.setViewportSize({ width: 390, height: 844 });
    await p.getByRole("button", { name: "Revisar sala" }).click(); has(await text(p), ["Abrir sala", "Sala aberta", "Procurando…", "Mais viagens no período", "Seu veículo", "Volvo FH 540 · Truck", "Transporte", "Contêineres", "Início", "Fim", "Li as condições", "Só contam viagens do Modo PRO"], "revisão");
    assert.doesNotMatch(await text(p), /Reboque|Placa/, "revisão sem reboque nem placa");
    assert.doesNotMatch(await text(p), /Registro das viagens|Somente Modo PRO|Passe de organização|reservado ao enviar|O primeiro motorista que entrar|Duelo · procura adversário|Modalidade/, "revisão enxuta: sem Registro das viagens, Adversário, Passe de organização e Modalidade repetida");
    assert.equal(await p.getByText("Adversário", { exact: true }).count(), 0, "sem a linha Adversário"); assert.equal(await p.locator(".arena-row-pair").count(), 1, "Início e Fim em uma linha só");
    const pair = await p.locator(".arena-row-pair > div").evaluateAll(list => list.map(el => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), text: el.innerText.replace(/\s+/g, " ") }; }));
    assert.equal(pair.length, 2); assert.ok(Math.abs(pair[0].top - pair[1].top) <= 1 && pair[1].left > pair[0].left, `Início e Fim lado a lado (${JSON.stringify(pair)})`); assert.match(pair[0].text, /^Início/); assert.match(pair[1].text, /^Fim/);
    assert.equal(await p.getByRole("button", { name: "Abrir sala" }).isDisabled(), true, "sem confirmar a leitura não envia"); await p.getByRole("checkbox").check(); await shot(p, "11-arena-revisao"); await noSideScroll(p, "revisão");
    await p.getByRole("button", { name: "Abrir sala" }).click(); await p.waitForTimeout(150);
    const call = (await calls(p))[0]; assert.equal(call.name, "create"); assert.equal(call.args[0].modality, "duel"); assert.equal(call.args[0].open, true, "vai como sala aberta"); assert.equal(call.args[0].opponentIds, undefined, "sala aberta não leva adversário"); assert.equal(call.args[0].vehicleId, "vA1", "veículo da Garagem"); assert.equal(call.args[0].passId, "p1", "o passe da faixa escolhida (Econômico) vai junto");
    assert.equal(call.args[0].terms.tripGoal, 0); assert.equal(call.args[0].terms.mode, "trips"); assert.equal(call.args[0].requestId, "req-fixed"); assert.equal(call.args[0].terms.transport.cargoType, "Contêineres", "transporte digitado"); assert.equal(call.args[0].terms.vehicles, undefined); assert.equal(call.args[0].terms.transport.trailerRule, undefined, "sem regra de reboque");
    assert.ok(call.args[0].terms.startsAtMs - Date.now() > 3_000_000 && call.args[0].terms.startsAtMs - Date.now() < 4_000_000, "Em 1 h vira o horário no momento do envio"); assert.equal(call.args[0].terms.endsAtMs - call.args[0].terms.startsAtMs, 3_600_000, "1 h de duração");
    assert.match(await p.evaluate(() => window.__path), /^\/driver\/competicoes\/ch_new/); await done(p);
    // 40 min é aceito e vai como 40 minutos
    p = await page(baseCtx(), "/driver/competicoes/novo"); await chooseGarage(p); await p.getByRole("radio", { name: "40 min" }).click(); await p.getByRole("button", { name: "Revisar sala" }).click(); await p.getByRole("checkbox").check(); await p.getByRole("button", { name: "Abrir sala" }).click(); await p.waitForTimeout(150);
    assert.equal((await calls(p))[0].args[0].terms.endsAtMs - (await calls(p))[0].args[0].terms.startsAtMs, 2_400_000, "40 minutos"); await done(p);
    // convite: escolher o adversário + veículo da Garagem; vai sem "open"
    p = await page(baseCtx(), "/driver/competicoes/novo"); await p.getByRole("radio", { name: "Convidar motorista" }).click();
    assert.equal(await p.getByTestId("invite-row").count(), 0, "a tela mostra só o card, sem a lista"); has(await p.getByTestId("invite-card").innerText(), ["Escolher adversário", "3 motoristas do seu simulador"], "card do adversário"); await p.getByTestId("invite-card").click(); await p.getByTestId("invite-page").waitFor(); assert.equal(await p.getByTestId("invite-row").count(), 3, "página dedicada com a lista sem precisar digitar"); has(await p.getByRole("list", { name: "Lista de motoristas" }).innerText(), ["Bia Reis", "Caio Lima", "Transportes Beta"], "lista: nome e empresa abaixo"); await p.getByTestId("invite-page").getByRole("button", { name: "Voltar" }).click();
    assert.equal(await p.getByRole("button", { name: "Revisar convite" }).isDisabled(), true); await pickInvite(p, "bia", "Bia Reis");
    has(await text(p), ["Bia Reis", "Ver perfil competitivo", "Trocar"], "rival escolhido"); await p.getByRole("button", { name: "Revisar convite" }).click(); has(await text(p), ["Confirme o convite", "Motorista × motorista", "Seu veículo", "Convites", "limite de 5 a cada 30 min"], "revisão do convite");
    await p.getByRole("checkbox").check(); await p.getByRole("button", { name: "Enviar convite" }).click(); await p.waitForTimeout(150);
    const inv = (await calls(p))[0].args[0]; assert.deepEqual(inv.opponentIds, ["u2"]); assert.equal(inv.open, undefined, "convite não é sala aberta"); assert.equal(inv.vehicleId, "vA1"); await done(p);
    const c2 = baseCtx(); c2.passes = [{ id: "p3", state: "reserved", competitionId: "ch1" }, { id: "p4", state: "used", competitionId: "ch2" }];
    p = await page(c2, "/driver/competicoes/novo"); await chooseGarage(p); await p.getByRole("button", { name: "Revisar sala" }).click();
    has(await text(p), ["Você precisa de um passe", "Obter passe"], "sem passe"); assert.equal(await p.getByRole("button", { name: "Abrir sala" }).isDisabled(), true); await p.getByRole("button", { name: "Obter passe" }).click(); await p.getByTestId("pass-checkout").waitFor(); await shot(p, "12-arena-novo-sem-passe"); await done(p);
  });
  await test("seletor de veículos: TODOS os veículos da lista mostram a foto (a mesma leitura da tela Garagem), também com o simulador do servidor diferente", async () => {
    const c = baseCtx(); c.garagePhotos = { vA1: SVG_PHOTO, vA2: SVG_PHOTO, vA5: SVG_PHOTO };
    for (const fav of c.profiles["driver:u1"].favorites) fav.simulatorId = "codigo-opaco-do-servidor";
    const p = await page(c, "/driver/competicoes/novo"); await p.getByTestId("garage-picker").click(); const sheet = p.getByTestId("vehicle-sheet"); await sheet.waitFor(); await p.waitForTimeout(350);
    assert.equal(await sheet.getByTestId("vehicle-row").count(), 3); assert.equal(await sheet.locator('.arena-vp-thumb[data-photo="1"] img').count(), 3, "as três fotos aparecem na lista");
    assert.equal(await sheet.locator('.arena-vp-thumb[data-photo="0"]').count(), 0, "nenhum veículo fica só com o ícone");
    // 1.0.666: a foto na lista tem o tamanho da foto da Garagem (largura toda do cartão, proporção 2,3, cantos de 12 px), não a miniatura de antes
    const measure = loc => loc.evaluate(el => { const th = el.querySelector(".arena-vp-thumb"), a = th.getBoundingClientRect(), r = el.getBoundingClientRect(); return { ratio: Math.round(a.width / a.height * 10) / 10, radius: getComputedStyle(th).borderRadius, share: a.width / r.width, size: th.getAttribute("data-size") }; });
    const sizes = []; for (let i = 0; i < 3; i++) sizes.push(await measure(sheet.locator(".arena-vp-row").nth(i)));
    assert.equal(sizes.length, 3); for (const s of sizes) { assert.equal(s.size, "large"); assert.equal(s.ratio, 2.3, "mesma proporção da foto da Garagem"); assert.equal(s.radius, "12px"); assert.ok(s.share >= 0.88, `a foto ocupa a largura do cartão (${s.share.toFixed(2)})`); }
    await shot(p, "36-arena-seletor-veiculo-foto"); await noSideScroll(p, "seletor com fotos grandes");
    await sheet.getByRole("radio", { name: "Scania R450" }).click(); await sheet.waitFor({ state: "detached" });
    assert.equal(await p.getByTestId("garage-picker").locator('.arena-vp-thumb[data-photo="1"] img').count(), 1, "o veículo escolhido mantém a foto no cartão");
    const chosen = await measure(p.getByTestId("garage-picker"));
    assert.equal(chosen.ratio, 2.3, "o veículo escolhido também aparece com a foto grande"); assert.ok(chosen.share >= 0.85, `foto do cartão escolhido (${chosen.share.toFixed(2)})`); await shot(p, "37-arena-seletor-escolhido"); await noSideScroll(p, "veículo escolhido"); await done(p);
    const narrow = await page(c, "/driver/competicoes/novo", { width: 320 }); await narrow.getByTestId("garage-picker").click(); const small = narrow.getByTestId("vehicle-sheet"); await small.waitFor(); await narrow.waitForTimeout(350);
    await noSideScroll(narrow, "seletor 320"); assert.equal(await small.locator('.arena-vp-thumb[data-size="large"]').count(), 3); await done(narrow);
  });
  await test("novo desafio: Usar passes — três faixas no visual dos níveis com valor, bilhete e contador por faixa; a faixa escolhida define o passe reservado", async () => {
    const c = baseCtx(); c.passes = [{ id: "pe1", state: "available", tierId: "economico", createdAtMs: 2 }, { id: "pl1", state: "available", tierId: "lucrativo", createdAtMs: 5 }, { id: "pl2", state: "available", tierId: "lucrativo", createdAtMs: 3 }, { id: "pold", state: "available", createdAtMs: 1 }, { id: "pu", state: "used", tierId: "mediano" }];
    const p = await page(c, "/driver/competicoes/novo"); await chooseGarage(p);
    const block = p.getByTestId("pass-block"); await block.waitFor(); has((await block.innerText()).replace(/\s+/g, " "), ["Valor do desafio", "Econômico", "R$ 10,00", "Mediano", "R$ 15,00", "Lucrativo", "R$ 20,00"], "faixas do passe"); assert.doesNotMatch(await text(p), /Sem valor|usa 1 passe/, "o texto antigo saiu");
    const group = p.getByRole("radiogroup", { name: "Passe do desafio" }); assert.equal(await group.getByRole("radio").count(), 3); assert.equal(await group.getByTestId("pass-count").count(), 3, "cada faixa mostra o contador com o bilhete");
    assert.equal(await group.locator(".arena-tier-pass svg").count(), 3, "ícone de bilhete nas três faixas");
    const counts = await group.getByRole("radio").evaluateAll(list => list.map(el => [el.dataset.tier, el.querySelector(".arena-tier-pass b").textContent, el.dataset.have]));
    assert.deepEqual(counts, [["economico", "2", "1"], ["mediano", "0", "0"], ["lucrativo", "2", "1"]], "Econômico 2 (inclui o passe antigo, sem faixa), Mediano 0, Lucrativo 2");
    assert.equal(await group.getByRole("radio", { name: /Econômico/ }).getAttribute("aria-checked"), "true", "começa na primeira faixa em que há passe");
    const tierBox = await group.getByRole("radio").first().evaluate(el => { const cs = getComputedStyle(el); return { cls: el.className, radius: cs.borderRadius }; }); assert.equal(tierBox.cls.includes("arena-tier"), true, "mesmo cartão das faixas com valor");
    await group.getByRole("radio", { name: /Mediano/ }).click(); has(await text(p), ["Você não tem passe Mediano", "Obter passe"], "faixa sem passe avisa"); assert.equal(await p.getByRole("button", { name: "Revisar sala" }).isEnabled(), true);
    await p.getByRole("button", { name: "Revisar sala" }).click(); assert.equal(await p.getByRole("button", { name: "Abrir sala" }).isDisabled(), true, "sem passe da faixa não abre"); has(await text(p), ["Você não tem passe Mediano"], "revisão sem passe da faixa");
    await done(p);
    const q = await page(c, "/driver/competicoes/novo"); await chooseGarage(q); await shot(q, "10b-arena-passe-faixas");
    await q.getByRole("radiogroup", { name: "Passe do desafio" }).getByRole("radio", { name: /Lucrativo/ }).click(); await q.getByRole("button", { name: "Revisar sala" }).click(); has(await text(q), ["Abrir sala"], "revisão"); assert.doesNotMatch(await text(q), /Passe de organização|reservado ao enviar/, "a revisão não repete o passe (a faixa já foi escolhida na proposta)");
    await q.getByRole("checkbox").check(); await q.getByRole("button", { name: "Abrir sala" }).click(); await q.waitForTimeout(150); assert.equal((await calls(q))[0].args[0].passId, "pl2", "reserva o passe mais antigo da faixa escolhida"); await done(q);
  });
  await test("procurar adversário em dupla: escolhe o parceiro, a dupla adversária é procurada sozinha (sala em dupla), revisão e envio", async () => {
    const c = baseCtx(); const p = await page(c, "/driver/competicoes/novo"); await chooseGarage(p);
    has(await text(p), ["Sozinho · 1 × 1", "Em dupla · 2 × 2"], "opções da sala"); assert.equal(await p.getByRole("radiogroup", { name: "Como você vai" }).getByRole("radio").count(), 2); assert.equal(await p.getByRole("radio", { name: "Sozinho · 1 × 1" }).getAttribute("aria-checked"), "true");
    await p.getByRole("radio", { name: "Em dupla · 2 × 2" }).click(); has(await text(p), ["Seu parceiro", "A dupla adversária é procurada automaticamente"], "dupla"); assert.equal(await p.getByRole("button", { name: "Revisar sala" }).isDisabled(), true, "sem parceiro não revisa"); has(await text(p), ["Escolha seu parceiro de dupla."], "aviso do parceiro");
    await pickInvite0(p, "caio", "Caio Lima", "Buscar motorista"); has(await text(p), ["Caio Lima", "Ver perfil competitivo", "Trocar"], "parceiro escolhido"); await shot(p, "10c-arena-sala-dupla");
    await p.getByRole("button", { name: "Revisar sala" }).click(); has(await text(p), ["Abrir sala", "Sala em dupla", "Adversário real", "Procurando…", "Convites", "1 motorista"], "revisão da sala em dupla"); assert.doesNotMatch(await text(p), /Os dois primeiros motoristas que entrarem|Dupla × dupla · procura|Passe de organização|Registro das viagens/, "revisão da dupla também enxuta");
    assert.equal((await p.getByText("Procurando…").count()), 2, "duas vagas de adversário"); await p.getByRole("checkbox").check(); await p.getByRole("button", { name: "Abrir sala" }).click(); await p.waitForTimeout(150);
    const call = (await calls(p))[0].args[0]; assert.equal(call.modality, "pairs"); assert.equal(call.open, true, "sala aberta"); assert.equal(call.partnerId, "u3"); assert.equal(call.opponentIds, undefined, "a dupla adversária não é escolhida"); assert.equal(call.vehicleId, "vA1"); assert.equal(call.passId, "p1"); await done(p);
    // voltar para "Sozinho" limpa o parceiro e vai como duelo aberto
    const q = await page(baseCtx(), "/driver/competicoes/novo"); await chooseGarage(q); await q.getByRole("radio", { name: "Em dupla · 2 × 2" }).click(); await pickInvite0(q, "caio", "Caio Lima", "Buscar motorista"); await q.getByRole("radio", { name: "Sozinho · 1 × 1" }).click();
    assert.equal(await q.getByRole("button", { name: "Revisar sala" }).isEnabled(), true); await q.getByRole("button", { name: "Revisar sala" }).click(); await q.getByRole("checkbox").check(); await q.getByRole("button", { name: "Abrir sala" }).click(); await q.waitForTimeout(150);
    const solo = (await calls(q))[0].args[0]; assert.equal(solo.modality, "duel"); assert.equal(solo.partnerId, undefined); await done(q);
  });
  await test("folha Seu veículo sobe da parte de baixo da tela; Garagem aparece na hora (guardada no aparelho) e, na primeira leitura, mostra Carregando — nunca 'Nenhum veículo'", async () => {
    // primeira vez no aparelho e o servidor ainda não respondeu: "Carregando", não "Nenhum veículo"
    const c = baseCtx(); c.profilePending = true; let p = await page(c, "/driver/competicoes/novo"); await p.waitForTimeout(150);
    assert.doesNotMatch(await text(p), /Você ainda não tem veículos na Garagem/, "não diz que a Garagem está vazia enquanto carrega");
    await p.getByTestId("garage-picker").click(); let sheet = p.getByTestId("vehicle-sheet"); await sheet.waitFor(); await p.waitForTimeout(400);
    assert.equal(await sheet.getByTestId("vehicle-loading").count(), 1, "linhas de espera"); has(await sheet.innerText(), ["Carregando sua Garagem"], "carregando"); assert.doesNotMatch(await sheet.innerText(), /Nenhum veículo/);
    const pos = await sheet.evaluate(el => { const r = el.getBoundingClientRect(); return { bottom: r.bottom, top: r.top, vh: innerHeight }; });
    assert.ok(Math.abs(pos.bottom - pos.vh) <= 1, `a folha encosta na parte de baixo (${pos.bottom}/${pos.vh})`);
    await shot(p, "41-arena-seu-veiculo-carregando"); await p.keyboard.press("Escape"); await done(p);
    // depois de lida uma vez, a Garagem fica no aparelho: ao abrir de novo aparece na hora, mesmo antes do servidor responder
    const warm = baseCtx(); p = await page(warm, "/driver/competicoes/novo"); await p.waitForTimeout(300);
    const stored = await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("nvu-garage:v1:"))); assert.deepEqual(stored, ["nvu-garage:v1:u1"], "Garagem guardada no aparelho");
    const saved = await p.evaluate(() => localStorage.getItem("nvu-garage:v1:u1")); await done(p);
    const cold = baseCtx(); cold.profilePending = true; p = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true }); p.errors = []; p.on("pageerror", e => p.errors.push(e.message));
    await p.addInitScript(({ c, v }) => { window.__ctx = c; window.__calls = []; window.__coverCalls = []; localStorage.setItem("nvu-garage:v1:u1", v); }, { c: cold, v: saved }); await p.goto(`http://127.0.0.1:${port}/#/driver/competicoes/novo`); await p.waitForTimeout(200);
    await p.getByTestId("garage-picker").click(); sheet = p.getByTestId("vehicle-sheet"); await sheet.waitFor(); await p.waitForTimeout(300);
    assert.equal(await sheet.getByTestId("vehicle-row").count(), 3, "os 3 veículos aparecem na hora, sem esperar o servidor"); await shot(p, "42-arena-seu-veiculo-imediato"); await p.keyboard.press("Escape"); await done(p);
  });
  await test("Garagem sem categoria escolhida: o veículo aparece no seletor, mas bloqueado, pedindo a categoria", async () => {
    const c = baseCtx(); c.profiles["driver:u1"].favorites[0].category = ""; const p = await page(c, "/driver/competicoes/novo"); await p.waitForTimeout(150);
    await p.getByTestId("garage-picker").click(); const sheet = p.getByTestId("vehicle-sheet"); await sheet.waitFor(); await p.waitForTimeout(350);
    const row = sheet.getByRole("radio", { name: "Volvo FH 540" }); assert.equal(await row.isDisabled(), true, "sem categoria não entra em desafio"); assert.match(await row.innerText(), /Escolha a categoria em Arena › Garagem/);
    assert.equal(await sheet.getByRole("radio", { name: "Scania R450" }).isDisabled(), false); await p.keyboard.press("Escape"); await done(p);
  });
  await test("novo desafio: Garagem vazia avisa e bloqueia; carreta na Garagem vira desafio de Carreta", async () => {
    const c = baseCtx(); c.profiles["driver:u1"].favorites = []; let p = await page(c, "/driver/competicoes/novo"); await p.waitForTimeout(100);
    has(await text(p), ["Você ainda não tem veículos na Garagem"], "garagem vazia"); assert.equal(await p.getByRole("button", { name: "Revisar sala" }).isDisabled(), true); await done(p);
    p = await page(baseCtx(), "/driver/competicoes/novo"); await chooseGarage(p, "Mercedes Actros"); has(await text(p), ["Categoria do desafio: Carreta"], "carreta"); await p.getByRole("button", { name: "Revisar sala" }).click(); await p.getByRole("checkbox").check(); await p.getByRole("button", { name: "Abrir sala" }).click(); await p.waitForTimeout(150);
    assert.equal((await calls(p))[0].args[0].vehicleId, "vA5"); await done(p);
  });
  await test("seletor de data e horário: calendário + rodas de hora e minuto, mínimo respeitado, valor em Brasília vai no convite (sem o datetime-local nativo)", async () => {
    const c = baseCtx(); const p = await page(c, "/driver/competicoes/novo"); await pickInvite(p, "bia", "Bia Reis");
    assert.equal(await p.locator('input[type="datetime-local"]').count(), 0, "sem o campo nativo");
    await p.getByRole("radio", { name: "Escolher", exact: true }).first().click(); const field = p.getByTestId("dt-start"); await field.waitFor();
    assert.match(await field.innerText(), /· \d{2}:\d{2}$/, "o campo mostra dia e horário legíveis");
    await field.click(); const sheet = p.getByTestId("dt-sheet"); await sheet.waitFor(); assert.equal(await p.getByRole("dialog", { name: /Início/ }).count(), 1, "folha acessível");
    has(await sheet.innerText(), ["Hoje", "Amanhã", "Em 7 dias", "Confirmar", "Cancelar", "horário de Brasília"], "seletor"); await p.waitForTimeout(400); if (shots) await p.screenshot({ path: path.join(shots, "10b-arena-seletor-data.png") }); await noSideScroll(p, "seletor");
    const box = await sheet.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844, `a folha cabe na tela (${JSON.stringify(box)})`);
    // mínimo: hoje, antes de agora + 10 min, é ajustado para o primeiro horário possível (se for 23h, o teste de ajuste não se aplica)
    const nowH = await p.evaluate(() => new Date(Date.now() - 3 * 3_600_000).getUTCHours());
    if (nowH >= 1 && nowH <= 21) { await sheet.getByRole("button", { name: "Hoje" }).click(); await sheet.getByRole("listbox", { name: "Hora" }).getByRole("option", { name: "00" }).click(); await sheet.getByTestId("dt-clamped").waitFor(); assert.match(await sheet.getByTestId("dt-clamped").innerText(), /10 minutos/, "aviso do mínimo"); assert.notEqual(await sheet.getByRole("listbox", { name: "Hora" }).locator('[aria-selected="true"]').innerText(), "00", "ajustado para o primeiro horário disponível"); }
    // próximo mês, dia 15, 09:30
    await sheet.getByRole("button", { name: "Próximo mês" }).click(); await sheet.locator(".arena-dt-day:not([disabled])").filter({ hasText: /^15$/ }).click();
    await wheelPick(p, sheet, "Hora", "09"); await wheelPick(p, sheet, "Minuto", "30");
    assert.equal(await sheet.getByRole("listbox", { name: "Hora" }).locator('[aria-selected="true"]').innerText(), "09"); assert.equal(await sheet.getByRole("listbox", { name: "Minuto" }).locator('[aria-selected="true"]').innerText(), "30");
    assert.match(await sheet.getByTestId("dt-summary").innerText(), /09:30/); assert.match(await sheet.getByTestId("dt-readout").innerText(), /15 de/i, "dia escolhido no título (maiúsculo só no visual)");
    // cancelar não muda o valor
    const before = await field.innerText(); await sheet.getByRole("button", { name: "Cancelar" }).click(); await sheet.waitFor({ state: "detached" }); assert.equal(await field.innerText(), before, "cancelar mantém o valor");
    await field.click(); await sheet.waitFor(); assert.match(await sheet.getByTestId("dt-summary").innerText(), /^\d{2}:\d{2}/, "reabre com o valor atual"); await p.keyboard.press("Escape"); await sheet.waitFor({ state: "detached" });
    await field.click(); await sheet.waitFor(); await sheet.getByRole("button", { name: "Próximo mês" }).click(); await sheet.locator(".arena-dt-day:not([disabled])").filter({ hasText: /^15$/ }).click();
    await wheelPick(p, sheet, "Hora", "09"); await wheelPick(p, sheet, "Minuto", "30"); await sheet.getByTestId("dt-confirm").click(); await sheet.waitFor({ state: "detached" });
    assert.match(await field.innerText(), /15 .* · 09:30$/, `o campo mostra o escolhido (${await field.innerText()})`);
    // fim: só a partir de 1 h depois do início
    await p.getByRole("radio", { name: "Escolher", exact: true }).last().click(); await p.getByTestId("dt-end").click(); await sheet.waitFor();
    await sheet.getByRole("listbox", { name: "Hora" }).getByRole("option", { name: "08" }).click(); await p.waitForTimeout(200); assert.match(await sheet.getByTestId("dt-summary").innerText(), /^\d{2}:\d{2}/);
    await sheet.getByRole("button", { name: "Cancelar" }).click(); await sheet.waitFor({ state: "detached" });
    await p.getByRole("button", { name: "Revisar convite" }).click(); has(await text(p), ["Confirme o convite", "09:30"], "revisão com o horário escolhido"); await p.getByRole("checkbox").check(); await p.getByRole("button", { name: "Enviar convite" }).click(); await p.waitForTimeout(150);
    const call = (await calls(p))[0], year = await p.evaluate(() => 0); void year; const startsAt = call.args[0].terms.startsAtMs, wall = new Date(startsAt - 3 * 3_600_000);
    assert.equal(wall.getUTCDate(), 15, "dia 15 em Brasília"); assert.equal(wall.getUTCHours(), 9); assert.equal(wall.getUTCMinutes(), 30); assert.ok(startsAt > Date.now(), "no futuro");
    await done(p);
    // celular baixo (360×640): o seletor continua inteiro e rolável; computador: janela centralizada
    const q = await page(baseCtx(), "/driver/competicoes/novo", { width: 360, height: 640 }); await pickInvite(q, "bia", "Bia Reis"); await q.getByRole("radio", { name: "Escolher", exact: true }).first().click(); await q.getByTestId("dt-start").click(); await q.getByTestId("dt-sheet").waitFor(); await q.waitForTimeout(450);
    const low = await q.getByTestId("dt-sheet").boundingBox(); assert.ok(low.y >= 0 && low.y + low.height <= 641 && low.x >= 0 && low.x + low.width <= 360, `cabe em 360×640 ${JSON.stringify(low)}`); assert.equal(await q.getByTestId("dt-confirm").isVisible(), true, "Confirmar visível"); const cb = await q.getByTestId("dt-confirm").boundingBox(); assert.ok(cb.y + cb.height <= 640, "botão Confirmar dentro da tela"); if (shots) await q.screenshot({ path: path.join(shots, "10c-arena-seletor-360.png") }); await done(q);
    const w = await page(baseCtx(), "/driver/competicoes/novo", { width: 1100, height: 800 }); await pickInvite(w, "bia", "Bia Reis"); await w.getByRole("radio", { name: "Escolher", exact: true }).first().click(); await w.getByTestId("dt-start").click(); await w.getByTestId("dt-sheet").waitFor(); await w.waitForTimeout(450);
    const big = await w.getByTestId("dt-sheet").boundingBox(); assert.ok(Math.abs(big.x + big.width / 2 - 550) < 2 && big.y > 5 && big.width <= 441, "janela centralizada no computador"); await done(w);
  });
  await test("novo desafio (gestor): empresas pedem representante por empresa; dupla pede parceiro e dois adversários", async () => {
    const c = baseCtx(); c.role = "admin"; c.user = { id: "mA", name: "Gestor A", role: "admin", roles: ["admin"] };
    const p = await page(c, "/admin/competicoes/novo"); assert.deepEqual(p.errors, [], "a página de criação do gestor abre sem erros"); await p.getByRole("radio", { name: "Empresa" }).click();
    has(await text(p), ["um motorista representante por empresa"], "empresas"); assert.equal(await p.getByRole("button", { name: "Revisar convite" }).isDisabled(), true);
    await pickInvite(p, "beta", /Escolher Transportes Beta/, "Buscar empresa"); assert.equal(await p.getByLabel("Representante de Transportes Beta").count(), 1); await shot(p, "13-arena-novo-empresas");
    await p.getByRole("radio", { name: "Dupla" }).click(); has(await text(p), ["seu parceiro", "dupla adversária"], "dupla"); await done(p);
  });

  // ───── Sala: detalhe da competição ─────
  const detail = async (id, ctxOver, hash = `/driver/competicoes/${id}`) => { const c = baseCtx(); Object.assign(c, ctxOver); const p = await page(c, hash); await p.waitForTimeout(100); return { p, c, t: await text(p) }; };
  await test("sala: convite — Aceitar, Recusar e Propor remarcação (dados enviados corretos)", async () => {
    const bia = { success: true, kind: "driver", id: "u2", name: "Bia Reis", photoURL: "", description: "", companyId: "B", companyName: "Transportes Beta", debut: true, stats: null, recent: [], favorites: [{ vehicleId: "vB1", available: true, name: "Scania R450", plate: "BIA-0001", paintCode: "", status: "available", simulatorId: "sim1", companyId: "B", companyName: "Transportes Beta", photoOwnerId: "u2" }] };
    const { p, t } = await detail("ch1", { competitions: { ch1: comp("ch1", "invited", { acceptedVersions: [] }) }, profiles: { "driver:u2": bia } });
    has(t, ["Aguardando aceites", "Sua vez", "Como vencer", "Regras de validação", "Confirmação NVU", "Critério de empate", "Regulamento completo", "Participantes", "Bia Reis", "Ana Souza (você)", "Meta"], "convite");
    const conditions = await p.getByTestId("invite-conditions").innerText(); has(conditions, ["Condições do convite", "Responda até", "Meta", "Transporte", "Início", "Fim", "Bia Reis chamou você para este desafio", "Veículos de Bia", "Scania R450"], "o convidado vê quem chamou, as condições, os veículos de quem chamou e a regra antes de responder"); assert.doesNotMatch(t, /Registro das viagens|Somente Modo PRO|Critério de vitória/, "sem a linha do Modo PRO nem o critério repetido"); assert.equal(await p.getByRole("heading", { name: "A prova" }).count(), 0, "o convidado lê as condições no cartão do convite: sem repetir em A prova");
    assert.equal((t.match(/Modo PRO/g) || []).length, 1, "o Modo PRO aparece uma vez só (na Confirmação NVU), sem destaque");
    await p.getByRole("button", { name: /Regulamento completo/ }).click(); const reg = await p.getByTestId("rules-sheet").innerText();
    has(reg, ["Início", "Encerramento", "Meta", "Transporte", "O Modo Print não pode ser usado", "confirmadas pela NVU", "Empates são registrados como empate", "Alterar horário, participantes ou condições exige novo aceite de todos"], "regulamento completo (folha)");
    await shot(p, "14b-arena-sala-regulamento"); await p.keyboard.press("Escape"); await p.getByTestId("rules-sheet").waitFor({ state: "detached" });
    await shot(p, "14-arena-sala-convite"); await noSideScroll(p, "convite");
    // O nome da empresa embaixo de cada lado do confronto aparece inteiro (até 2 linhas), sem reticências, em 360 e 390 px.
    for (const width of [360, 390]) {
      await p.setViewportSize({ width, height: 800 }); await p.waitForTimeout(120);
      const cut = await p.locator(".rt-slot small").evaluateAll(list => list.filter(el => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1).map(el => el.textContent));
      assert.deepEqual(cut, [], `nome da empresa cortado no confronto (${width}px)`); await noSideScroll(p, `convite ${width}`);
      if (shots) await p.getByTestId("versus").screenshot({ path: path.join(shots, `14b-arena-confronto-${width}.png`) });
    }
    await p.setViewportSize({ width: 390, height: 844 });
    await p.getByRole("button", { name: "Aceitar", exact: true }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "respond", args: ["ch1", "accept", undefined, undefined, "p1"] }, "aceitar usa o passe disponível do convidado");
    await p.getByRole("button", { name: "Recusar", exact: true }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[1], { name: "respond", args: ["ch1", "decline"] });
    await p.getByRole("button", { name: "Propor remarcação" }).click(); await p.getByText("Nada muda até todos aceitarem").waitFor(); assert.equal(await p.getByLabel(/Meta de viagens/).count(), 0, "mais viagens não tem campo de meta");
    await p.getByRole("button", { name: /^Como vence:/ }).click(); await p.getByTestId("pick-sheet").getByRole("option", { name: /^Corrida/ }).click(); assert.equal(await p.locator("select").count(), 0, "sem menu nativo"); await p.getByRole("button", { name: /^Corrida até:/ }).click(); await p.getByTestId("pick-sheet").getByRole("option", { name: "20 viagens" }).click(); await p.getByRole("button", { name: "Definir valor mínimo por viagem" }).click(); await p.getByRole("textbox", { name: "Valor mínimo por viagem" }).fill("12000");
    await p.getByRole("button", { name: "Enviar proposta" }).click(); await p.waitForTimeout(100); const proposal = (await calls(p))[2]; assert.equal(proposal.name, "propose"); assert.equal(proposal.args[1].tripGoal, 20); assert.equal(proposal.args[1].mode, "race"); assert.equal(proposal.args[1].minValueCents, 1_200_000); assert.equal(proposal.args[1].valueCapCents ?? null, null); assert.equal(typeof proposal.args[1].startsAtMs, "number"); await done(p);
  });
  await test("sala: presença escolhe veículo da frota (sem os em manutenção) e envia; versões aceitas aparecem", async () => {
    const confirmed = comp("ch1", "confirmed", { version: 2, members: both({ u1: { response: "accepted", acceptedVersion: 2 }, u2: { acceptedVersion: 2 } }), acceptedVersions: [{ version: 2, atMs: NOW - H, acceptedBy: ["u1", "u2"] }] });
    const { p, t } = await detail("ch1", { competitions: { ch1: confirmed } }); has(t, ["Confirme sua presença", "Versão 2"], "presença"); assert.match(t, /2 pessoas/);
assert.equal(await p.locator("select").count(), 0, "sem menu nativo: seletor visual de veículo");
    assert.equal(await p.getByRole("button", { name: "Confirmar presença" }).isDisabled(), true, "sem veículo escolhido não confirma"); assert.match(await p.getByTestId("vehicle-picker").innerText(), /Escolher veículo/);
    await p.getByTestId("vehicle-picker").click(); const sheet = p.getByTestId("vehicle-sheet"); await sheet.waitFor(); await p.waitForTimeout(350);
    const names = await sheet.getByTestId("vehicle-row").allInnerTexts(); assert.ok(names.some(o => o.includes("Volvo FH 540")) && names.some(o => o.includes("Scania R450")) && !names.some(o => o.includes("DAF XF")), `veículo em manutenção não aparece (${names.join(" | ")})`);
    assert.ok(!names.some(o => /ABC-1D23|Sem placa/.test(o)), "sem placa em nenhum veículo"); await shot(p, "15b-arena-escolher-veiculo"); await sheet.getByRole("radio", { name: "Volvo FH 540" }).click(); await sheet.waitFor({ state: "detached" });
    assert.match(await p.getByTestId("vehicle-picker").innerText(), /Volvo FH 540/, "o cartão mostra o veículo escolhido"); assert.doesNotMatch(await p.getByTestId("vehicle-picker").innerText(), /ABC-1D23/, "sem placa"); await p.getByRole("button", { name: "Confirmar presença" }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "confirmPresence", args: ["ch1", "vA1"] }); await shot(p, "15-arena-sala-presenca"); await done(p);
  });
  await test("sala: regulamento por modelos — o seletor mostra só os permitidos como escolha e explica o motivo nos demais", async () => {
    const confirmed = comp("ch1", "confirmed", { version: 2, terms: terms({ vehicles: { mode: "models", models: ["Volvo FH 540"] } }), members: both({ u1: { response: "accepted", acceptedVersion: 2 }, u2: { acceptedVersion: 2 } }), acceptedVersions: [{ version: 2, atMs: NOW - H, acceptedBy: ["u1", "u2"] }] });
    const { p } = await detail("ch1", { competitions: { ch1: confirmed } }); has(await text(p), ["Veículos permitidos: Volvo FH 540"], "regra visível");
    await p.getByTestId("vehicle-picker").click(); const sheet = p.getByTestId("vehicle-sheet"); await sheet.waitFor(); await p.waitForTimeout(350);
    assert.equal(await sheet.getByRole("radio", { name: "Scania R450" }).isDisabled(), true, "fora do regulamento: não escolhe"); assert.match(await sheet.getByRole("radio", { name: "Scania R450" }).innerText(), /Fora do regulamento/);
    assert.equal(await sheet.getByRole("radio", { name: "Volvo FH 540" }).isDisabled(), false); await p.keyboard.press("Escape"); await sheet.waitFor({ state: "detached" }); await done(p);
  });
  await test("sala aberta: o criador vê 'Procurando adversário', a vaga vazia e só pode cancelar (sem propor alteração)", async () => {
    const open = comp("rm1", "invited", { open: true, title: "Ana Souza · procurando adversário", createdBy: "u1", participantIds: ["u1"], companyIds: ["A"], terms: terms({ vehicleCategory: "truck" }), members: { u1: m("u1", "Ana Souza", "A", "DC Transportes", { preferredVehicle: { vehicleId: "vA1", name: "Volvo FH 540", category: "truck" } }) } });
    const { p, t } = await detail("rm1", { competitions: { rm1: open } }); has(t, ["Procurando adversário", "Categoria", "Truck", "Volvo FH 540", "Cancelar desafio"], "sala aberta");
    assert.equal(await p.locator(".arena-cover .arena-cover-in").count(), 0, "o título NÃO fica sobre a imagem");
    const head = await p.evaluate(() => { const img = document.querySelector('[data-testid="room-cover"]').getBoundingClientRect(), cap = document.querySelector('[data-testid="room-cover-cap"]'), title = cap.querySelector("strong").getBoundingClientRect(); return { imgBottom: img.bottom, imgLeft: img.left, imgWidth: img.width, titleTop: title.top, size: parseFloat(getComputedStyle(cap.querySelector("strong")).fontSize), text: cap.innerText, overlay: document.documentElement.dataset.nvuArenaHero, vw: innerWidth }; });
    assert.ok(head.imgLeft === 0 && Math.abs(head.imgWidth - head.vw) < 1, `a foto vai de ponta a ponta (${head.imgLeft}, ${head.imgWidth}/${head.vw})`); assert.equal(head.overlay, "photo", "o cabeçalho do app fica transparente sobre a foto");
    assert.equal(await p.getByTestId("room-cover").getByRole("button", { name: "Voltar" }).count(), 0, "o voltar NÃO fica sobre a foto"); assert.equal(await p.locator(".arena-pbanner-top").count(), 0, "nem o texto Desafio sobre a foto");
    assert.equal(await p.locator(".arena-top").count(), 0, "sem a barra separada '← Desafio'");
    const eb = await p.evaluate(() => { const img = document.querySelector('[data-testid="room-cover"]').getBoundingClientRect(), btn = document.querySelector('[data-testid="room-cover-cap"] button[aria-label=Voltar]'), r = btn.getBoundingClientRect(), title = document.querySelector('[data-testid="room-cover-cap"] strong').getBoundingClientRect(); return { imgBottom: img.bottom, top: r.top, bottom: r.bottom, h: r.height, text: btn.innerText.replace(/\s+/g, " ").trim(), titleTop: title.top, upper: getComputedStyle(btn).textTransform, size: parseFloat(getComputedStyle(btn).fontSize) }; });
    assert.ok(eb.top >= eb.imgBottom - 0.5 && eb.bottom <= eb.titleTop + 6, `o voltar é a linha "‹ Desafio · Simulador", abaixo da foto e logo acima do título (${JSON.stringify(eb)})`); assert.match(eb.text, /Desafio \u00b7 Simulador/i); assert.equal(eb.upper, "uppercase"); assert.ok(eb.size <= 12, `linha do voltar pequena, como no mockup (${eb.size}px)`); assert.ok(eb.h >= 32, `área de toque do voltar (${eb.h})`);
    assert.ok(head.titleTop >= head.imgBottom, "o título começa abaixo da imagem"); assert.ok(head.size >= 30 && head.size <= 36, `título da sala (36 px; 31 px em 360): ${head.size}`); assert.match(head.text, /Ana Souza/i); assert.doesNotMatch(head.text, /procurando|Brasília/i, `o título não repete o estado nem a data (que ficam no estado e em A prova): ${JSON.stringify(head.text)}`);
    const line = await p.evaluate(() => { const pill = document.querySelector(".arena-statusline .arena-state").getBoundingClientRect(), clock = document.querySelector('[data-testid="status-clock"]'), c = clock.getBoundingClientRect(); return { pillTop: pill.top, pillH: pill.height, pillRight: pill.right, clockTop: c.top, clockLeft: c.left, clockH: c.height, text: clock.innerText.replace(/\s+/g, " ").trim(), pill: document.querySelector(".arena-statusline .arena-state").innerText }; });
    assert.match(line.pill, /^Procurando adversário$/i); assert.match(line.text, /^Começa em \d+ ?(min|h|d)\b/i); assert.ok(line.clockLeft >= line.pillRight && Math.abs((line.pillTop + line.pillH / 2) - (line.clockTop + line.clockH / 2)) <= 4, `"Começa em" ao lado do estado (${JSON.stringify(line)})`);
    assert.equal(await p.getByRole("timer").count(), 0, "sem o cartão de contagem repetindo o 'Começa em'"); assert.doesNotMatch(t, /Largada|Registro das viagens|Somente Modo PRO|Modalidade|Sua vez|Como funciona|Ver regulamento/, "sem repetições nem o registro das viagens; só o cancelar, sem o título Sua vez");
    assert.equal(await p.getByRole("heading", { name: "Participantes" }).count(), 0, "sozinho na sala: o cartão do confronto já mostra você");
    for (const h of ["A prova", "Regras de validação"]) assert.equal(await p.getByRole("heading", { name: h, exact: true }).count(), 1, `seção ${h}`);
    has(await p.getByTestId("prova").innerText(), ["Critério de vitória", "Mais viagens", "Categoria", "Truck", "Saída", "Chegada", "Como vencer", "Vence quem concluir o maior número de viagens válidas durante o período da competição."], "A prova");
    assert.equal((t.match(/Critério de vitória/gi) || []).length, 1, "critério uma vez só"); assert.equal((t.match(/Modo PRO/g) || []).length, 1, "o Modo PRO só dentro da Confirmação NVU");
    const when2 = await p.getByTestId("prova-time").locator(":scope > div").evaluateAll(list => list.map(el => ({ top: Math.round(el.getBoundingClientRect().top), text: el.innerText.replace(/\s+/g, " ") })));
    assert.equal(when2.length, 2); assert.ok(Math.abs(when2[0].top - when2[1].top) <= 1, "Saída e Chegada na mesma linha"); assert.match(when2[0].text, /Saída \d{2}:\d{2} /i); assert.match(when2[1].text, /Chegada \d{2}:\d{2} /i);
    assert.deepEqual(await p.getByTestId("validation-rules").locator("li b").allInnerTexts().then(list => list.map(x => x.toLowerCase())), ["confirmação nvu", "critério de empate"]);
    const cancelTop = await p.getByRole("button", { name: "Cancelar desafio" }).evaluate(el => el.getBoundingClientRect().top), provaTop = await p.getByTestId("prova").evaluate(el => el.getBoundingClientRect().top); assert.ok(cancelTop < provaTop, "o cancelar fica logo abaixo do confronto");
    assert.equal(await p.getByRole("button", { name: /Propor/ }).count(), 0, "sala aberta não tem proposta de alteração"); assert.doesNotMatch(t, /Placa|ABC-1D23|Reboque/, "sem placa nem reboque");
    await shot(p, "17-arena-sala-aberta"); await noSideScroll(p, "sala aberta");
    await p.evaluate(() => document.documentElement.classList.remove("dark")); await p.waitForTimeout(120); await shot(p, "17b-arena-sala-aberta-claro"); await noSideScroll(p, "sala aberta (claro)");
    const accent = await p.evaluate(() => getComputedStyle(document.querySelector(".rt-mk")).backgroundImage); assert.match(accent, /rgb\(15, 118, 128\)/, "no tema claro o turquesa é mais escuro (legível no fundo claro)"); assert.doesNotMatch(accent, /rgb\(94, 211, 199\)/);
    await p.setViewportSize({ width: 360, height: 800 }); await p.waitForTimeout(120); await noSideScroll(p, "sala aberta 360"); await p.getByRole("button", { name: "Cancelar desafio" }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "cancel", args: ["rm1"] });
    await p.getByTestId("room-cover-cap").getByRole("button", { name: "Voltar" }).click(); await p.waitForTimeout(80); assert.match(await p.evaluate(() => window.__path), /^\/driver\/competicoes(\||$)/, "o voltar leva para a Arena"); await done(p);
  });
  await test("sala: convite de categoria — aceitar pede um veículo da Garagem da mesma categoria (outro modelo vale); presença já vem marcada", async () => {
    const invited = comp("ch1", "invited", { terms: terms({ vehicleCategory: "truck" }), members: both({ u2: { preferredVehicle: { vehicleId: "vB1", name: "Mercedes Actros", category: "truck" } }, u1: { response: "pending", acceptedVersion: 0 } }) });
    const { p, t } = await detail("ch1", { competitions: { ch1: invited } }); has(t, ["Seu veículo (Truck)", "Categoria"], "convite de categoria"); assert.equal(await p.getByRole("button", { name: "Aceitar", exact: true }).isDisabled(), true, "sem veículo da Garagem não aceita");
    await p.getByTestId("garage-picker").click(); const sheet = p.getByTestId("vehicle-sheet"); await sheet.waitFor(); await p.waitForTimeout(350);
    const rows = await sheet.getByTestId("vehicle-row").allInnerTexts(); assert.equal(rows.length, 2, "só os veículos Truck da Garagem"); assert.ok(rows.every(r => !/Actros|Carreta/.test(r)), "a Carreta fica de fora"); assert.ok(rows.every(r => !/ABC-1D23|placa/i.test(r)), "sem placa");
    await sheet.getByRole("radio", { name: "Scania R450" }).click(); await sheet.waitFor({ state: "detached" }); await p.getByRole("button", { name: "Aceitar", exact: true }).click(); await p.waitForTimeout(100);
    assert.deepEqual((await calls(p))[0], { name: "respond", args: ["ch1", "accept", undefined, "vA2", "p1"] }, "o veículo da Garagem e o passe vão ao aceitar"); await done(p);
    const confirmed = comp("ch1", "confirmed", { version: 1, terms: terms({ vehicleCategory: "carreta" }), members: both({ u1: { response: "accepted", acceptedVersion: 1, preferredVehicle: { vehicleId: "vA5", name: "Mercedes Actros", category: "carreta" } }, u2: { acceptedVersion: 1 } }) });
    const d2 = await detail("ch1", { competitions: { ch1: confirmed } }); has(d2.t, ["Confirme sua presença", "Garagem"], "presença por categoria"); assert.match(await d2.p.getByTestId("vehicle-picker").innerText(), /Mercedes Actros/, "o veículo escolhido ao aceitar já vem marcado");
    await d2.p.getByTestId("vehicle-picker").click(); const s2 = d2.p.getByTestId("vehicle-sheet"); await s2.waitFor(); await d2.p.waitForTimeout(350); assert.equal(await s2.getByTestId("vehicle-row").count(), 1, "só a Carreta da Garagem"); await d2.p.keyboard.press("Escape"); await s2.waitFor({ state: "detached" });
    await d2.p.getByRole("button", { name: "Confirmar presença" }).click(); await d2.p.waitForTimeout(100); assert.deepEqual((await calls(d2.p))[0], { name: "confirmPresence", args: ["ch1", "vA5"] }); await done(d2.p);
  });
  await test("sala em dupla: a lista mostra a dupla que abriu e as vagas; o detalhe tem duas vagas de adversário e o título abaixo da imagem", async () => {
    const room = { competitionId: "rm7", modality: "pairs", mates: [{ uid: "u4", name: "Davi Melo", photoURL: "" }], spots: 2, creator: { uid: "u2", name: "Bia Reis", photoURL: "", companyName: "Transportes Beta" }, vehicle: { name: "Scania R450", category: "truck" }, money: null, terms: { simulatorId: "sim1", mode: "trips", tripGoal: 0, startsAtMs: NOW + 3 * H, endsAtMs: NOW + 4 * H, minValueCents: null, cargoType: "", vehicleCategory: "truck" } };
    const c = baseCtx(); c.rooms = [room]; let p = await page(c, "/driver/competicoes/salas"); await p.waitForTimeout(150);
    const card = p.getByTestId("room-card"); has(await card.innerText(), ["Bia Reis + Davi Melo", "Sala em dupla · 2 vagas de adversário"], "sala em dupla na lista"); assert.equal(await card.getAttribute("data-modality"), "pairs"); await shot(p, "18b-arena-sala-dupla-lista"); await done(p);
    const open = comp("rm2", "invited", { open: true, modality: "pairs", title: "Ana + Caio · procurando dupla adversária", createdBy: "u1", participantIds: ["u1", "u3"], companyIds: ["A"], terms: terms({ vehicleCategory: "truck" }), members: { u1: m("u1", "Ana Souza", "A", "DC Transportes", { team: "A", preferredVehicle: { vehicleId: "vA1", name: "Volvo FH 540", category: "truck" } }), u3: m("u3", "Caio Lima", "A", "DC Transportes", { team: "A", response: "pending", acceptedVersion: 0 }) } });
    const d = await detail("rm2", { competitions: { rm2: open } }); p = d.p; assert.equal((d.t.match(/Vaga aberta/gi) || []).length, 2, "duas vagas de adversário na sala em dupla"); has(d.t, ["Procurando adversário"], "situação da sala");
    assert.equal(await p.locator(".arena-cover .arena-cover-in").count(), 0); assert.match((await p.locator(".arena-cover-cap strong").innerText()).trim(), /^Ana \+ Caio$/i, "o título não repete o estado: 'procurando dupla adversária' fica no estado"); assert.match(await p.locator(".arena-statusline .arena-state").innerText(), /Procurando adversário/i); await shot(p, "17b-arena-sala-dupla"); await noSideScroll(p, "sala em dupla"); await done(p);
  });
  await test("salas abertas: lista com filtro de categoria, entrar com veículo da Garagem da categoria da sala e abrir a sala", async () => {
    const room = (id, name, cat, vehicle, extra = {}) => ({ competitionId: id, creator: { uid: "u2", name, photoURL: "", companyName: "Transportes Beta" }, vehicle: { name: vehicle, category: cat }, money: null, terms: { simulatorId: "sim1", mode: "trips", tripGoal: 0, startsAtMs: NOW + 3 * H, endsAtMs: NOW + 4 * H, minValueCents: null, cargoType: "Contêineres", vehicleCategory: cat, ...extra } });
    const c = baseCtx(); c.rooms = [room("rm9", "Bia Reis", "truck", "Scania R450"), room("rm8", "Caio Lima", "carreta", "Volvo FH 540", { mode: "race", tripGoal: 5, cargoType: "" })];
    const p = await page(c, "/driver/competicoes/salas"); await p.waitForTimeout(150); let t = await text(p);
    has(t, ["Salas abertas", "Todas", "Truck", "Carreta", "Ônibus", "Bia Reis", "Caio Lima", "Contêineres", "Corrida", "Abrir minha sala"], "lista de salas"); assert.equal(await p.getByTestId("room-card").count(), 2); assert.doesNotMatch(t, /Placa|ABC-1D23/, "sem placa");
    await p.getByRole("radio", { name: "Carreta" }).click(); await p.waitForTimeout(100); assert.ok((await calls(p)).some(call => call.name === "listRooms" && call.args[0] === "carreta"), "o filtro vai ao servidor");
    await p.getByRole("radio", { name: "Todas" }).click(); await p.waitForTimeout(100); await shot(p, "18-arena-salas-abertas"); await noSideScroll(p, "salas abertas");
    await p.getByTestId("room-card").first().getByRole("button", { name: "Entrar" }).click(); const trigger = p.getByTestId("room-vehicle"); await trigger.click(); const sheet = p.getByTestId("vehicle-sheet"); await sheet.waitFor(); await p.waitForTimeout(350);
    assert.equal(await sheet.getByTestId("vehicle-row").count(), 2, "só os Truck da Garagem"); await sheet.getByRole("radio", { name: "Volvo FH 540" }).click(); await sheet.waitFor({ state: "detached" });
    await p.getByRole("button", { name: "Entrar na sala" }).click(); await p.waitForTimeout(150); const join = (await calls(p)).find(call => call.name === "joinRoom"); assert.deepEqual(join, { name: "joinRoom", args: ["rm9", "vA1", undefined, "p1"] }); assert.match(await p.evaluate(() => window.__path), /^\/driver\/competicoes\/ch_new/, "abre a sala depois de entrar"); await done(p);
    const empty = baseCtx(); empty.rooms = []; const q = await page(empty, "/driver/competicoes/salas"); await q.waitForTimeout(150); has(await text(q), ["Nenhuma sala aberta agora", "Abra a sua"], "sem salas"); await done(q);
    const hub = hubCtx(); const h = await page(hub, "/driver/competicoes"); await tab(h, "Desafios"); await h.getByRole("button", { name: "Salas abertas" }).click(); await h.waitForTimeout(100); assert.match(await h.evaluate(() => window.__path), /^\/driver\/competicoes\/salas$/); await done(h);
  });
  await test("sala: ao vivo mostra o contador, o percurso, a classificação e os participantes com veículo e tempo de cada viagem (só Modo PRO)", async () => {
    const live = comp("ch2", "live", { createdBy: "u1", members: both({ u1: { response: "accepted", presenceVersion: 1, presenceAtMs: 1, vehicle: veh("vA1", "Volvo FH 540", "ABC-1D23") }, u2: { presenceVersion: 1, presenceAtMs: 1, vehicle: { ...veh("vB1", "Scania R", ""), companyId: "B" } } }), terms: terms({ startsAtMs: NOW - 2 * H }) });
    const trips = [{ tripId: "t1", atMs: NOW - 90 * 60_000, origin: "Hamburgo", destination: "Berlim", km: 289.4, vehicleName: "Volvo FH 540", plate: "ABC-1D23" }, { tripId: "t2", atMs: NOW - 30 * 60_000, origin: "Berlim", destination: "Praga", km: 351, vehicleName: "Volvo FH 540", plate: "ABC-1D23" }];
    const progress = { members: { u1: { valid: 9, awaiting: 1, lastTripAtMs: NOW - H, updatedAtMs: NOW - 600000, trips }, u2: { valid: 7, awaiting: 0, lastTripAtMs: NOW - 2 * H, updatedAtMs: NOW - 900000, trips: [] } }, updatedAtMs: NOW - 600000 };
    const { p, t } = await detail("ch2", { competitions: { ch2: live }, progress: { ch2: progress } });
    has(t, ["Ao vivo", "Tempo restante", "Seu percurso", "9 de 12", "viagens válidas", "1 registro aguardando conferência", "Classificação", "Participantes", "Classificação após conferência", "Em andamento", "9/12", "7/12", "Volvo FH 540", "Viagens contadas (2)", "Só contam viagens registradas pelo Modo PRO", "9 × 7"], "ao vivo"); assert.doesNotMatch(t, /ABC-1D23|Placa/, "ao vivo: sem placa");
    assert.match(await p.getByRole("timer").innerText(), /\d{2}:\d{2}:\d{2}/, "contador de tempo em hh:mm:ss"); assert.equal(await p.getByRole("timer").getAttribute("aria-label"), "Tempo restante da prova");
    assert.equal(await p.locator(".arena-progress [role=progressbar]").first().getAttribute("aria-valuenow"), "9");
    assert.equal(await p.getByRole("list", { name: "Classificação" }).getByRole("listitem").count(), 2, "classificação de cada participante");
    assert.equal(await p.getByRole("img", { name: "Foto de Volvo FH 540" }).count(), 1, "foto do veículo do participante"); assert.match(await p.getByRole("article", { name: /Bia Reis/ }).innerText(), /Sem foto/);
    await p.getByRole("button", { name: /Viagens contadas \(2\)/ }).first().click(); const lines = await p.getByTestId("live-trip").allInnerTexts();
    assert.equal(lines.length, 2); assert.match(lines[0], /Hamburgo → Berlim/); assert.match(lines[0], /289 km/); assert.match(lines[0], /30 min/, "1ª viagem: 30 min desde o início da prova"); assert.match(lines[1], /Berlim → Praga/); assert.match(lines[1], /1 h 00 min/, "2ª: 1 h desde a anterior");
    has(await text(p), ["intervalo desde a anterior", "horário em que a viagem é concluída"], "explicação do tempo"); assert.equal(await p.getByRole("button", { name: "Cancelar desafio" }).count(), 0, "depois do início não cancela");
    await p.getByRole("button", { name: /Atualizar/ }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "syncProgress", args: ["ch2"] }); await shot(p, "16-arena-sala-ao-vivo"); await noSideScroll(p, "ao vivo"); await done(p);
  });
  await test("novo desafio: Como vence (mais viagens, corrida, faturamento) e teto de valor (botão que vira campo, com pontos e vírgula) vão no convite", async () => {
    const c = baseCtx(); let p = await page(c, "/driver/competicoes/novo"); await p.waitForTimeout(50);
    await pickInvite(p, "bia", "Bia Reis");
    has(await text(p), ["Como vence", "Mais viagens", "Corrida", "Faturamento"], "opções de formato");
    assert.equal(await p.getByRole("radio", { name: "Mais viagens" }).getAttribute("aria-checked"), "true", "mais viagens é o padrão");
    await p.getByRole("button", { name: /Mais opções/ }).click(); assert.equal(await p.getByRole("textbox", { name: "Valor mínimo por viagem" }).count(), 0, "o valor mínimo começa só como botão"); assert.equal(await p.getByRole("button", { name: "Definir valor mínimo por viagem" }).count(), 1);
    await p.getByRole("radio", { name: "Corrida" }).click(); has(await text(p), ["Corrida até (viagens)", "chegar primeiro"], "corrida"); await p.getByRole("textbox", { name: "Corrida até (viagens)" }).fill("5");
    await p.getByRole("radio", { name: "Faturamento" }).click(); assert.equal(await p.getByRole("textbox", { name: "Corrida até (viagens)" }).count(), 0, "faturamento não tem meta de viagens");
    await p.getByRole("button", { name: "Definir valor mínimo por viagem" }).click(); const field = p.getByRole("textbox", { name: "Valor mínimo por viagem" });
    await field.fill("25000"); assert.equal(await field.inputValue(), "25.000", "milhar com ponto ao digitar"); await field.fill("3500,5"); assert.equal(await field.inputValue(), "3.500,5"); await field.fill("3500"); await field.blur(); assert.equal(await field.inputValue(), "3.500,00", "ao sair completa os centavos");
    await shot(p, "10b-arena-novo-faturamento"); await noSideScroll(p, "novo faturamento");
    await p.getByRole("button", { name: "Revisar convite" }).click(); has(await text(p), ["Maior faturamento no período", "Valor mínimo por viagem", "Viagem abaixo de"], "revisão faturamento"); assert.doesNotMatch(await text(p), /Valor máximo por viagem/, "o app não pede mais teto"); assert.match(await text(p), /3\.500,00/);
    await p.getByRole("checkbox").check(); await p.getByRole("button", { name: "Enviar convite" }).click(); await p.waitForTimeout(150);
    const call = (await calls(p))[0]; assert.equal(call.name, "create"); assert.equal(call.args[0].terms.mode, "revenue"); assert.equal(call.args[0].terms.minValueCents, 350_000); assert.equal(call.args[0].terms.valueCapCents, null); assert.equal(call.args[0].terms.tripGoal, 0); await done(p);
    p = await page(baseCtx(), "/driver/competicoes/novo"); await pickInvite(p, "bia", "Bia Reis"); await p.getByRole("button", { name: /Mais opções/ }).click();
    await p.getByRole("button", { name: "Definir valor mínimo por viagem" }).click(); await p.getByRole("button", { name: "Remover valor mínimo" }).click(); assert.equal(await p.getByRole("button", { name: "Definir valor mínimo por viagem" }).count(), 1, "remover volta ao botão");
    await p.getByRole("radio", { name: "Corrida" }).click(); await p.getByRole("button", { name: "Revisar convite" }).click(); await p.getByRole("checkbox").check(); await p.getByRole("button", { name: "Enviar convite" }).click(); await p.waitForTimeout(150);
    const race = (await calls(p))[0]; assert.deepEqual([race.args[0].terms.mode, race.args[0].terms.tripGoal, race.args[0].terms.minValueCents], ["race", 5, null]); await done(p);
  });
  await test("convite: lista de motoristas (foto, nome e empresa abaixo) e de empresas, com busca; Mais viagens sem meta na sala", async () => {
    const c = baseCtx(); c.directory = { ...c.directory, people: c.directory.people.map(x => x.id === "u3" ? { ...x, companyId: "A", companyName: "Cooper log Transporte e Logística" } : x) }; const p = await page(c, "/driver/competicoes/novo"); await p.waitForTimeout(80); await p.getByRole("radio", { name: "Convidar motorista" }).click();
    assert.equal(await p.getByTestId("invite-row").count(), 0, "lista só na página dedicada"); await shot(p, "10b-arena-card-adversario"); await p.getByTestId("invite-card").click(); await p.getByTestId("invite-page").waitFor(); await p.waitForTimeout(300);
    assert.equal(await p.getByRole("dialog", { name: "Escolher adversário" }).count(), 1, "página com título"); assert.equal(await p.getByTestId("invite-page").getByRole("button", { name: "Voltar" }).count(), 1, "opção de voltar");
    const rows = await p.getByTestId("invite-row").allInnerTexts(); assert.equal(rows.length, 3); assert.match(rows[0], /Bia Reis\s*Transportes Beta/, "empresa abaixo do nome"); assert.ok(await p.getByTestId("invite-row").first().locator("img, .cmp-avatar").count() >= 1, "foto (ou iniciais) em cada linha");
    await p.getByLabel("Buscar motorista").fill("transportes beta"); assert.equal(await p.getByTestId("invite-row").count(), 2, "a busca também olha o nome da empresa"); await p.getByLabel("Buscar motorista").fill("caio"); assert.equal(await p.getByTestId("invite-row").count(), 1);
    await p.getByLabel("Buscar motorista").fill("zzzz"); has(await text(p), ["Ninguém encontrado com esse nome"], "sem resultado"); await p.getByLabel("Buscar motorista").fill("");
    const caio = await p.getByTestId("invite-row").filter({ hasText: "Caio Lima" }).innerText(); assert.match(caio, /Cooper log/, "empresa com as duas primeiras palavras"); assert.doesNotMatch(caio, /Transporte e Logística/, "sem o resto do nome da empresa");
    await p.getByLabel("Buscar motorista").fill("cooper"); assert.equal(await p.getByTestId("invite-row").count(), 1, "busca pela empresa"); await p.getByLabel("Buscar motorista").fill("");
    const view = async name => { if (shots) await p.screenshot({ path: path.join(shots, `${name}.png`) }); };
    assert.equal(await p.evaluate(() => getComputedStyle(document.body).overflow), "hidden", "o fundo não rola com a página aberta");
    await view("10c-arena-lista-convite"); await noSideScroll(p, "lista de convite"); await p.evaluate(() => document.documentElement.classList.remove("dark")); await view("10c-arena-lista-convite-claro"); await p.evaluate(() => document.documentElement.classList.add("dark"));
    await p.setViewportSize({ width: 360, height: 640 }); await noSideScroll(p, "lista de convite 360×640"); await view("10c-arena-lista-convite-360x640"); await p.setViewportSize({ width: 390, height: 844 }); await p.setViewportSize({ width: 360, height: 800 }); await noSideScroll(p, "lista de convite 360"); await p.setViewportSize({ width: 390, height: 844 });
    await p.keyboard.press("Escape"); assert.equal(await p.getByTestId("invite-page").count(), 0, "Esc fecha a página"); await p.getByTestId("invite-card").click(); await p.getByRole("button", { name: "Escolher Caio Lima" }).click(); has(await text(p), ["Caio Lima", "Trocar"], "escolhido"); assert.equal(await p.getByTestId("invite-page").count(), 0, "escolher fecha a página"); await done(p);
    const a = baseCtx(); a.role = "admin"; a.user = { id: "mA", name: "Gestor A", role: "admin", roles: ["admin"] }; const q = await page(a, "/admin/competicoes/novo"); await q.getByRole("radio", { name: "Empresa" }).click(); await q.waitForTimeout(80); has(await q.getByTestId("invite-card").innerText(), ["Escolher empresa rival"], "card da empresa"); await q.getByTestId("invite-card").click(); await q.getByTestId("invite-page").waitFor(); await q.waitForTimeout(300);
    assert.ok(await q.getByTestId("invite-row").count() >= 1, "lista de empresas"); has(await q.getByRole("list", { name: "Lista de empresas" }).innerText(), ["Transportes Beta", "Logística Alfa", "Cargas refrigeradas pela serra"], "empresas na lista (nome e descrição abaixo)"); if (shots) await q.screenshot({ path: path.join(shots, "10d-arena-lista-empresas.png") }); await noSideScroll(q, "lista de empresas"); await q.getByRole("button", { name: "Escolher Logística Alfa" }).click(); assert.equal(await q.getByLabel("Representante de Logística Alfa").count(), 1, "empresa escolhida pede o representante"); await done(q);
    const trips = comp("tg1", "live", { createdBy: "u1", members: both({ u1: { response: "accepted", presenceVersion: 1, presenceAtMs: 1, vehicle: veh("vA1", "Volvo FH 540", "ABC-1D23") }, u2: { presenceVersion: 1, presenceAtMs: 1, vehicle: { ...veh("vB1", "Scania R", ""), companyId: "B" } } }), terms: terms({ tripGoal: 0 }) });
    const { p: room, t } = await detail("tg1", { competitions: { tg1: trips }, progress: { tg1: { members: { u1: { valid: 4, awaiting: 0, lastTripAtMs: NOW - H, updatedAtMs: NOW - 600000, valueCents: 0, times: [], trips: [] }, u2: { valid: 2, awaiting: 0, lastTripAtMs: NOW - 2 * H, updatedAtMs: NOW - 900000, valueCents: 0, times: [], trips: [] } }, updatedAtMs: NOW - 600000 } } });
    has(t, ["Classificação · Mais viagens", "Seu percurso", "4 viagens válidas"], "mais viagens"); assert.doesNotMatch(t, /\b4 de 0\b|4\/0|\/0\b/, "sem meta, sem x/0"); assert.doesNotMatch(await room.getByRole("list", { name: "Classificação" }).innerText(), /\//, "placar sem /meta"); await shot(room, "16d-arena-sala-mais-viagens"); await noSideScroll(room, "mais viagens"); await done(room);
  });
  await test("sala: Faturamento mostra o TOTAL de cada participante (sem valor de cada viagem); Corrida mostra x/N e quem chegou", async () => {
    const members = both({ u1: { response: "accepted", presenceVersion: 1, presenceAtMs: 1, vehicle: veh("vA1", "Volvo FH 540", "ABC-1D23") }, u2: { presenceVersion: 1, presenceAtMs: 1, vehicle: { ...veh("vB1", "Scania R", ""), companyId: "B" } } });
    const trips = [{ tripId: "t1", atMs: NOW - 90 * 60_000, origin: "Hamburgo", destination: "Berlim", vehicleName: "Volvo FH 540", plate: "ABC-1D23" }];
    const rev = comp("rv1", "live", { createdBy: "u1", members, terms: terms({ mode: "revenue", tripGoal: 0, minValueCents: 350_000, valueCapCents: 900_000 }) });
    const progress = { members: { u1: { valid: 3, awaiting: 0, lastTripAtMs: NOW - H, updatedAtMs: NOW - 600000, valueCents: 180_050, times: [], trips }, u2: { valid: 6, awaiting: 0, lastTripAtMs: NOW - 2 * H, updatedAtMs: NOW - 900000, valueCents: 90_000, times: [], trips: [] } }, updatedAtMs: NOW - 600000 };
    let { p, t } = await detail("rv1", { competitions: { rv1: rev }, progress: { rv1: progress } });
    has(t, ["Classificação · Faturamento", "Seu percurso", "1.800,50", "900,00", "3 viagens válidas", "Critério de vitória", "Valor mínimo por viagem", "3.500,00", "Valor máximo por viagem", "9.000,00", "Vence quem faturar mais"], "faturamento"); has(await p.getByTestId("validation-rules").innerText(), ["Valor por viagem", "Viagem abaixo de", "Viagem acima de"], "regras com os limites de valor");
    const order = await p.getByRole("list", { name: "Classificação" }).getByRole("listitem").allInnerTexts(); assert.match(order[0], /Ana Souza/); assert.match(order[1], /Bia Reis/);
    assert.equal(await p.getByRole("textbox", { name: /Meta/ }).count(), 0); assert.doesNotMatch(t, /\b9 de 0\b|3 de 0/, "sem meta de viagens no faturamento");
    await p.getByRole("button", { name: /Viagens contadas \(1\)/ }).first().click(); const lines = await p.getByTestId("live-trip").allInnerTexts(); assert.doesNotMatch(lines.join(" "), /\d+,\d{2}/, "o valor de cada viagem não aparece");
    await shot(p, "16b-arena-sala-faturamento"); await noSideScroll(p, "faturamento"); await done(p);
    const race = comp("rc1", "live", { createdBy: "u1", members, terms: terms({ mode: "race", tripGoal: 3 }) });
    const raceProgress = { members: { u1: { valid: 3, awaiting: 0, lastTripAtMs: NOW - H, updatedAtMs: NOW - 600000, valueCents: 0, times: [NOW - 3 * H, NOW - 2 * H, NOW - H], trips: [] }, u2: { valid: 2, awaiting: 0, lastTripAtMs: NOW - 2 * H, updatedAtMs: NOW - 900000, valueCents: 0, times: [NOW - 4 * H, NOW - 2 * H], trips: [] } }, updatedAtMs: NOW - 600000 };
    ({ p, t } = await detail("rc1", { competitions: { rc1: race }, progress: { rc1: raceProgress } }));
    has(t, ["Classificação · Corrida", "Chegou", "3/3", "2/3", "Corrida até"], "corrida"); assert.equal(await p.getByTestId("race-finish").count(), 1, "só quem completou chegou");
    const score = await p.getByTestId("live-score").allInnerTexts(); assert.deepEqual(score.map(x => x.replace(/\s/g, "")), ["3/3", "2/3"]); await shot(p, "16c-arena-sala-corrida"); await noSideScroll(p, "corrida"); await done(p);
  });
  await test("sala: resultado preliminar com contestação (24 h) e, depois, homologado", async () => {
    const pre = comp("ch4", "preliminary", { createdBy: "u1", result: result(), resultByUid: { u1: "win", u2: "loss" }, members: both({ u1: { response: "accepted" }, u2: {} }) });
    const progress = { members: { u1: { valid: 9, awaiting: 0, lastTripAtMs: 0, updatedAtMs: NOW - H }, u2: { valid: 7, awaiting: 0, lastTripAtMs: 0, updatedAtMs: NOW - H } }, updatedAtMs: NOW - H };
    let { p, t } = await detail("ch4", { competitions: { ch4: pre }, progress: { ch4: progress } });
    has(t, ["Resultado preliminar", "Vencedor: Ana Souza", "Seu resultado: Vitória", "Você pode contestar até", "24 horas", "Contestar resultado"], "resultado");
    assert.equal(await p.getByRole("button", { name: /Homologar/ }).count(), 0, "quem não é da organização não homologa");
    await p.getByRole("button", { name: "Contestar resultado" }).click(); await p.getByText("Motivo (mínimo 10 caracteres)").waitFor(); assert.equal(await p.getByRole("button", { name: "Enviar contestação" }).isDisabled(), true);
    await p.getByLabel(/Motivo/).fill("Faltou contar uma viagem minha"); await p.getByRole("button", { name: "Enviar contestação" }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "contest", args: ["ch4", "Faltou contar uma viagem minha"] });
    await shot(p, "17-arena-sala-resultado"); await done(p);
    ({ p, t } = await detail("ch4", { competitions: { ch4: { ...pre, status: "completed", result: { ...result({ status: "final" }), homologatedBy: "org", homologatedAtMs: NOW } } }, progress: { ch4: progress } }));
    has(t, ["Resultado final (homologado)", "Resultado homologado em", "Concluído"], "homologado"); await shot(p, "18-arena-sala-homologada"); await done(p);
  });
  await test("sala: empate aparece como empate; empresas exigem autorização do gestor (botões só para o gestor)", async () => {
    const tie = result({ tie: true, winnerIds: [], standing: standing.map(s => ({ ...s, valid: 8, position: 1, outcome: "draw" })) });
    const tc = comp("ch6", "preliminary", { result: tie, resultByUid: { u1: "draw" }, members: both({ u1: { response: "accepted" } }) });
    let { p, t } = await detail("ch6", { competitions: { ch6: tc }, progress: { ch6: { members: { u1: { valid: 8 }, u2: { valid: 8 } } } } }); has(t, ["Empate na liderança: registrado como empate", "Seu resultado: Empate"], "empate"); await done(p);
    const cc = comp("ch7", "invited", { modality: "companies", title: "Empresas", companyIds: ["A", "B"], companyAuth: { A: { status: "authorized", byUid: "m", atMs: NOW, version: 1 } }, members: both({ u1: { response: "accepted", acceptedVersion: 1, representative: true }, u2: { representative: true } }) });
    ({ p, t } = await detail("ch7", { competitions: { ch7: cc }, role: "admin", companyId: "B" }, "/admin/competicoes/ch7")); has(t, ["Autorize ou recuse a representação da sua empresa", "gestor autorizou", "gestor ainda não autorizou"], "empresas");
    await p.getByRole("button", { name: "Autorizar" }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "authorize", args: ["ch7", "B", "authorize"] }); await shot(p, "19-arena-sala-empresas"); await done(p);
  });
  await test("sala: evento — Inscrever-se abre a confirmação da vaga (taxa reserva passe; patrocinado sem passe), vagas e prêmio; sair do evento", async () => {
    let { p, t } = await detail("ev1", { competitions: { ev1: ev("ev1", "fee", "invited") } });
    has(t.replace(/ /g, " "), ["Evento oficial", "Inscrições abertas", "2 de 5", "Com taxa pelo serviço", "R$ 15,00", "não há premiação em dinheiro", "Inscrever-se (2/5)", "Como vencer", "Regras de validação"], "evento");
    await p.getByRole("button", { name: /Inscrever-se/ }).click(); await p.getByText("Confirme sua vaga").waitFor(); const sheet = await p.locator(".nvu-voice-sheet").innerText(); has(sheet, ["Circuito da Serra", "1 passe reservado", "Li o regulamento"], "confirmação");
    assert.equal(await p.getByRole("button", { name: "Confirmar inscrição" }).isDisabled(), true); await p.locator(".nvu-voice-sheet input[type=checkbox]").check(); await shot(p, "20-arena-evento-confirmar");
    await p.getByRole("button", { name: "Confirmar inscrição" }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "join", args: ["ev1"] }); await done(p);
    ({ p, t } = await detail("ev1", { competitions: { ev1: ev("ev1", "sponsored", "invited") } }));
    has(t.replace(/ /g, " "), ["Gratuito patrocinado", "Prêmio total", "R$ 1.000,00", "Patrocinador X", "1º 60% · 2º 30% · 3º 10%"], "patrocinado"); await p.getByRole("button", { name: /Inscrever-se/ }).click(); assert.match(await p.locator(".nvu-voice-sheet").innerText(), /Gratuita/); await shot(p, "21-arena-evento-patrocinado"); await done(p);
    ({ p, t } = await detail("ev1", { competitions: { ev1: ev("ev1", "sponsored", "invited", { members: { u1: m("u1", "Ana Souza", "A", "DC Transportes"), u3: m("u3", "Caio Lima", "A", "DC Transportes") }, participantIds: ["u1", "u3"] }) } }));
    assert.match(t, /Você está dentro/i); await p.getByRole("button", { name: "Sair do evento" }).click(); await p.waitForTimeout(100); assert.deepEqual((await calls(p))[0], { name: "leave", args: ["ev1"] }); await done(p);
  });
  await test("passe de quem aceita: sem passe o convite leva a Obter passe (nada é enviado, o convite continua); com passe, aceitar usa 1 passe; os textos não dizem mais que convidado não paga", async () => {
    const none = baseCtx(); none.passes = []; none.competitions = { ch1: comp("ch1", "invited") };
    const p = await page(none, "/driver/competicoes/ch1");
    has(await text(p), ["Para aceitar você precisa de 1 passe", "este convite continua esperando por você"], "aviso sem passe");
    assert.equal(await p.getByRole("button", { name: "Aceitar", exact: true }).count(), 0, "sem passe não há Aceitar direto");
    await p.getByRole("button", { name: "Obter passe e aceitar" }).click(); await p.getByTestId("pass-checkout").waitFor();
    has(await inner(p.getByTestId("pass-checkout")), ["1 passe vale 1 desafio. Quem cria e quem aceita usam um passe."], "texto do passe sem contradição"); assert.doesNotMatch(await text(p), /Convidados? não pagam?/);
    assert.deepEqual(await calls(p), [], "abrir o passe não envia nada"); await shot(p, "22b-convite-sem-passe"); await p.keyboard.press("Escape"); await p.waitForTimeout(200);
    has(await text(p), ["Recusar"], "o convite continua na tela"); await done(p);
    const withPass = baseCtx(); withPass.competitions = { ch1: comp("ch1", "invited") };
    const q = await page(withPass, "/driver/competicoes/ch1"); has(await text(q), ["Aceitar usa 1 passe seu (você tem 2)"], "aviso com passe"); await shot(q, "22c-convite-com-passe");
    await q.getByRole("button", { name: "Aceitar", exact: true }).click(); await q.waitForTimeout(100); assert.deepEqual((await calls(q))[0], { name: "respond", args: ["ch1", "accept", undefined, undefined, "p1"] }); await done(q);
    const pix = baseCtx(); pix.passes = []; pix.competitions = { ch1: comp("ch1", "invited") };
    pix.openOrders = [{ id: "po_5", ownerId: "u1", quantity: 1, totalCents: 1500, unitCents: 1500, status: "pending", environment: "live", provider: "pix", buyerDeclaredAtMs: NOW, createdAtMs: NOW - 60_000, pix: { code: "x", reference: "NVU55556666", holder: "NVU Tecnologia", keyMasked: "x" } }];
    const r = await page(pix, "/driver/competicoes/ch1"); has(await text(r), ["Seu Pix do passe está em conferência pela NVU"], "Pix em conferência no convite"); await r.getByRole("button", { name: "Ver o pagamento do passe" }).waitFor(); await done(r);
  });
  await test("sem conexão: aviso claro e a ação NÃO é enviada", async () => {
    const c = baseCtx(); c.competitions = { ch1: comp("ch1", "invited") };
    const p = await page(c, "/driver/competicoes/ch1"); await p.context().setOffline(true); await p.evaluate(() => Object.defineProperty(navigator, "onLine", { value: false, configurable: true })); await p.evaluate(() => window.dispatchEvent(new Event("offline")));
    await p.getByRole("button", { name: "Aceitar", exact: true }).click(); await p.waitForTimeout(150);
    assert.match(await text(p), /Sem conexão|dados salvos no aparelho/); assert.deepEqual(await calls(p), [], "nada é enviado sem conexão"); await shot(p, "22-arena-sem-conexao"); await done(p);
  });
  await test("tema claro: a Arena usa o claro neutro; sobre a foto, painel de vidro claro com texto escuro e botão grafite", async () => {
    const c = hubCtx(); const p = await page(c, "/driver/competicoes"); await p.evaluate(() => document.documentElement.classList.remove("dark")); await p.waitForTimeout(200);
    // o botão da foto tem transição de .2 s no fundo: espera assentar (sob carga, 200 ms fixos liam o meio da transição)
    await p.waitForFunction(() => getComputedStyle(document.querySelector(".arena-cine-next")).backgroundColor === "rgba(255, 255, 255, 0.66)", null, { timeout: 4000 }).catch(() => {});
    assert.equal(await p.evaluate(() => document.documentElement.style.getPropertyValue("--nvu-page")), "#f4f4f4"); const bg = await p.locator(".arena").evaluate(el => getComputedStyle(el).backgroundColor); assert.equal(bg, "rgb(244, 244, 244)");
    const panelLook = await p.locator(".arena-cine-next").evaluate(el => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]); assert.deepEqual(panelLook, ["rgba(255, 255, 255, 0.66)", "rgb(23, 23, 23)"], "painel do destaque no claro: vidro claro e texto escuro");
    const light = await p.evaluate(() => { const t = document.querySelector(".arena-cine-title"); return [getComputedStyle(document.querySelector(".arena-cine-next")).backgroundImage, getComputedStyle(t).color, getComputedStyle(t.querySelector("svg")).color]; });
    assert.deepEqual(light, ["none", "rgb(23, 23, 23)", "rgb(23, 23, 23)"], "no claro: painel sem efeito colorido; título e ícone no preto da Arena");
    const btn = await p.locator(".arena-cine .arena-btn").evaluate(el => { const cs = getComputedStyle(el); return [cs.color, cs.backgroundImage]; }); assert.equal(btn[0], "rgb(255, 255, 255)"); assert.match(btn[1], /rgb\(43, 46, 49\)/, "botão grafite no claro"); await shot(p, "23-arena-inicio-claro"); await noSideScroll(p, "claro"); await done(p);
  });
  // ───── Seções, convite com Modo PRO, cartaz e sala pública do evento ─────
  const SVG = "data:image/svg+xml;utf8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='300' height='400'><rect width='300' height='400' fill='#153c45'/><circle cx='150' cy='170' r='70' fill='#24cfde'/></svg>");
  await test("seções: Garagem (foto por veículo), Destaques, Passe e Pagamento abrem a partir do Início; Transporte e Veículo seguem acessíveis só por endereço", async () => {
    const c = hubCtx(); c.garagePhotos = { vA1: SVG };
    c.events = [...c.events, ev("ev5", "fee", "live", { title: "Maratona Noturna", terms: terms({ startsAtMs: NOW - 2 * H, endsAtMs: NOW + 6 * H }) }), ev("ev6", "fee", "completed", { title: "Copa da Serra", endedAtMs: NOW - 5 * 86_400_000, terms: terms({ startsAtMs: NOW - 6 * 86_400_000, endsAtMs: NOW - 5 * 86_400_000 }),
      result: { ...result({ status: "final" }), standing: [{ id: "u3", kind: "driver", label: "Caio Lima", valid: 12, position: 1, outcome: "win" }, { id: "u4", kind: "driver", label: "Davi Melo", valid: 9, position: 2, outcome: "loss" }] } })];
    const p = await page(c, "/driver/competicoes"); const open = async name => { await p.locator(`[data-section=${name}]`).click(); await p.waitForTimeout(300); }, back = async () => { await p.getByRole("button", { name: "Voltar" }).click(); await p.waitForTimeout(150); };
    await open("garagem"); let t = await text(p); assert.doesNotMatch(t, /ABC-1D23|P-12|pintura|Placa|Sem placa/i, "Garagem: sem placa e pintura abaixo do nome"); has(t, ["Garagem", "2 de 3 favoritos", "Volvo FH 540", "Scania R450", "Adicionar foto do veículo", "Escolher veículos favoritos", "1 favorito saiu da frota"], "garagem");
    assert.doesNotMatch(t, /Em destaque|Veículos na frota|DAF XF/, "só os favoritos aparecem; o resto da frota fica de fora");
    assert.equal(await p.getByTestId("garage-vehicle").count(), 2, "só os 2 favoritos disponíveis"); assert.equal(await p.getByRole("img", { name: "Foto de Volvo FH 540" }).count(), 1, "a foto já salva aparece");
    assert.equal(await p.getByRole("button", { name: "Substituir foto do veículo" }).count(), 1, "a foto salva é o botão de trocar (formato do trabalho atual)"); assert.equal(await p.getByRole("button", { name: "Adicionar foto do veículo" }).count(), 1);
    const card = await p.getByTestId("garage-vehicle").first().evaluate(el => ({ cls: el.className, radius: getComputedStyle(el.querySelector(".arena-vc-photo")).borderRadius, pad: getComputedStyle(el).paddingLeft, ratio: (() => { const b = el.querySelector(".arena-vc-photo").getBoundingClientRect(); return Math.round((b.width / b.height) * 10) / 10; })() })); assert.match(card.cls, /arena-vc/); assert.equal(card.radius, "12px", "foto com cantos arredondados dentro do cartão, como no trabalho atual"); assert.equal(card.pad, "14px"); assert.equal(card.ratio, 2.3, "proporção da foto do trabalho atual");
    await p.getByLabel("Foto de Scania R450").setInputFiles({ name: "scania.jpg", mimeType: "image/jpeg", buffer: Buffer.from("foto") }); await p.waitForTimeout(150);
    const saved = (await calls(p)).find(x => x.name === "savePhoto"); assert.deepEqual([saved.args[0], saved.args[2]], ["vX", "scania.jpg"], "a foto é salva para o veículo escolhido");
    await shot(p, "24-arena-garagem"); await noSideScroll(p, "garagem");
    // 1.0.673: a folha "Sua Garagem" segue o visual Rota (grafite, sem azul-marinho) e a categoria marcada vira placa sólida
    await p.getByRole("button", { name: "Trocar favoritos" }).click(); const fav = p.locator(".nvu-voice-sheet.rt-sheet"); await fav.waitFor(); await p.waitForTimeout(450);
    for (const theme of ["dark", "light"]) {
      if (theme === "light") { await p.evaluate(() => document.documentElement.classList.remove("dark")); await p.waitForTimeout(150); }
      const look = await fav.evaluate(el => { const rgb = v => (v.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number), bg = rgb(getComputedStyle(el).backgroundColor), chip = el.querySelector('.arena-pickcats [aria-checked="true"]'), off = el.querySelector('.arena-pickcats [aria-checked="false"]');
        return { bg, title: getComputedStyle(el.querySelector("h2, .nvu-voice-sheet-title, strong")).fontFamily, chipBg: chip && getComputedStyle(chip).backgroundImage, chipInk: chip && rgb(getComputedStyle(chip).color), offBg: off && getComputedStyle(off).backgroundColor, offBd: off && rgb(getComputedStyle(off).borderTopColor), close: getComputedStyle(el.querySelector(".nvu-voice-sheet-close")).backgroundColor }; });
      assert.notEqual(look.close, "rgb(29, 51, 64)", `${theme}: botão Fechar sem o azul das folhas do assistente`);
      assert.ok(look.bg[2] - look.bg[0] <= 14, `${theme}: folha Sua Garagem sem azul (${look.bg})`);
      assert.match(String(look.chipBg), /linear-gradient/, `${theme}: categoria marcada em placa sólida`); assert.equal(look.offBg, "rgba(0, 0, 0, 0)", `${theme}: categorias não marcadas só com contorno`);
      assert.deepEqual(look.chipInk, theme === "dark" ? [17, 18, 19] : [255, 255, 255], `${theme}: texto da categoria marcada contrasta com a placa`);
      await shot(p, `24b-arena-sua-garagem-${theme}`); await noSideScroll(p, `sua garagem (${theme})`);
    }
    await p.evaluate(() => document.documentElement.classList.add("dark")); await p.keyboard.press("Escape"); await fav.waitFor({ state: "detached" }).catch(() => {}); await back();
    await open("destaques"); t = await text(p); has(t, ["Destaques", "Em rota agora", "Maratona Noturna", "Pódios recentes", "Copa da Serra", "1º", "Caio Lima", "12 viagens", "Davi Melo"], "destaques"); await shot(p, "25-arena-destaques"); await noSideScroll(p, "destaques"); await back();
    await open("passe"); t = await text(p); has(t, ["Passe", "Disponíveis", "Reservados", "Usados", "Obter passe"], "passe"); assert.match(await p.locator(".arena-tile").first().innerText(), /^2\s+Disponíveis/);
    await p.getByRole("button", { name: "Obter passe" }).click(); await p.getByTestId("pass-checkout").waitFor(); await p.keyboard.press("Escape"); await p.waitForTimeout(150); assert.equal(await p.getByTestId("pass-checkout").count(), 0, "Esc fecha a compra"); await back();
    await open("pagamento"); t = await text(p); has(t, ["Pagamento", "Prêmios", "Ambiente de testes", "Disponível para saque", "Pendente (aguarda homologação)", "Em pagamento", "Pago", "Solicitar pagamento da semana", "Extrato", "Passe de organização", "Obter passe", "Valores simulados"], "pagamento");
    assert.equal((t.match(/Ambiente de testes/g) || []).length, 1, "o ambiente de testes é indicado uma vez só (selo), sem banner repetido"); assert.doesNotMatch(t, /Só contam viagens registradas pelo Modo PRO/, "sem aviso do Modo PRO repetido aqui");
    const wallet = await p.getByTestId("wallet").boundingBox(), saldo = await p.getByTestId("wallet").locator("b").evaluate(el => parseFloat(getComputedStyle(el).fontSize)), request = await p.getByRole("button", { name: /Solicitar pagamento da semana/ }).boundingBox(), row = await p.getByTestId("pass-row").boundingBox();
    assert.ok(saldo >= 34, `saldo em destaque (${saldo}px)`); assert.ok(wallet.y < request.y && request.y < row.y, "ordem: saldo → ação → passes"); assert.ok(request.height >= 48 && request.height <= 52 && request.width > 300, "ação principal única em largura total");
    const pageH = await p.evaluate(() => document.documentElement.scrollHeight); assert.ok(pageH < 1060, `página mais curta e direta (antes ~1180 px): ${pageH}px`);
    assert.equal(await p.getByRole("button", { name: "Obter passe" }).isVisible(), true); await p.getByRole("button", { name: "Obter passe" }).click(); await p.getByTestId("pass-checkout").waitFor(); await p.keyboard.press("Escape");
    // saldo abaixo do mínimo: o botão fica desligado e o MOTIVO aparece escrito
    const poor = hubCtx(); poor.wallet = [{ id: "w1", competitionId: "x", amountCents: 1500, state: "available", payoutId: null }]; const pq = await page(poor, "/driver/competicoes?v=pagamento"); await pq.waitForTimeout(150);
    assert.equal(await pq.getByRole("button", { name: /Solicitar pagamento da semana/ }).isDisabled(), true); has(await text(pq), ["R$ 15,00", "Saldo disponível abaixo do mínimo", "R$ 20,00"], "motivo do botão desligado"); await shot(pq, "28b-arena-pagamento-abaixo-do-minimo"); await done(pq); await shot(p, "28-arena-pagamento"); await noSideScroll(p, "pagamento"); await done(p);
    // as telas Transporte e Veículo continuam existindo (nenhuma funcionalidade removida): só o botão saiu do início
    const q = await page(c, "/driver/competicoes?v=transporte"); await q.waitForTimeout(200); has(await text(q), ["Transporte", "Carga", "Alimentos", "Reboque", "Modo PRO"], "transporte por endereço"); await done(q);
    const r = await page(c, "/driver/competicoes?v=veiculo"); await r.waitForTimeout(200); has(await text(r), ["Veículo", "Permitido", "Volvo FH 540"], "veículo por endereço"); await done(r);
  });
  await test("novo desafio: sem aviso do Modo PRO e dos convites, veículos de quem foi escolhido e a recusa do servidor", async () => {
    const c = baseCtx(); c.profiles = { "driver:u1": garageProfile(), "driver:u2": { success: true, kind: "driver", id: "u2", name: "Bia Reis", photoURL: "", description: "", companyId: "B", companyName: "Transportes Beta", debut: true, stats: null, recent: [], favorites: [{ vehicleId: "vA1", available: true, name: "Volvo FH 540", plate: "ABC-1D23", paintCode: "", status: "available", companyId: "B", companyName: "Transportes Beta", simulatorId: "sim1", photoOwnerId: "u2" }] } };
    const p = await page(c, "/driver/competicoes/novo"); await p.waitForTimeout(50);
    assert.equal(await p.getByTestId("pro-mode-rule").count(), 0, "aviso do Modo PRO e dos convites fora desta página");
    await pickInvite(p, "bia", "Bia Reis"); await p.waitForTimeout(300);
    const vehicles = p.getByTestId("opponent-vehicles"); has(await vehicles.innerText(), ["Veículos de Bia", "Volvo FH 540"], "veículos do adversário"); assert.doesNotMatch(await vehicles.innerText(), /ABC-1D23|Placa/, "mesmo cartão da Garagem: sem placa abaixo do nome"); assert.equal(await vehicles.getByRole("img", { name: "Foto de Volvo FH 540" }).count(), 1, "foto do veículo do adversário");
    await shot(p, "29-arena-novo-veiculos-adversario"); await noSideScroll(p, "veículos do adversário");
    await p.getByRole("button", { name: "Revisar convite" }).click(); has(await text(p), ["1 motorista", "limite de 5 a cada 30 min", "Só contam viagens do Modo PRO"], "revisão com a regra"); assert.doesNotMatch(await text(p), /Registro das viagens|Somente Modo PRO|Passe de organização|Modalidade/, "revisão do convite enxuta");
    c.createError = { code: "resource-exhausted", message: "functions/resource-exhausted: INVITE_LIMIT: Você já convidou 5 motoristas nos últimos 30 minutos (o limite é 5). Tente de novo em 20 min." };
    await p.evaluate(e => { window.__ctx.createError = e; }, c.createError); await p.getByRole("checkbox").check(); await p.getByRole("button", { name: "Enviar convite" }).click(); await p.waitForTimeout(200);
    const t = await text(p); has(t, ["Você já convidou 5 motoristas nos últimos 30 minutos", "Tente de novo em 20 min"], "recusa por excesso de convites"); assert.doesNotMatch(t, /INVITE_LIMIT/, "sem código técnico na tela"); assert.match(await p.evaluate(() => window.__path), /^\/driver\/competicoes\/novo$/, "continua na revisão");
    await shot(p, "30-arena-limite-convites"); await done(p);
  });
  await test("evento com cartaz: o cartaz abre a página, vira a capa nas listas e quem não participa acompanha o evento ao vivo", async () => {
    const poster = ev("ev1", "fee", "invited"); poster.event.posterUrl = SVG;
    let { p, t } = await detail("ev1", { competitions: { ev1: poster } }); assert.equal(await p.getByRole("img", { name: "Cartaz do evento Circuito da Serra" }).count(), 1, "cartaz inteiro no topo"); has(t, ["Circuito da Serra", "Começa em", "Saída", "Chegada"], "evento"); assert.doesNotMatch(t, /Registro das viagens|Somente Modo PRO/, "sem a linha do Modo PRO"); await shot(p, "31-arena-evento-cartaz"); await noSideScroll(p, "evento com cartaz"); await done(p);
    const c = hubCtx(); c.events = [poster, ...c.events.slice(1)]; p = await page(c, "/driver/competicoes"); await tab(p, "Eventos");
    assert.equal(await p.locator(".arena-thumb img").first().getAttribute("src"), SVG, "o cartaz é a miniatura do evento"); await done(p);
    const live = ev("ev7", "fee", "live", { title: "Maratona Noturna", terms: terms({ startsAtMs: NOW - 2 * H, endsAtMs: NOW + 6 * H }), members: { u3: m("u3", "Caio Lima", "A", "DC Transportes", { presenceVersion: 1, presenceAtMs: 1, vehicle: veh("vA1", "Volvo FH 540", "ABC-1D23") }), u4: m("u4", "Davi Melo", "B", "Transportes Beta") } });
    const progress = { members: { u3: { valid: 5, awaiting: 0, lastTripAtMs: NOW - H, updatedAtMs: NOW - 60000, trips: [{ tripId: "x1", atMs: NOW - H, origin: "Lyon", destination: "Milão", km: 440, vehicleName: "Volvo FH 540", plate: "ABC-1D23" }] }, u4: { valid: 3, awaiting: 0, lastTripAtMs: NOW - 2 * H, updatedAtMs: NOW - 60000, trips: [] } }, updatedAtMs: NOW - 60000 };
    ({ p, t } = await detail("ev7", { competitions: { ev7: live }, progress: { ev7: progress } })); has(t, ["Ao vivo", "Tempo restante", "Classificação", "Caio Lima", "Davi Melo", "5/12", "3/12", "Viagens contadas (1)"], "evento ao vivo para quem não participa");
    assert.equal(await p.getByRole("button", { name: /Atualizar/ }).count(), 0, "só quem participa atualiza a contagem"); assert.equal(await p.getByRole("button", { name: /Inscrever-se/ }).count(), 0, "evento em andamento não aceita inscrição"); await shot(p, "32-arena-evento-ao-vivo-publico"); await noSideScroll(p, "evento ao vivo"); await done(p);
  });
  await test("favoritos: escolher até 3 veículos — linhas com marca de seleção, contador, limite explicado e botão de salvar visível", async () => {
    const c = hubCtx(); c.profiles["driver:u1"].favorites = []; c.vehicles = [...c.vehicles, { id: "vA4", companyId: "A", name: "Iveco S-Way", plate: "---", status: "available" }, { id: "vA5", companyId: "A", name: "Mercedes Axor", plate: "MER-0001", status: "available" }];
    const p = await page(c, "/driver/competicoes?v=garagem"); await p.waitForTimeout(250); await p.getByRole("button", { name: "Escolher veículos favoritos" }).click(); await p.getByText("Escolha até 3 veículos da frota e a categoria de cada um").waitFor();
    const rows = p.getByRole("checkbox"); assert.equal(await rows.count(), 4, "frota sem o veículo em manutenção"); has(await text(p), ["0 de 3", "selecionados", "Salvar sem favoritos"], "sheet"); assert.doesNotMatch(await text(p), /Sem placa|MER-0001|\bDAF\b/, "sem placa nas linhas"); assert.equal(await p.getByRole("radio").count(), 0, "a categoria só aparece nos veículos marcados");
    for (const name of ["Volvo FH 540", "Scania R450", "Iveco S-Way"]) await p.getByRole("checkbox", { name: new RegExp(name) }).click();
    has(await text(p), ["3 de 3", "Salvar 3 favoritos"], "três marcados"); assert.equal(await p.getByRole("checkbox", { checked: true }).count(), 3); assert.equal(await p.getByRole("radiogroup", { name: /Categoria de/ }).count(), 3, "cada veículo marcado escolhe a sua categoria"); assert.equal(await p.locator('[role="radiogroup"][aria-label^="Categoria de"] [aria-checked="true"]').count(), 0, "nenhuma categoria vem pré-selecionada");
    assert.equal(await p.getByRole("button", { name: /Salvar 3 favoritos/ }).isDisabled(), true, "sem escolher a categoria não salva"); assert.equal(await p.getByTestId("pick-cat-missing").count(), 3); has(await text(p), ["Toque em Truck, Carreta ou Ônibus"], "pede a categoria");
    await p.getByRole("checkbox", { name: /Mercedes Axor/ }).click(); has(await text(p), ["Você já escolheu 3"], "limite explicado"); assert.equal(await p.getByRole("checkbox", { checked: true }).count(), 3);
    for (const name of ["Volvo FH 540", "Scania R450", "Iveco S-Way"]) await p.getByRole("radiogroup", { name: `Categoria de ${name}` }).getByRole("radio", { name: "Truck" }).click();
    assert.equal(await p.getByRole("button", { name: /Salvar 3 favoritos/ }).isDisabled(), false, "com as categorias escolhidas salva");
    await shot(p, "33-arena-escolher-destaques"); const btn = await p.getByRole("button", { name: /Salvar 3 favoritos/ }).evaluate(el => { const s = getComputedStyle(el); return [s.backgroundColor, s.color]; }); assert.notEqual(btn[0], btn[1], "botão legível");
    await p.getByRole("checkbox", { name: /Iveco/ }).click(); await p.getByRole("checkbox", { name: /Mercedes Axor/ }).click();
    assert.equal(await p.getByRole("button", { name: /Salvar 3 favoritos/ }).isDisabled(), true, "o veículo novo também pede a categoria");
    await p.getByRole("radiogroup", { name: "Categoria de Mercedes Axor" }).getByRole("radio", { name: "Carreta" }).click(); await p.getByRole("button", { name: /Salvar 3 favoritos/ }).click(); await p.waitForTimeout(150);
    assert.deepEqual((await calls(p))[0], { name: "setFavorites", args: ["driver", ["vA1", "vA2", "vA5"], undefined, { vA1: "truck", vA2: "truck", vA5: "carreta" }] }); await done(p);
  });
  await test("voltar (Android e interface): páginas internas da Arena voltam para a tela anterior DENTRO da Arena; só o Início devolve ao painel", async () => {
    const c = hubCtx(); const p = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true }); const errors = []; p.on("pageerror", e => errors.push(e.message));
    await p.addInitScript(({ c }) => { window.__ctx = c; window.__calls = []; }, { c }); await p.goto(`http://127.0.0.1:${port}/driver/painel?router=browser`); await p.getByText("Painel do motorista").waitFor();
    const where = () => p.evaluate(() => location.pathname + location.search), home = async () => { assert.equal(await p.getByRole("heading", { name: "Arena NVU", level: 1 }).count(), 1, `no Início da Arena (${await where()})`); };
    const nativeBack = async () => { await p.evaluate(() => window.__nativeBack()); await p.waitForTimeout(300); };
    await p.getByRole("button", { name: "Abrir Arena" }).click(); await p.waitForTimeout(400); await home();
    // abas: Eventos → Desafios → Perfil e o voltar do Android volta ao Início (antes ia ao painel)
    await tab(p, "Eventos"); await tab(p, "Desafios"); await tab(p, "Perfil"); assert.match(await where(), /v=perfil/);
    await nativeBack(); await home(); assert.equal(await p.getByText("Painel do motorista").count(), 0, "não sai da Arena");
    // seção (Garagem) → voltar do Android → Início; botão Voltar da interface → Início
    await p.locator("[data-section=garagem]").click(); await p.waitForTimeout(300); assert.match(await where(), /v=garagem/); await nativeBack(); await home();
    await p.locator("[data-section=passe]").click(); await p.waitForTimeout(300); await p.getByRole("button", { name: "Voltar" }).click(); await p.waitForTimeout(300); await home();
    // Desafios → sala → voltar → Desafios → voltar → Início
    await tab(p, "Desafios"); await p.getByRole("radio", { name: /Ativos/ }).click(); await p.getByRole("button", { name: "Acompanhar" }).first().click(); await p.waitForTimeout(400); assert.match(await where(), /\/driver\/competicoes\/ch2/);
    await nativeBack(); assert.match(await where(), /v=desafios/, "da sala volta para Desafios"); await nativeBack(); await home();
    // Perfil → histórico → voltar (Android) → Perfil → aba Início → Início (sem empilhar) → voltar do Android → painel
    await tab(p, "Perfil"); await p.getByRole("button", { name: "Abrir histórico" }).click(); await p.waitForTimeout(300); assert.match(await where(), /v=historico/);
    await nativeBack(); assert.match(await where(), /v=perfil/, "do histórico volta ao Perfil"); await tab(p, "Início"); await home();
    // sala aberta do Início: botão Voltar da interface volta ao Início
    await p.getByRole("button", { name: "Acompanhar" }).click(); await p.waitForTimeout(400); await p.getByRole("button", { name: "Voltar" }).click(); await p.waitForTimeout(300); await home();
    await nativeBack(); await p.getByText("Painel do motorista").waitFor({ timeout: 3000 }); assert.match(await where(), /^\/driver\/painel/, "do Início, o voltar sai da Arena para o painel (comportamento esperado)");
    const length = await p.evaluate(() => history.length); assert.ok(length <= 12, `histórico sem crescer à toa (${length} entradas)`);
    assert.deepEqual(errors, []); await p.close();
  });
  await test("voltar: sala → volta para a aba/seção de onde veio; seção → Início; perfil/garagem/ficha voltam um passo", async () => {
    const c = hubCtx(); const p = await page(c, "/driver/competicoes"); const back = async () => { await p.getByRole("button", { name: "Voltar" }).click(); await p.waitForTimeout(200); };
    await tab(p, "Desafios"); await p.getByRole("radio", { name: /Ativos/ }).click(); await p.getByRole("button", { name: "Acompanhar" }).first().click(); await p.waitForTimeout(250); assert.match(await p.evaluate(() => window.__path), /competicoes\/ch2/);
    await back(); assert.match(await p.evaluate(() => window.__path), /competicoes\?v=desafios/, "voltou para Desafios, não para o Início"); assert.ok((await text(p)).toLowerCase().includes("criar desafio"));
    await tab(p, "Início"); await p.locator("[data-section=garagem]").click(); await p.waitForTimeout(250); await back(); assert.ok((await text(p)).toLowerCase().includes("seções"), "da Garagem volta ao Início");
    { // a tela Transporte (agora só por endereço) mantém a volta correta: sala → Transporte → Início
      const q = await page(c, "/driver/competicoes?v=transporte"); await q.waitForTimeout(250); await q.getByRole("button", { name: /Abrir sala|Abrir evento/ }).first().click(); await q.waitForTimeout(250);
      await q.getByRole("button", { name: "Voltar" }).click(); await q.waitForTimeout(200); assert.match(await q.evaluate(() => window.__path), /v=transporte/, "da sala volta para Transporte"); await q.getByRole("button", { name: "Voltar" }).click(); await q.waitForTimeout(200); assert.ok((await text(q)).toLowerCase().includes("seções")); await q.close();
    }
    await tab(p, "Perfil"); await p.waitForTimeout(250); await p.getByRole("button", { name: "Abrir minha garagem" }).click(); await p.waitForTimeout(250); assert.ok((await text(p)).toLowerCase().includes("escolher veículos favoritos"));
    await back(); assert.ok((await text(p)).toLowerCase().includes("abrir minha garagem"), "da garagem volta ao perfil"); await done(p);
    const q = await page(c, "/driver/competicoes/ch2"); await q.getByRole("button", { name: "Voltar" }).click(); await q.waitForTimeout(200); assert.equal(await q.evaluate(() => window.__path), "/driver/competicoes", "aberta direto (aviso), volta para a Arena"); await done(q);
  });
  await test("sala: sem a seção Veículos (a foto já está na capa); a capa vai de ponta a ponta por trás do cabeçalho e mostra a foto INTEIRA (altura na proporção da foto)", async () => {
    const photo = "data:image/svg+xml;utf8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='320' height='200'><rect width='320' height='200' fill='#284b57'/></svg>");
    const ch = comp("ch1", "invited", { terms: terms({ vehicleCategory: "truck" }), members: both({ u2: { preferredVehicle: { vehicleId: "vA1", name: "Volvo FH 540", category: "truck" } }, u1: { response: "pending", acceptedVersion: 0 } }) });
    const c = baseCtx(); c.competitions = { ch1: ch }; c.remotePhotos = { vA1: photo };
    const p = await page(c, "/driver/competicoes/ch1"); await p.waitForFunction(() => document.querySelector('[data-testid="room-cover"]')?.getAttribute("data-mode") === "single", null, { timeout: 8000 });
    await p.waitForFunction(() => document.querySelector('[data-testid="room-cover"]')?.style.getPropertyValue("--vh-r") === "1.6000", null, { timeout: 4000 });
    assert.equal(await p.getByTestId("room-vehicles").count(), 0, "sem a seção Veículos"); assert.doesNotMatch(await text(p), /O veículo do adversário aparece quando/, "sem o aviso da seção removida");
    const box = await p.getByTestId("room-cover").evaluate(el => { const r = el.getBoundingClientRect(), img = el.querySelector("img").getBoundingClientRect(); return { top: r.top, left: r.left, width: r.width, height: r.height, imgH: img.height, fit: getComputedStyle(el.querySelector("img")).objectFit, vw: innerWidth }; });
    assert.ok(box.left === 0 && Math.abs(box.width - box.vw) < 1 && box.top <= 0.5, `de ponta a ponta, desde o topo (${JSON.stringify(box)})`);
    assert.ok(Math.abs(box.height - box.width / 1.6) <= 1.5, `altura na proporção da foto: a foto aparece inteira (${box.height} × ${box.width / 1.6})`);
    await shot(p, "32-arena-sala-capa-inteira"); await noSideScroll(p, "capa da sala"); await done(p);
  });
  await test("capa com as fotos dos veículos: sala aguardando adversário mostra só o de quem criou; adversário confirmado alterna as duas fotos a cada 5 s; sem foto, uma baia neutra (nunca a cena de outro veículo)", async () => {
    const photo = fill => "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='320' height='200'><rect width='320' height='200' fill='${fill}'/></svg>`);
    const remotePhotos = { vB1: photo("#c8641e"), vA2: photo("#0f6f78"), vA1: photo("#284b57") };
    const pv = (vehicleId, name, extra = {}) => ({ preferredVehicle: { vehicleId, name, category: "truck", ...extra } });
    // Bia criou (desafiante) com o Iveco cuja foto é da frota (dono u9, outro simulador); Ana aceitou com o Scania (desafio antigo: sem dono nem simulador gravados)
    const confirmed = comp("chB", "confirmed", { title: "Bia × Ana", members: both({ u2: pv("vB1", "Iveco S-Way", { photoOwnerId: "u9", simulatorId: "sim2" }), u1: { response: "accepted", acceptedVersion: 1, ...pv("vA2", "Scania R450") } }) });
    const pending = comp("chC", "invited", { title: "Bia chama Ana", members: both({ u2: pv("vB1", "Iveco S-Way", { photoOwnerId: "u9", simulatorId: "sim2" }), u1: { response: "pending", acceptedVersion: 0 } }) });
    const noPhoto = comp("chD", "confirmed", { title: "Sem fotos", members: both({ u2: pv("vZ1", "DAF XF"), u1: { response: "accepted", ...pv("vZ2", "MAN TGX") } }) });
    const half = comp("chE", "confirmed", { title: "Meia foto", members: both({ u2: pv("vB1", "Iveco S-Way"), u1: { response: "accepted", ...pv("vZ2", "MAN TGX") } }) });
    const ctx = { remotePhotos, competitions: { chB: confirmed, chC: pending, chD: noPhoto, chE: half } };
    const label = p => p.getByTestId("vehicle-cover-label").innerText().then(s => s.replace(/\s+/g, " ").trim());

    // adversário confirmado: desafiante primeiro, depois o adversário (crossfade do motor da capa do início)
    let { p } = await detail("chB", ctx); const cover = p.getByTestId("room-cover"); await cover.waitFor();
    await p.waitForFunction(() => document.querySelector('[data-testid="room-cover"]')?.getAttribute("data-mode") === "rotate");
    assert.equal(await cover.getAttribute("data-count"), "2", "as duas fotos entram na troca");
    await p.waitForFunction(() => document.querySelector('[data-testid="room-cover"] .arena-vcov-media')?.getAttribute("data-ready") === "1", null, { timeout: 4000 });
    assert.match(await label(p), /^Desafiante Iveco S-Way$/i, "começa pelo veículo de quem criou"); await shot(p, "33-arena-capa-desafiante");
    const reads = await p.evaluate(() => window.__photoReads);
    // a foto é achada por DONO + VEÍCULO; o simulador é só pista e o código canônico (o da Garagem) vem primeiro: ets2/gto, não o id do servidor
    const first = (user, vehicle) => (reads.find(r => r[0] === user && r[2] === vehicle) || [])[1]?.split("|")[0];
    assert.equal(first("u9", "vB1"), "ets2", `a foto do veículo da frota é procurada com o simulador canônico (${JSON.stringify(reads)})`);
    assert.equal(first("u1", "vA2"), "gto", "desafio antigo: o próprio participante e o simulador da prova, também em código canônico");
    await p.waitForFunction(() => /Adversário/i.test(document.querySelector('[data-testid="vehicle-cover-label"]')?.textContent || ""), null, { timeout: 7000 });
    assert.match(await label(p), /^Adversário Scania R450$/i, "5 s depois troca para o veículo do adversário");
    assert.deepEqual(await cover.locator(".rt-bars i").evaluateAll(d => d.map(i => i.getAttribute("data-on"))), ["0", "1"], "o indicador acompanha a foto");
    await p.waitForTimeout(1200); await shot(p, "33b-arena-capa-adversario"); await noSideScroll(p, "capa da sala"); await done(p); // captura depois do crossfade (1 s)

    // convite ainda pendente: só o veículo de quem criou, parado (sem troca)
    ({ p } = await detail("chC", ctx)); await p.waitForFunction(() => document.querySelector('[data-testid="room-cover"]')?.getAttribute("data-mode") === "single");
    assert.match(await label(p), /^Desafiante Iveco S-Way$/i); assert.equal(await p.locator('.rt-bars').count(), 0, "uma foto só: sem os traços de troca de foto"); await done(p);

    // ninguém publicou foto: baia neutra (sem caminhão, nunca a cena de outro veículo), com o nome de quem criou e "sem foto"
    ({ p } = await detail("chD", ctx)); await p.waitForFunction(() => document.querySelector('[data-testid="room-cover"]')?.getAttribute("data-mode") === "scene");
    assert.match(await label(p), /^Desafiante · sem foto DAF XF$/i, "sem foto nenhuma, a capa diz de quem é e que falta a foto");
    const bg = await p.locator('[data-testid="room-cover"] img').first().evaluate(img => img.getAttribute("src")); assert.match(bg, /^data:image\/webp/, "a baia neutra (webp), não a cena do Volvo (jpg)");
    await shot(p, "33c-arena-capa-sem-foto"); await done(p);

    // só um tem foto: quem não publicou aparece sobre a cena com "sem foto"
    ({ p } = await detail("chE", ctx)); await p.waitForFunction(() => document.querySelector('[data-testid="room-cover"]')?.getAttribute("data-mode") === "rotate");
    await p.waitForFunction(() => /sem foto/i.test(document.querySelector('[data-testid="vehicle-cover-label"]')?.textContent || ""), null, { timeout: 7000 });
    assert.match(await label(p), /^Adversário · sem foto MAN TGX$/i); await done(p);

    // lista de desafios (cards) e Salas abertas: 320 e 390 px sem rolagem lateral
    for (const width of [320, 390]) {
      const hub = hubCtx(); hub.remotePhotos = remotePhotos; hub.mine = [confirmed, comp("rmA", "invited", { open: true, createdBy: "u1", title: "Procurando adversário", participantIds: ["u1"], companyIds: ["A"], members: { u1: m("u1", "Ana Souza", "A", "DC Transportes", pv("vA1", "Volvo FH 540")) } })];
      const q = await page(hub, "/driver/competicoes", { width }); await tab(q, "Desafios"); await q.getByRole("radio", { name: /Agendados/ }).click(); await q.waitForTimeout(300);
      const modes = await q.getByTestId("vehicle-cover").evaluateAll(list => list.map(el => el.getAttribute("data-mode")));
      assert.ok(modes.includes("rotate") && modes.includes("single"), `card confirmado troca e sala aberta mostra só quem criou: ${modes}`);
      if (width === 390) await shot(q, "34-arena-desafios-capas"); await noSideScroll(q, `desafios ${width}`); await done(q);
      const rooms = baseCtx(); rooms.remotePhotos = remotePhotos;
      rooms.rooms = [{ competitionId: "rm9", creator: { uid: "u2", name: "Bia Reis", photoURL: "", companyName: "Transportes Beta" }, vehicle: { name: "Iveco S-Way", category: "truck", vehicleId: "vB1", photoOwnerId: "u9", simulatorId: "sim1" }, money: null, terms: { simulatorId: "sim1", mode: "trips", tripGoal: 0, startsAtMs: NOW + 3 * H, endsAtMs: NOW + 4 * H, minValueCents: null, cargoType: "", vehicleCategory: "truck" } },
        { competitionId: "rm8", creator: { uid: "u3", name: "Caio Lima", photoURL: "", companyName: "" }, vehicle: { name: "Volvo FH 540", category: "truck" }, money: null, terms: { simulatorId: "sim1", mode: "trips", tripGoal: 0, startsAtMs: NOW + 3 * H, endsAtMs: NOW + 4 * H, minValueCents: null, cargoType: "", vehicleCategory: "truck" } }];
      const r = await page(rooms, "/driver/competicoes/salas", { width }); await r.waitForTimeout(300);
      const cards = r.getByTestId("room-card"); assert.equal(await cards.nth(0).getByTestId("room-card-cover").getAttribute("data-mode"), "single", "a sala mostra a foto do veículo de quem abriu");
      assert.match((await cards.nth(0).getByTestId("vehicle-cover-label").innerText()).replace(/\s+/g, " "), /Desafiante Iveco S-Way/i);
      assert.equal(await cards.nth(1).getByTestId("room-card-cover").count(), 0, "servidor antigo (sem o veículo completo): a sala segue sem capa");
      assert.ok((await r.evaluate(() => window.__photoReads)).some(x => x[0] === "u9" && x[2] === "vB1"), "a lista usa o dono da foto informado pelo servidor");
      if (width === 390) await shot(r, "35-arena-salas-capa"); await noSideScroll(r, `salas ${width}`); await done(r);
    }
  });
  await test("fotos dos veículos ficam guardadas no aparelho: 2ª visita não baixa nada e, sem conexão, continuam aparecendo; sem cópia e sem conexão, a baia neutra", async () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
    const net = { off: false, hits: {} };
    const urls = { vB1: "https://fotos.nvu.test/vB1.png", vA2: "https://fotos.nvu.test/vA2.png" };
    const open = async (bc, over) => {
      const ctx = baseCtx(); Object.assign(ctx, over);
      const p = await bc.newPage(); const errors = []; p.on("pageerror", e => errors.push(e.message)); p.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
      await p.addInitScript(({ c }) => { window.__ctx = c; window.__calls = []; window.__coverCalls = []; }, { c: ctx });
      await p.goto(`http://127.0.0.1:${port}/#/driver/competicoes/chB`); p.errors = errors; return p;
    };
    const pv = (vehicleId, name) => ({ preferredVehicle: { vehicleId, name, category: "truck" } });
    const confirmed = comp("chB", "confirmed", { title: "Bia × Ana", members: both({ u2: pv("vB1", "Iveco S-Way"), u1: { response: "accepted", acceptedVersion: 1, ...pv("vA2", "Scania R450") } }) });
    const fresh = () => browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true }).then(async bc => {
      await bc.route("https://fotos.nvu.test/**", route => {
        const url = route.request().url(); net.hits[url] = (net.hits[url] || 0) + 1;
        if (net.off) return route.abort("internetdisconnected");
        return route.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: png });
      });
      return bc;
    });
    const layers = p => p.locator('[data-testid="room-cover"] .arena-vcov-media img').evaluateAll(list => list.map(i => i.getAttribute("src") || ""));
    const rotating = p => p.waitForFunction(() => document.querySelector('[data-testid="room-cover"]')?.getAttribute("data-mode") === "rotate", null, { timeout: 8000 });
    const stored = p => p.evaluate(() => new Promise(res => { const r = indexedDB.open("nvu-display-images-v1"); r.onsuccess = () => { const c = r.result.transaction("images").objectStore("images").count(); c.onsuccess = () => res(c.result); }; r.onerror = () => res(0); }));

    // 1ª visita, com rede: baixa cada foto UMA vez e guarda no aparelho
    const bc = await fresh(); let p = await open(bc, { remotePhotos: urls, competitions: { chB: confirmed } }); await rotating(p);
    await p.waitForFunction(async () => { const n = await new Promise(res => { const r = indexedDB.open("nvu-display-images-v1"); r.onsuccess = () => { const c = r.result.transaction("images").objectStore("images").count(); c.onsuccess = () => res(c.result); }; r.onerror = () => res(0); }); return n >= 2; }, null, { timeout: 8000 });
    const firstHits = { ...net.hits }; assert.deepEqual(Object.keys(firstHits).sort(), Object.values(urls).sort(), "as duas fotos foram baixadas"); assert.ok(Object.values(firstHits).every(n => n <= 2), `sem baixar a mesma foto várias vezes: ${JSON.stringify(firstHits)}`);
    assert.equal(await stored(p), 2, "as duas imagens ficaram no cofre do aparelho"); await done(p);

    // 2ª visita (app reaberto: página nova, mesmo aparelho), com rede: a foto aparece e NENHUM download novo acontece
    p = await open(bc, { remotePhotos: urls, competitions: { chB: confirmed } }); await rotating(p); await p.waitForTimeout(600);
    assert.deepEqual(net.hits, firstHits, "2ª visita: nenhuma foto baixada de novo");
    assert.ok((await layers(p)).some(s => s.startsWith("blob:")), "a imagem sai do cofre do aparelho (blob), não da rede"); await done(p);

    // sem conexão (fotos e consulta da rede fora do ar): continua mostrando as duas, com o nome dos veículos
    net.off = true; p = await open(bc, { remotePhotos: urls, photoOffline: true, competitions: { chB: confirmed } }); await rotating(p); await p.waitForTimeout(500);
    assert.equal(await p.locator('[data-testid="room-cover"]').getAttribute("data-count"), "2"); assert.match((await p.getByTestId("vehicle-cover-label").innerText()).replace(/\s+/g, " "), /Desafiante Iveco S-Way/i);
    assert.ok((await layers(p)).some(s => s.startsWith("blob:")), "offline: imagens do cofre"); assert.deepEqual(net.hits, firstHits, "offline: nenhuma tentativa de baixar o que já está guardado");
    await shot(p, "38-arena-capa-offline"); await noSideScroll(p, "capa offline"); await done(p); await bc.close();

    // aparelho que nunca viu as fotos e está sem conexão: baia neutra, sem erro e sem a cena de outro veículo
    const bare = await fresh(); net.off = true; p = await open(bare, { remotePhotos: urls, photoOffline: true, competitions: { chB: confirmed } });
    await p.waitForFunction(() => document.querySelector('[data-testid="room-cover"]')?.getAttribute("data-mode") === "scene", null, { timeout: 8000 });
    assert.match((await p.getByTestId("vehicle-cover-label").innerText()).replace(/\s+/g, " "), /sem foto/i); await done(p); await bare.close();
  });
  console.log(`\n${checks} verificações das telas da Arena NVU passaram (páginas reais, dados e serviços simulados).`);
} finally { await browser.close(); server.close(); }
