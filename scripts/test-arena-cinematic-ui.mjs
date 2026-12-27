// Arena NVU — área cinematográfica (ArenaCinematicHero) em Chromium, com o CSS de produção (dist) e as fotos locais (WebP).
// Mede em TEMPO REAL: troca a cada 5 s, crossfade sem tela preta, aproximação até ~1.075, texto e botão parados, pausa em
// segundo plano, movimento reduzido, falha de imagem, limpeza ao sair, cabeçalho transparente sobre a foto (celular) e sólido
// (computador/rolagem), temas claro e escuro e várias resoluções. Não substitui teste em aparelho real.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

let playwright;
try { playwright = await import(process.env.NVU_PLAYWRIGHT_MODULE || "playwright"); }
catch { playwright = await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, "playwright/index.mjs"))); }

const result = await build({
  stdin: { sourcefile: "cine.tsx", resolveDir: process.cwd(), loader: "tsx", contents: `
import React from "react"; import { createRoot } from "react-dom/client";
import { ArenaCinematicHero } from "./src/components/competitions/ArenaCinematicHero";
import { ARENA_CINEMATIC_SCENES } from "./src/components/competitions/arenaCinematicCatalog";
const w = window as any;
w.__catalog = ARENA_CINEMATIC_SCENES;
function App() {
  const scenes = w.__scenes ? w.__scenes(ARENA_CINEMATIC_SCENES) : ARENA_CINEMATIC_SCENES;
  return <div className="arena arena-home"><ArenaCinematicHero scenes={scenes}><div className="arena-cine-inner">
    <h1 className="arena-cine-title">Arena NVU</h1><div className="arena-cine-next" data-testid="arena-next"><strong className="arena-cine-headline">Nenhuma saída marcada</strong>
    <p className="arena-cine-text">Veja o calendário ou chame um rival.</p>
    <button type="button" className="arena-btn" data-v="solid">Ver calendário<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M5 12h14M13 5l7 7-7 7"/></svg></button></div>
  </div></ArenaCinematicHero><div className="arena-main" style={{ minHeight: 1400 }}><section className="arena-sec"><div className="arena-sec-head"><h2>Seções</h2></div></section></div></div>;
}
let root = createRoot(document.getElementById("root")!); root.render(<App />);
w.__unmount = () => root.unmount();
w.__remount = () => { root.unmount(); root = createRoot(document.getElementById("root")!); root.render(<App />); };
` },
  bundle: true, write: false, outdir: "/out", publicPath: "/", assetNames: "img/[name]-[hash]", jsx: "automatic", platform: "browser", format: "iife",
  loader: { ".css": "empty", ".webp": "file", ".jpg": "file" }, define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" },
});
const files = new Map(result.outputFiles.map(f => [path.relative("/out", f.path).replace(/\\/g, "/"), f]));
const js = [...files.entries()].find(([name]) => name.endsWith(".js"))[1].text;
const assets = "dist/assets";
const css = fs.existsSync(assets) ? fs.readdirSync(assets).filter(n => n.endsWith(".css")).map(n => fs.readFileSync(path.join(assets, n), "utf8")).join("\n") : "";
assert.ok(css.includes(".arena-cine"), "CSS de produção com a área cinematográfica (rode `npx vite build` antes)");
// Mesma estrutura do DriverLayout: cabeçalho fixo global (menu, NVU, avisos, avatar) e o conteúdo abaixo dele.
const layout = (theme, native) => `<!doctype html><html class="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/s.css"></head>
<body class="nvu-workspace-theme"><div data-nvu-native-android="${native}" class="nvu-workspace-shell min-h-screen bg-gray-50 dark:bg-nvu-page flex flex-col text-gray-900 dark:text-nvu-text ${native ? "nvu-native-android nvu-native-driver-shell" : "nvu-desktop-shell nvu-desktop-driver-shell"}">
<header class="nvu-native-header nvu-profile-native-header nvu-profile-chrome-header fixed top-0 left-0 right-0 h-11 md:h-12 flex items-center px-4 md:px-6 justify-between z-50 bg-white dark:bg-nvu-page border-b border-gray-100 dark:border-nvu-line md:border-b-0">
 <div class="flex items-center gap-3"><button type="button" class="nvu-native-menu-button md:hidden p-1.5 text-gray-600 dark:text-nvu-text-soft" aria-label="Abrir menu"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/></svg></button>
 <div data-nvu-layout-brand class="nvu-native-mobile-brand flex items-center font-bold text-lg text-gray-900 dark:text-nvu-text"><span class="nvu-wordmark">NVU</span></div></div>
 <div class="flex items-center gap-2"><button type="button" aria-label="Notificações" class="relative p-2 rounded-full text-gray-700 dark:text-nvu-text-soft"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/></svg></button>
 <button type="button" aria-label="Perfil" class="flex items-center"><span class="w-8 h-8 rounded-full bg-slate-900 flex items-center justify-center text-white text-xs font-bold">DC</span></button></div>
</header>
<div class="nvu-native-shell flex-1 flex max-w-full relative pt-11 md:pt-12"><main class="nvu-native-main flex-1 min-w-0 flex flex-col max-w-full"><div class="nvu-native-content p-2 sm:p-4 md:p-6 flex-1 w-full max-w-full overflow-hidden"><div id="root"></div></div></main></div>
</div><script src="/app.js"></script></body></html>`;
const server = createServer((req, res) => {
  const url = (req.url || "/").split("?")[0];
  if (url === "/app.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(js); return; }
  if (url === "/s.css") { res.writeHead(200, { "Content-Type": "text/css" }); res.end(css); return; }
  const asset = files.get(url.slice(1));
  if (asset) { res.writeHead(200, { "Content-Type": url.endsWith(".webp") ? "image/webp" : "image/jpeg", "Cache-Control": "max-age=3600" }); res.end(Buffer.from(asset.contents)); return; }
  if (url.startsWith("/broken/")) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "Content-Type": "text/html" }); res.end(layout(url.includes("light") ? "" : "dark", url.includes("native")));
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const port = server.address().port, shots = process.env.SHOT_DIR || "";
if (shots) fs.mkdirSync(shots, { recursive: true });
const browser = await playwright.chromium.launch({ headless: true, args: ["--no-sandbox"], ...(process.env.NVU_CHROMIUM ? { executablePath: process.env.NVU_CHROMIUM } : {}) });

let checks = 0;
const test = async (name, run) => { const t0 = Date.now(); await run(); checks++; console.log("PASS", name, `(${((Date.now() - t0) / 1000).toFixed(1)} s)`); };
async function open({ width = 390, height = 844, theme = "dark", reduced = false, scenes = null, init = null } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: width < 768 || width > height, reducedMotion: reduced ? "reduce" : "no-preference" });
  const p = await context.newPage(), errors = [];
  p.on("pageerror", e => errors.push(e.message)); p.on("console", msg => { if (msg.type() === "error" && !/Failed to load resource/.test(msg.text())) errors.push(msg.text()); });
  await p.addInitScript(({ scenes, init }) => {
    if (scenes) window.__scenes = new Function("catalog", scenes);
    window.__switches = [];
    new MutationObserver(() => { const el = document.querySelector("[data-testid=arena-cinematic-hero]"); if (el && el.dataset.scene && el.dataset.scene !== window.__lastScene) { window.__lastScene = el.dataset.scene; window.__switches.push({ id: el.dataset.scene, at: performance.now() }); } })
      .observe(document, { subtree: true, attributes: true, attributeFilter: ["data-scene"] });
    if (init) new Function(init)();
  }, { scenes, init });
  // celular = a mesma marcação do DriverLayout no APK (Android nativo, com as regras de tema dele); telas largas = navegador/computador
  await p.goto(`http://127.0.0.1:${port}/${theme}${width < 768 ? "-native" : ""}`);
  p.errors = errors; p.context_ = context;
  return p;
}
const close = async p => { assert.deepEqual(p.errors, [], "sem erros no console"); await p.context_.close(); };
const ready = p => p.waitForFunction(() => document.querySelector("[data-testid=arena-cinematic-hero]")?.dataset.ready === "1", null, { timeout: 8000 });
/** Estado visível das duas camadas: opacidade, escala e quem está por cima. */
const sample = p => p.evaluate(() => {
  const layers = [...document.querySelectorAll(".arena-cine-layer")].map(el => { const cs = getComputedStyle(el), m = cs.transform === "none" ? null : new DOMMatrixReadOnly(cs.transform); return { o: parseFloat(cs.opacity), s: m ? Math.hypot(m.a, m.b) : 1, z: Number(cs.zIndex) || 0, scene: el.dataset.scene || "" }; });
  const hero = document.querySelector("[data-testid=arena-cinematic-hero]"), h = hero.getBoundingClientRect();
  // a camada visível (transformada) precisa cobrir toda a área: nenhum movimento pode mostrar a borda da foto
  const edges = [...document.querySelectorAll(".arena-cine-layer")].filter(el => parseFloat(getComputedStyle(el).opacity) > .02).map(el => { const r = el.getBoundingClientRect(); return r.left <= h.left + .5 && r.top <= h.top + .5 && r.right >= h.right - .5 && r.bottom >= h.bottom - .5; });
  return { t: performance.now(), scene: hero.dataset.scene, layers, coverage: 1 - layers.reduce((acc, l) => acc * (1 - l.o), 1), edgesCovered: edges.every(Boolean) };
});
const shot = async (p, name) => { if (shots) await p.screenshot({ path: path.join(shots, `${name}.png`) }); };
const rectOf = (p, sel) => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom }; }, sel);
const headerLook = p => p.evaluate(() => { const h = document.querySelector(".nvu-native-header"); return { bg: getComputedStyle(h).backgroundColor, menu: getComputedStyle(h.querySelector(".nvu-native-menu-button")).color, brand: getComputedStyle(h.querySelector(".nvu-wordmark")).color, attr: document.documentElement.dataset.nvuArenaHero || "" }; });

await test("celular (escuro): foto de ponta a ponta desde o topo, atrás do cabeçalho transparente; 48–52% da altura; cobrindo sem deformar", async () => {
  const p = await open(); await ready(p);
  const hero = await rectOf(p, "[data-testid=arena-cinematic-hero]");
  assert.equal(hero.x, 0, "sem margem lateral"); assert.equal(hero.y, 0, "começa no topo da tela (atrás do cabeçalho)"); assert.equal(hero.w, 390, "largura total");
  assert.ok(hero.h / 844 >= .48 && hero.h / 844 <= .52, `altura ${hero.h} = ${(hero.h / 844 * 100).toFixed(0)}% da tela`);
  const look = await headerLook(p);
  assert.equal(look.attr, "photo"); assert.equal(look.bg, "rgba(0, 0, 0, 0)", "cabeçalho sem fundo sobre a foto"); assert.equal(look.menu, "rgb(255, 255, 255)"); assert.equal(look.brand, "rgb(255, 255, 255)", "logotipo NVU claro sobre a foto");
  // menu e notificações: ícone branco e fundo transparente (sem caixa), mesmo com as regras de tema do Android nativo
  const chrome = await p.evaluate(() => ["Abrir menu", "Notificações"].map(label => { const b = document.querySelector(`.nvu-native-header [aria-label="${label}"]`), cs = getComputedStyle(b), svg = getComputedStyle(b.querySelector("svg")); return [label, cs.backgroundColor, cs.color, svg.color]; }));
  for (const [label, bg, color, svgColor] of chrome) { assert.equal(bg, "rgba(0, 0, 0, 0)", `${label}: fundo transparente`); assert.equal(color, "rgb(255, 255, 255)", `${label}: ícone branco`); assert.equal(svgColor, "rgb(255, 255, 255)", `${label}: traço do ícone branco`); }
  const fit = await p.evaluate(() => [...document.querySelectorAll(".arena-cine-layer")].map(el => { const cs = getComputedStyle(el); return [cs.objectFit, el.getBoundingClientRect().width, el.getBoundingClientRect().height]; }));
  for (const [f, w, h] of fit) { assert.equal(f, "cover", "object-fit: cover (nunca estica)"); assert.ok(w >= 390 && h >= hero.h - 1, "camada cobre toda a área"); }
  const radius = await p.evaluate(() => getComputedStyle(document.querySelector(".arena-cine")).borderRadius); assert.equal(radius, "0px", "sem cartão/borda arredondada");
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "sem rolagem lateral");
  await p.waitForTimeout(2200); await shot(p, "cine-390-escuro"); await close(p);
});

await test("ciclo: troca EXATA a cada 5 s, crossfade sem tela preta, aproximação 1.0 → ~1.075, sem salto; texto e botão parados (mesmo elemento)", async () => {
  const p = await open(); await ready(p);
  await p.evaluate(() => { document.querySelector(".arena-cine .arena-btn").dataset.marker = "same-node"; });
  const textBefore = await rectOf(p, ".arena-cine-title"), btnBefore = await rectOf(p, ".arena-cine .arena-btn");
  const samples = [];
  const end = Date.now() + 15_600;
  while (Date.now() < end) { samples.push(await sample(p)); await p.waitForTimeout(90); }
  const switches = await p.evaluate(() => window.__switches);
  assert.ok(switches.length >= 4, `pelo menos 3 trocas em 15 s (vieram ${switches.length - 1})`);
  const gaps = switches.slice(1).map((s, i) => s.at - switches[i].at);
  for (const gap of gaps.slice(0, 3)) assert.ok(Math.abs(gap - 5000) <= 220, `intervalo entre cenas ${gap.toFixed(0)} ms (esperado 5000)`);
  assert.equal(new Set(switches.slice(0, 4).map(s => s.id)).size, 4, "cada troca mostra uma foto diferente");
  const wideOnly = await p.evaluate(() => window.__catalog.filter(s => s.formats && !s.formats.includes("tall")).map(s => s.id)); assert.ok(switches.every(s => !wideOnly.includes(s.id)), "no celular só aparecem fotos que funcionam em pé");
  // depois da entrada da primeira foto (0,6 s sobre o fundo de reserva), as fotos cobrem a área o tempo todo, inclusive nas trocas
  const steady = samples.filter(s => s.t > switches[0].at + 650);
  const minCoverage = Math.min(...steady.map(s => s.coverage)); assert.ok(minCoverage >= .97, `cobertura mínima ${minCoverage.toFixed(3)}: nenhuma tela preta/fundo aparecendo entre as fotos`);
  const transitions = steady.filter(s => switches.slice(1).some(x => Math.abs(s.t - x.at) < 1000)); assert.ok(transitions.length >= 20, "amostras dentro das trocas");
  assert.ok(samples.every(s => s.edgesCovered), "nenhum movimento (aproximação, deslocamento, subida) mostra a borda da foto");
  const scales = samples.flatMap(s => s.layers.filter(l => l.o > .02).map(l => l.s)); assert.ok(Math.min(...scales) >= .999 && Math.max(...scales) <= 1.0825, `escala entre ${Math.min(...scales).toFixed(3)} e ${Math.max(...scales).toFixed(3)} (sem zoom exagerado)`);
  // dentro de uma cena: começa em 1.0 e chega a ~1.075 por volta de 4 s
  const s1 = switches[1].at, inScene = samples.filter(s => s.t > s1 && s.t < s1 + 5000).map(s => ({ dt: s.t - s1, s: s.layers.reduce((a, l) => l.z > a.z ? l : a, { z: -1, s: 1 }).s }));
  const early = inScene.filter(x => x.dt < 450), late = inScene.filter(x => x.dt > 3700 && x.dt < 4100);
  assert.ok(early.length && early.every(x => x.s < 1.006), "nos primeiros 0,5 s a cena fica em escala 1.0");
  assert.ok(late.length && late.every(x => x.s > 1.06 && x.s < 1.078), `perto de 4 s a escala chega a ~1.075 (${late.map(x => x.s.toFixed(3)).join(", ")})`);
  for (let i = 1; i < inScene.length; i++) assert.ok(inScene[i].s >= inScene[i - 1].s - .0015, "aproximação contínua, sem voltar nem saltar");
  const textAfter = await rectOf(p, ".arena-cine-title"), btnAfter = await rectOf(p, ".arena-cine .arena-btn");
  assert.deepEqual(textAfter, textBefore, "título parado durante as trocas"); assert.deepEqual(btnAfter, btnBefore, "botão no mesmo lugar");
  assert.equal(await p.evaluate(() => document.querySelector(".arena-cine .arena-btn").dataset.marker), "same-node", "texto/botão não são recriados nas trocas");
  // 1.0.703: o essencial fica num painel de vidro grafite; o botão ocupa a largura do painel
  const btn = await p.evaluate(() => { const b = document.querySelector(".arena-cine .arena-btn"), n = document.querySelector(".arena-cine-next"), cs = getComputedStyle(b), r = b.getBoundingClientRect(), nr = n.getBoundingClientRect(); return { h: r.height, w: r.width, pw: nr.width, panel: getComputedStyle(n).backgroundColor, blur: getComputedStyle(n).backdropFilter }; });
  assert.ok(btn.h >= 44 && btn.h <= 48, `botão com ${btn.h}px de altura`); assert.ok(btn.w > btn.pw - 40, `botão na largura do painel (${btn.w} de ${btn.pw}px)`); assert.equal(btn.panel, "rgba(14, 16, 17, 0.52)", "vidro grafite com a transparência do painel preservada"); assert.match(btn.blur, /blur/, "vidro com desfoque");
  // a próxima é carregada só quando chega a vez (não baixa o catálogo inteiro de uma vez)
  const requested = await p.evaluate(() => performance.getEntriesByType("resource").filter(e => /\/img\//.test(e.name)).length);
  assert.ok(requested <= switches.length + 1, `${requested} fotos baixadas para ${switches.length} cenas (só a próxima é pré-carregada)`);
  await close(p);
});

await test("desempenho: só transform/opacity animados (compositor), próxima foto pronta ANTES da troca, sem blur sobre a foto; quadros medidos com CPU 4× mais lenta e carga na thread principal", async () => {
  const p = await open({ init: `
    window.__frames = []; let last = 0; const loop = t => { if (last) window.__frames.push(t - last); last = t; requestAnimationFrame(loop); }; requestAnimationFrame(loop);
    window.__srcSet = []; const desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    Object.defineProperty(HTMLImageElement.prototype, "src", { configurable: true, set(v) { if (this.classList && this.classList.contains("arena-cine-layer")) window.__srcSet.push({ at: performance.now(), scene: String(v).split("/").pop() }); desc.set.call(this, v); }, get() { return desc.get.call(this); } });
    setInterval(() => { const end = performance.now() + 25; while (performance.now() < end) {} }, 100);` });
  const cdp = await p.context_.newCDPSession(p); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await ready(p); await p.waitForTimeout(11_500);
  const r = await p.evaluate(() => {
    const props = new Set(); document.getAnimations().forEach(a => a.effect.getKeyframes().forEach(k => Object.keys(k).forEach(key => { if (!["offset", "easing", "composite", "computedOffset"].includes(key)) props.add(key); })));
    const f = window.__frames.slice(30).sort((a, b) => a - b), q = x => f[Math.min(f.length - 1, Math.floor(f.length * x))];
    return { props: [...props], srcSet: window.__srcSet, switches: window.__switches, backdrop: getComputedStyle(document.querySelector(".arena-cine .arena-btn")).backdropFilter, p50: q(.5), p95: q(.95), long: f.filter(x => x > 50).length, n: f.length };
  });
  console.log(`   quadros (CPU 4×, 25 ms de trabalho a cada 100 ms): mediana ${r.p50.toFixed(1)} ms · p95 ${r.p95.toFixed(1)} ms · acima de 50 ms: ${r.long}/${r.n}`);
  assert.deepEqual(r.props.sort(), ["opacity", "transform"], `só propriedades do compositor (veio: ${r.props.join(", ")})`);
  assert.equal(r.backdrop, "none", "sem backdrop-filter sobre a foto em movimento");
  // a foto da 2ª e da 3ª cena recebe o endereço (e é decodificada) bem antes de entrar (entrada aos 4,0 s da cena anterior)
  for (const sw of r.switches.slice(1, 3)) {
    const set = r.srcSet.find(x => sw.id && x.scene.startsWith(sw.id)); assert.ok(set, `endereço da cena ${sw.id} definido`);
    assert.ok(sw.at - set.at >= 2500, `cena ${sw.id}: endereço definido ${Math.round(sw.at - set.at)} ms antes de assumir (mínimo 2500)`);
  }
  await close(p);
});

await test("segundo plano: com o app escondido a animação e os temporizadores param; ao voltar, continuam sem duplicar", async () => {
  const p = await open(); await ready(p); await p.waitForTimeout(1200);
  const setHidden = hidden => p.evaluate(h => { Object.defineProperty(document, "hidden", { configurable: true, get: () => h }); Object.defineProperty(document, "visibilityState", { configurable: true, get: () => h ? "hidden" : "visible" }); document.dispatchEvent(new Event("visibilitychange")); }, hidden);
  await setHidden(true);
  const before = await p.evaluate(() => ({ scene: document.querySelector("[data-testid=arena-cinematic-hero]").dataset.scene, paused: document.querySelector("[data-testid=arena-cinematic-hero]").dataset.paused, running: document.getAnimations().filter(a => a.playState === "running").length }));
  assert.equal(before.paused, "1"); assert.equal(before.running, 0, "nenhuma animação rodando em segundo plano");
  await p.waitForTimeout(6500);
  assert.equal(await p.evaluate(() => document.querySelector("[data-testid=arena-cinematic-hero]").dataset.scene), before.scene, "não troca de cena escondido");
  await setHidden(false);
  const t0 = Date.now(); await p.waitForFunction(s => document.querySelector("[data-testid=arena-cinematic-hero]").dataset.scene !== s, before.scene, { timeout: 6000 });
  assert.ok(Date.now() - t0 < 4600, "retoma de onde parou (o tempo escondido não conta)");
  const n = await p.evaluate(() => window.__switches.length); await p.waitForTimeout(5300);
  assert.equal(await p.evaluate(() => window.__switches.length), n + 1, "uma troca por ciclo (sem temporizador duplicado)");
  await close(p);
});

await test("movimento reduzido: respeita prefers-reduced-motion (foto parada, sem zoom nem trocas)", async () => {
  const p = await open({ reduced: true }); await ready(p);
  const s0 = await sample(p); await p.waitForTimeout(6200); const s1 = await sample(p);
  assert.equal(await p.evaluate(() => document.querySelector("[data-testid=arena-cinematic-hero]").dataset.motion), "reduced");
  assert.equal(s1.scene, s0.scene, "sem troca automática"); assert.ok(s1.layers.every(l => l.s === 1), "sem aproximação"); assert.ok(s1.coverage > .99, "foto visível");
  await close(p);
});

await test("falhas: foto que não carrega é pulada; sem nenhuma foto fica o fundo de reserva com o texto legível", async () => {
  let p = await open({ scenes: "return [{ id: 'quebrada', src: '/broken/a.webp', focus: '50% 50%', motion: 'center' }, ...catalog.slice(0, 2)];" }); await ready(p);
  assert.equal(await p.evaluate(() => document.querySelector("[data-testid=arena-cinematic-hero]").dataset.scene), "motorista-bracos-cruzados", "começa na primeira foto que carregou e que serve para tela em pé");
  await close(p);
  p = await open({ scenes: "return [{ id: 'x', src: '/broken/x.webp', focus: '50% 50%', motion: 'center' }, { id: 'y', src: '/broken/y.webp', focus: '50% 50%', motion: 'pan' }];" });
  await p.waitForFunction(() => document.querySelector("[data-testid=arena-cinematic-hero]").dataset.fallback === "1", null, { timeout: 8000 });
  const bg = await p.evaluate(() => getComputedStyle(document.querySelector(".arena-cine")).backgroundImage); assert.match(bg, /radial-gradient/, "fundo de reserva elegante");
  assert.equal(await p.getByRole("heading", { name: "Arena NVU" }).isVisible(), true); await shot(p, "cine-reserva"); await close(p);
  p = await open({ scenes: "return catalog.filter(s => !s.formats || s.formats.includes('tall')).slice(0, 1);" }); await ready(p); await p.waitForTimeout(5600);
  assert.equal((await p.evaluate(() => window.__switches)).length, 1, "com uma foto só, ela fica (sem piscar)"); await close(p);
});

await test("sair da página: remove a marca do cabeçalho, cancela animações e temporizadores; voltar não duplica", async () => {
  const p = await open({ init: "const st = window.setTimeout, ct = window.clearTimeout; window.__live = new Set(); window.setTimeout = (fn, ms, ...a) => { const id = st(() => { window.__live.delete(id); fn(...a); }, ms); window.__live.add(id); return id; }; window.clearTimeout = id => { window.__live.delete(id); ct(id); };" });
  await ready(p); await p.waitForTimeout(1500);
  await p.evaluate(() => window.__remount()); await ready(p); await p.waitForTimeout(400); await p.evaluate(() => window.__remount()); await ready(p); await p.waitForTimeout(5400);
  const running = await p.evaluate(() => document.getAnimations().filter(a => a.playState === "running").length);
  assert.ok(running <= 3, `só uma linha do tempo ativa depois de voltar duas vezes (${running} animações)`);
  await p.evaluate(() => window.__unmount()); await p.waitForTimeout(300);
  const after = await p.evaluate(() => ({ attr: document.documentElement.dataset.nvuArenaHero ?? null, anims: document.getAnimations().length, timers: window.__live.size, header: getComputedStyle(document.querySelector(".nvu-native-header")).backgroundColor, pad: getComputedStyle(document.querySelector(".nvu-native-shell")).paddingTop }));
  assert.equal(after.attr, null, "o cabeçalho volta ao normal fora da Arena"); assert.equal(after.anims, 0, "nenhuma animação sobrando"); assert.equal(after.timers, 0, "nenhum temporizador sobrando");
  assert.notEqual(after.header, "rgba(0, 0, 0, 0)", "cabeçalho sólido de novo"); assert.equal(await p.evaluate(() => [document.querySelector(".nvu-native-header"), ...document.querySelectorAll(".nvu-native-header button")].map(el => el.getAttribute("style") || "").join("")), "", "nenhum estilo em linha sobrando no cabeçalho"); assert.equal(after.pad, "44px", "o conteúdo volta para baixo do cabeçalho");
  await close(p);
});

await test("rolagem: o título nunca passa por baixo do cabeçalho transparente (sólido assim que o título encosta nele)", async () => {
  const p = await open(); await ready(p);
  const gap = await p.evaluate(() => document.querySelector(".arena-cine-title").getBoundingClientRect().top - document.querySelector(".nvu-native-header").getBoundingClientRect().bottom);
  await p.evaluate(y => window.scrollTo(0, y), Math.max(0, Math.round(gap - 40))); await p.waitForTimeout(250);
  let look = await headerLook(p); assert.equal(look.attr, "photo", "com folga, ainda sobre a foto"); assert.equal(look.bg, "rgba(0, 0, 0, 0)");
  await p.evaluate(y => window.scrollTo(0, y), Math.round(gap + 4)); await p.waitForTimeout(250);
  look = await headerLook(p); assert.equal(look.attr, "solid", "o título encostou: cabeçalho sólido"); assert.notEqual(look.bg, "rgba(0, 0, 0, 0)");
  await close(p);
});

await test("rolagem: abaixo da foto o cabeçalho volta a ser sólido; voltando ao topo fica transparente de novo", async () => {
  const p = await open(); await ready(p);
  await p.evaluate(() => window.scrollTo(0, 900)); await p.waitForTimeout(250);
  let look = await headerLook(p); assert.equal(look.attr, "solid"); assert.notEqual(look.bg, "rgba(0, 0, 0, 0)", "cabeçalho sólido sobre o conteúdo");
  await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(250);
  look = await headerLook(p); assert.equal(look.attr, "photo"); assert.equal(look.bg, "rgba(0, 0, 0, 0)");
  await close(p);
});

await test("tema claro: foto integrada ao fundo claro, cabeçalho legível sobre a foto e textos escuros sobre a transição", async () => {
  const p = await open({ theme: "light" }); await ready(p); await p.waitForTimeout(2200);
  const look = await headerLook(p); assert.equal(look.bg, "rgba(0, 0, 0, 0)"); assert.equal(look.menu, "rgb(255, 255, 255)");
  const ink = await p.evaluate(() => getComputedStyle(document.querySelector(".arena-cine-headline")).color); assert.equal(ink, "rgb(23, 23, 23)", "texto escuro sobre a parte clara");
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector(".arena-cine-next")).backgroundColor), "rgba(255, 255, 255, 0.66)", "painel de vidro claro");
  const bottom = await p.evaluate(() => getComputedStyle(document.querySelector(".arena-cine-shade")).backgroundImage); assert.match(bottom, /rgb\(244, 244, 244\)/, "o gradiente termina na cor do fundo claro (neutro) da Arena");
  await shot(p, "cine-390-claro"); await close(p);
});

for (const [width, height] of [[360, 740], [412, 915], [768, 1024], [1000, 680]]) { // deitado a partir de 1024 px a página é a do computador (styles/desktop)
  await test(`resolução ${width}×${height}: geometria da capa, proporção e ausência de rolagem lateral`, async () => {
    const p = await open({ width, height }); await ready(p); await p.waitForTimeout(1600);
    const hero = await rectOf(p, "[data-testid=arena-cinematic-hero]"), look = await headerLook(p);
    if (width > height) {
      // Foundation 5C reserves a column for sections and the right navigation rail.
      const area = await rectOf(p, ".arena-home"), main = await rectOf(p, ".arena-main");
      const bar = await rectOf(p, ".nvu-native-header");
      const geometry = JSON.stringify({ hero, area, main, bar });
      assert.ok(area.x >= 0 && area.x + area.w <= width, geometry);
      assert.ok(Math.abs(hero.x - area.x) <= 1, geometry);
      assert.ok(Math.abs(hero.w - Math.min(area.w * .4, 480)) <= 1, geometry);
      assert.ok(hero.y >= bar.b && hero.b <= height, geometry);
      assert.ok(hero.x + hero.w < main.x && main.w >= area.w * .5, geometry);
      assert.ok(main.x + main.w <= area.x + area.w + 1 && main.x + main.w < width, geometry);
    } else {
      assert.equal(hero.x, 0); assert.equal(hero.w, width, "retrato de ponta a ponta");
    }
    if (width < 768) { assert.equal(hero.y, 0); assert.equal(look.attr, "photo"); assert.ok(hero.h / height >= .48 && hero.h / height <= .52, `${(hero.h / height * 100).toFixed(0)}% da altura`); }
    else { assert.equal(look.attr, "inline", "telas largas: cabeçalho sólido de sempre"); assert.notEqual(look.bg, "rgba(0, 0, 0, 0)"); assert.ok(hero.y >= 44, "a foto começa logo abaixo do cabeçalho"); assert.ok(hero.h >= 360 && hero.h <= 560); }
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "sem rolagem lateral");
    const pos = await p.evaluate(() => [...document.querySelectorAll(".arena-cine-layer")].find(el => Number(getComputedStyle(el).zIndex) === 2)?.style.objectPosition);
    const shown = await p.evaluate(() => { const id = [...document.querySelectorAll(".arena-cine-layer")].find(el => Number(getComputedStyle(el).zIndex) === 2)?.dataset.scene; return window.__catalog.find(s => s.id === id); });
    const isWide = hero.w / hero.h > 1.15; assert.equal(pos, isWide ? shown.focusWide : shown.focus, "enquadramento certo para tela em pé ou larga");
    assert.ok(!shown.formats || shown.formats.includes(isWide ? "wide" : "tall"), `cena ${shown.id} serve para este formato`);
    if (!isWide) assert.notEqual(shown.id, "equipe-volvo-fh", "no celular não entra o close cortado da foto panorâmica");
    await shot(p, `cine-${width}x${height}`); await close(p);
  });
}

await browser.close(); server.close();
console.log(`\n${checks} verificações da área cinematográfica da Arena passaram (Chromium, tempo real; não substitui aparelho real).`);
