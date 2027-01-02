import assert from "node:assert/strict";
import path from "node:path";
import { browser, errors, open, photo } from "./lib/entryHarness.mjs";

// Entrada: Portal, login e Selecionar perfil reais, com o CSS de produção e a sessão simulada.
//   telas: formatos, claro e escuro, com e sem cena — tudo na área visível, nada cortado nem sobreposto.
//   acoes: cada botão faz o que fazia, a foto é a do veículo da pessoa e a página abre na hora.
const what = process.argv[2] || "telas", shots = process.env.NVU_SHOTS || "", only = process.argv[3] || "";
const results = [];
const FORMATS = [["v", 412, 880], ["v", 360, 640], ["h", 915, 412], ["d", 1440, 810], ["d", 1100, 700]];
/** Cada formato numa hora: a tela tem de se ler bem de dia, no fim da tarde e à noite. */
const HOURS = { v412: 21.5, v360: 12, h915: 17.5, d1440: 12, d1100: 5.9 };
const theme = (page, dark) => page.evaluate(dark => { document.documentElement.classList.toggle("dark", dark); window.dispatchEvent(new CustomEvent("nvu:theme-change", { detail: dark ? "dark" : "light" })); }, dark);
const settled = page => page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))).then(() => {}));
const ready = (page, gl) => page.waitForFunction(gl => document.documentElement.dataset.nvuFechada === undefined && document.querySelector(gl ? ".en-mundo.viva" : ".en-mundo.parada"), gl, { timeout: 60000 });
/** Tudo o que se lê ou toca cabe na tela, sem corte e sem um texto por cima do outro. */
const audit = (page, least) => page.evaluate(async least => {
  await document.fonts.ready;
  const bad = [], boxes = [], seen = e => { for (let n = e; n; n = n.parentElement) { const s = getComputedStyle(n); if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) < .05) return false; } return true; };
  const walk = document.createTreeWalker(document.querySelector("#root .en"), NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) { if (!n.data.trim() || !seen(n.parentElement)) continue; const title = n.parentElement.closest("h1,h2"), r = document.createRange(); r.selectNodeContents(n); const b = (title || r).getBoundingClientRect(); boxes.push([n.data.trim(), b]); }
  for (const e of document.querySelectorAll("#root .en button, #root .en-logo, #root .en-av")) if (seen(e)) { const b = e.getBoundingClientRect(); if (b.left < -1 || b.top < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1) bad.push(["fora", e.getAttribute("aria-label") || e.textContent, b.left, b.top, b.right, b.bottom]); if (e.tagName === "BUTTON" && (b.height < least || b.width < least)) bad.push(["toque pequeno", e.textContent, b.width, b.height]); }
  for (const [text, b] of boxes) if (b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight) bad.push(["cortado", text]);
  boxes.forEach(([a, x], i) => boxes.slice(i + 1).forEach(([c, y]) => { if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 3) bad.push(["sobreposto", a, c]); }));
  return bad;
}, least);
const check = async (page, name) => { await settled(page); if (shots) { await page.waitForTimeout(Number(process.env.NVU_WAIT || 400)); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } const bad = await audit(page, /-d\d/.test(name) ? 32 : 36); assert.deepEqual(bad, [], `${name}: ${JSON.stringify(bad)}`); results.push(name); };

if (what === "telas") {
  await Promise.all([true, false].map(async gl => {
    for (const [f, w, h] of FORMATS) {
      const tag = `${f}${w}`; if (only && !tag.startsWith(only)) continue;
      const page = await open({ gl, size: [w, h], touch: f !== "d", hour: HOURS[tag] }), g = gl ? "cena" : "parada";
      await page.evaluate(src => window.__vehicle("v1", src), photo);
      await ready(page, gl);
      for (const dark of [true, false]) {
        const t = dark ? "escuro" : "claro"; await theme(page, dark);
        await check(page, `acesso-${tag}-${g}-${t}`);
        await page.getByRole("button", { name: "Quero me inscrever" }).click(); await check(page, `inscrever-${tag}-${g}-${t}`);
        await page.getByRole("button", { name: "Voltar" }).click();
      }
      await page.evaluate(() => window.__session({ user: false })); await page.getByRole("button", { name: "Fazer Login" }).click(); await page.getByRole("button", { name: "Entrar com Google" }).click(); await page.evaluate(() => window.__google("auth/popup-blocked")); await page.getByRole("alert").waitFor();
      for (const dark of [true, false]) { await theme(page, dark); await check(page, `login-${tag}-${g}-${dark ? "escuro" : "claro"}`); }
      await page.getByRole("button", { name: "Voltar" }).click(); await page.getByRole("button", { name: "Quero me inscrever" }).waitFor(); await page.evaluate(() => window.__session({}));
      await page.evaluate(() => window.__pending(2));
      await page.getByRole("button", { name: "Escolher perfil" }).click(); await page.getByRole("heading", { name: "Motorista" }).waitFor();
      for (const dark of [true, false]) { await theme(page, dark); await check(page, `perfis-${tag}-${g}-${dark ? "escuro" : "claro"}`); }
      await page.getByRole("button", { name: /DC Transportes/ }).click(); if (shots) await check2(page, `folha-${tag}-${g}`); await page.getByRole("radio", { name: /Rota Sul/ }).click();
      for (const role of ["admin", "driver"]) { await page.evaluate(role => window.__session({ roles: [role], active: role }), role); await check(page, `so-${role}-${tag}-${g}`); }
      await page.context().close();
    }
  }));
}
async function check2(page, name) { await settled(page); await page.screenshot({ path: path.join(shots, `${name}.png`) }); }

if (what === "acoes") {
  const page = await open({ moving: true, touch: true }), where = () => page.evaluate(() => location.pathname), back = async () => { await page.getByRole("heading", { name: "Página aberta" }).waitFor(); await page.evaluate(() => window.__go("/")); await page.locator("#root .en-in").waitFor(); };
  // Funciona antes de a cena existir.
  await page.evaluate(() => window.__session({ user: false }));
  const google = page.getByRole("button", { name: "Entrar com Google" }), calls = () => page.evaluate(() => window.__events.filter(e => e[0] === "google").length), answer = code => page.evaluate(code => window.__google(code), code);
  await page.getByRole("button", { name: "Fazer Login" }).click(); await page.getByRole("heading", { name: "Fazer Login" }).waitFor(); assert.equal(await where(), "/login");
  await page.getByRole("button", { name: "Voltar" }).click(); await page.getByRole("button", { name: "Fazer Login" }).click(); await google.waitFor(); assert.equal(await where(), "/login");
  for (const [code, text] of [["auth/popup-closed-by-user", "Login cancelado. Você pode tentar novamente quando quiser."], ["auth/popup-blocked", "O navegador bloqueou a janela do Google."]]) {
    await google.click(); assert.equal(await google.isDisabled(), true, "um toque só enquanto a conta responde"); assert.equal(await page.getByRole("alert").count(), 0); await answer(code); assert((await page.getByRole("alert").textContent()).startsWith(text)); assert.equal(await google.isDisabled(), false);
  }
  assert.equal(await calls(), 2); await google.click(); await page.evaluate(() => window.__session({})); await answer(""); await page.getByRole("heading", { name: "Administrador" }).waitFor(); assert.equal(await where(), "/select-profile"); await page.evaluate(() => window.__go("/")); await page.locator("#root .en-in").waitFor();
  results.push("login: conta Google, avisos de cancelamento e bloqueio, voltar e seguir para os perfis");
  await page.evaluate(() => window.__session({ profiles: 0 }));
  await page.getByRole("button", { name: "Pendências" }).click(); assert.equal(await where(), "/pending-applications"); await back();
  for (const [name, to] of [["Inscrição para Motoristas", "/apply"], ["Cadastro de Empresa", "/register-company"]]) {
    await page.getByRole("button", { name: "Quero me inscrever" }).click(); await page.getByRole("button", { name }).click(); assert.equal(await where(), to); await back();
  }
  await page.getByRole("button", { name: "Diagnóstico de Conectividade" }).click(); assert.equal(await where(), "/diagnostics"); await back();
  results.push("acesso: login, pendências, inscrições e diagnóstico");
  // A própria estrada do Acesso vira o lado do Administrador: um movimento só, sem troca de imagem, sem tela no meio.
  await page.evaluate(() => window.__session({})); await ready(page, true);
  await page.evaluate(src => window.__vehicle("v1", src), photo);
  /** Acompanha a câmera quadro a quadro, do toque até ela parar. */
  const follow = (tap, page) => page.evaluate(tap => new Promise(done => {
    const land = document.querySelector(".en-estrada"), host = land.closest(".en-mundo"), log = []; window.__land = land; let still = 0;
    const look = () => { const m = new DOMMatrix(getComputedStyle(land).transform); log.push({ at: performance.now(), x: m.e, y: m.f, zoom: m.a, seen: !host.hidden && +getComputedStyle(land).opacity === 1 && +getComputedStyle(host).opacity === 1 && document.documentElement.dataset.nvuFechada === undefined, live: host.classList.contains("viva"), wait: !!document.querySelector("[data-nvu-route-loading],[role=status]") }); const p = log.at(-2), n = log.at(-1); still = p && Math.hypot(p.x - n.x, p.y - n.y) < .01 && log.length > 12 ? still + 1 : 0; if (still > 6 || log.length > 400) done(log); else requestAnimationFrame(look); };
    [...document.querySelectorAll("#root button")].find(b => b.textContent.includes(tap) || b.getAttribute("aria-label") === tap).click(); look();
  }), tap);
  const travel = (log, name) => {
    const gap = log.find(l => !(l.seen && l.live && !l.wait)); assert.equal(gap, undefined, `${name}: a estrada viva fica à vista o tempo todo ${JSON.stringify(gap)} ${log.indexOf(gap)}/${log.length}`);
    const a = log[0], b = log.at(-1), whole = Math.hypot(b.x - a.x, b.y - a.y); assert(whole > 100, `${name}: a câmera viaja (${whole})`);
    const done = log.map(l => ((l.x - a.x) * (b.x - a.x) + (l.y - a.y) * (b.y - a.y)) / whole ** 2); done.forEach((v, i) => i && assert(v >= done[i - 1] - .002, `${name}: sempre para a frente`));
    const end = log[done.findIndex(v => v > .995)].at - a.at; assert(end < 1100, `${name}: ${Math.round(end)} ms`); return Math.round(end);
  };
  await settled(page); const went = travel(await follow("Escolher perfil", page), "abrir perfis"); await page.getByRole("heading", { name: "Motorista" }).waitFor(); assert.equal(await where(), "/select-profile");
  assert(await page.evaluate(() => window.__land === document.querySelector(".en-estrada") && document.querySelectorAll(".en-mundo").length === 1), "a paisagem é a mesma nas duas telas");
  // Ela termina inteira atrás do cartão do Administrador, e a foto da pessoa atrás do Motorista.
  await page.waitForFunction(() => document.querySelector(".en-foto img").src.startsWith("data:image") && getComputedStyle(document.querySelector(".en-foto img")).opacity > .5);
  assert(await page.evaluate(() => { const land = document.querySelector(".en-serra").getBoundingClientRect(), half = document.querySelector("#root .en-admin").getBoundingClientRect(); return land.top <= 1 && land.left <= 1 && land.right >= innerWidth - 1 && land.bottom >= half.top + half.height * .5; }), "a paisagem cobre o lado do Administrador");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.nvuAcesso), "v");
  await settled(page); const came = travel(await follow("Voltar", page), "voltar"); assert.equal(await where(), "/");
  results.push(`a estrada do Acesso vira o lado do Administrador (${went} ms) e volta (${came} ms), sempre viva e à vista`);
  // Empresa, perfil, sair.
  await page.getByRole("button", { name: "Escolher perfil" }).click();
  await page.getByRole("button", { name: /DC Transportes/ }).click(); await page.getByRole("radio", { name: /Rota Sul/ }).click(); assert.equal(await page.getByRole("dialog").count(), 0);
  // O perfil começa a abrir no próprio toque; a página é montada logo em seguida, por baixo.
  const spent = await page.evaluate(() => new Promise(done => { const from = performance.now(); document.querySelector("#root .en-motorista").click(); const moving = !!document.querySelector(".en-mundo.saindo"), look = () => location.pathname === "/driver/profile" ? done([moving, performance.now() - from]) : setTimeout(look, 1); document.querySelector("#root .en-motorista").click(); look(); }));
  assert(spent[0], "o movimento parte no toque"); assert(spent[1] < 250, `navegou em ${spent[1]} ms`);
  assert.deepEqual(await page.evaluate(() => window.__events.filter(e => e[0] === "switchRole")), [["switchRole", "driver", "b"]], "dois toques abrem uma vez só");
  const out = () => { const host = document.querySelector(".en-mundo"), data = document.documentElement.dataset; return host.hidden && !host.classList.contains("saindo") && data.nvuSaida === undefined && data.nvuAcesso === undefined && data.nvuEntrada === undefined; };
  await page.getByRole("heading", { name: "Página aberta" }).waitFor(); await page.waitForFunction(out);
  assert.equal(await page.evaluate(() => document.elementFromPoint(100, 100).closest("#root") !== null), true, "a página recebe o toque");
  results.push(`escolher perfil: o movimento parte no toque, a página vem em ${Math.round(spent[1])} ms e o ambiente sai sozinho`);
  await page.evaluate(() => { window.__events.length = 0; window.__go("/select-profile"); }); await page.getByRole("heading", { name: "Administrador" }).waitFor(); await ready(page, true);
  await page.locator("#root .en-admin").click(); await page.getByRole("heading", { name: "Página aberta" }).waitFor(); assert.equal(await where(), "/admin/fleet"); await page.waitForFunction(out);
  await page.evaluate(() => { window.__pending(12); window.__go("/select-profile"); }); await page.getByRole("button", { name: /Abrir 12 solicitações pendentes/ }).click(); await page.locator("dialog[open]").waitFor();
  await page.getByRole("button", { name: "Voltar para seleção de perfil" }).click(); await page.waitForFunction(() => !document.querySelector("dialog[open]"));
  await page.getByRole("button", { name: "Sair desta conta" }).click(); await page.getByRole("button", { name: "Fazer Login" }).waitFor(); assert.equal(await where(), "/");
  results.push("pendências, administrador e sair da conta");
  // Abertura: nada aparece pela metade. No primeiro quadro à vista estão a página, as imagens e a cena ao vivo, já em movimento.
  // O app abre sozinho: a cena da página anterior não disputa a placa com a que está abrindo.
  const context = page.context(); await page.close();
  for (const at of ["/", "/login", "/select-profile"]) {
    const fresh = await context.newPage(); fresh.on("pageerror", error => errors.push(error.message));
    await fresh.addInitScript(() => { const look = () => { const html = document.documentElement, app = document.getElementById("root"); if (!app || html.dataset.nvuFechada !== undefined || +getComputedStyle(app).opacity < .02) { if (app && html.dataset.nvuFechada === "" && +getComputedStyle(app).opacity > 0) window.__early = true; return requestAnimationFrame(look); } window.__first = { page: !!document.querySelector("#root .en-tela"), images: [...document.querySelectorAll(".en-mundo img")].filter(i => i.getAttribute("src")).every(i => i.complete && i.naturalWidth > 0), live: !!document.querySelector(".en-mundo.viva"), at: performance.now() }; }; look(); });
    await fresh.goto(`http://127.0.0.1:43834${at}`); await fresh.reload(); await fresh.waitForFunction(() => window.__first);
    const first = await fresh.evaluate(() => window.__first); assert.deepEqual({ ...first, at: 0 }, { page: true, images: true, live: true, at: 0 }, at); assert.equal(await fresh.evaluate(() => window.__early), undefined, "nada aparece antes");
    await settled(fresh); await fresh.waitForTimeout(300);
    const clip = { x: 0, y: at === "/select-profile" ? 120 : 330, width: 412, height: 150 }, a = await fresh.screenshot({ clip }), b = await (await fresh.waitForTimeout(350), fresh.screenshot({ clip })); assert(!a.equals(b), "os veículos andam");
    results.push(`abertura em ${at}: página, imagens e veículos em movimento no mesmo quadro (${Math.round(first.at)} ms aqui)`);
    if (at !== "/select-profile") { await fresh.close(); continue; }
    // Escolher o perfil com a página pesada: a cena cobre a montagem, só opacity/transform se movem, e no toque nada muda de lugar.
    const place = () => fresh.evaluate(() => ["#root .en-admin .en-ro", "#root .en-cb h1"].map(q => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left, r.top].map(Math.round); })), rested = await (await settled(fresh), place());
    const spot = await fresh.locator("#root .en-motorista .en-ro").boundingBox(); await fresh.mouse.move(spot.x + 20, spot.y + 20); await fresh.mouse.down(); await settled(fresh);
    assert.deepEqual(await place(), rested, "tocar em um perfil não mexe no outro");
    await fresh.evaluate(() => { window.__heavy = 700; window.__log = []; const old = MutationObserver; new old(() => { const host = document.querySelector(".en-mundo"); window.__log.push([host.classList.contains("saindo") && !host.hidden, getComputedStyle(host).opacity, document.querySelector("#root h1")?.textContent, getComputedStyle(host).zIndex]); }).observe(document.body, { childList: true, subtree: true }); });
    await fresh.mouse.up(); await fresh.waitForFunction(() => window.__log.some(l => l[2] === "Página aberta"));
    const opened = await fresh.evaluate(() => window.__log.find(l => l[2] === "Página aberta")); assert.deepEqual([opened[0], opened[1], +opened[3] > 2000], [true, "1", true], "a cena ainda cobre a tela quando a página acaba de montar");
    const moved = await fresh.evaluate(() => [...new Set(document.getAnimations().filter(a => a.effect.target?.closest?.(".en-mundo")).flatMap(a => a.effect.getKeyframes().flatMap(k => Object.keys(k))))].filter(k => !["offset", "computedOffset", "easing", "composite"].includes(k)).sort());
    assert(moved.length > 0 && moved.every(k => k === "opacity" || k === "transform" || k === "color"), moved.join());
    await fresh.waitForFunction(out); assert.equal(await fresh.evaluate(() => document.querySelector("#root main").getAnimations().length), 0);
    results.push("perfil com página pesada: a cena cobre a montagem, sem movimento no outro lado"); await fresh.close();
  }
  // Aparelho lento: o prazo chega antes da cena. Abre no prazo, inteira, com as imagens; a cena entra por cima delas e o trânsito parte.
  const slow = await open({ moving: true, at: "/?curto=" }); await slow.waitForFunction(() => document.documentElement.dataset.nvuFechada === undefined);
  const late = await slow.evaluate(() => ({ live: !!document.querySelector(".en-mundo.viva"), page: !!document.querySelector("#root .en-tela"), images: [...document.querySelectorAll(".en-mundo img")].filter(i => i.getAttribute("src")).every(i => i.complete && i.naturalWidth > 0), still: [...document.querySelectorAll(".en-mundo .en-parado")].every(i => getComputedStyle(i).opacity === "1") }));
  assert.deepEqual(late, { live: false, page: true, images: true, still: true }); await ready(slow, true); await slow.waitForTimeout(300);
  const strip = { x: 0, y: 330, width: 412, height: 150 }, one = await slow.screenshot({ clip: strip }), two = await (await slow.waitForTimeout(350), slow.screenshot({ clip: strip })); assert(!one.equals(two), "os veículos partem assim que a cena chega");
  results.push("aparelho lento: abre no prazo com as imagens e a cena entra em seguida"); await slow.close();
  // Um tropeço (placa ocupada por um jogo, reiniciada pelo sistema) não congela a tela até fechar o app: a cena volta sozinha.
  const trip = await open({ moving: true, before: () => { const Real = window.Worker; let count = 0; window.Worker = class extends Real { constructor(...a) { super(...a); if (!count++) setTimeout(() => this.onmessage?.({ data: "falhou" }), 0); } }; } });
  await ready(trip, false); await ready(trip, true); assert.equal(await trip.evaluate(() => document.querySelectorAll(".en-mundo .en-vivo").length), 2); await trip.waitForTimeout(300);
  const from = await trip.screenshot({ clip: strip }), then = await (await trip.waitForTimeout(350), trip.screenshot({ clip: strip })); assert(!from.equals(then), "os veículos voltam a andar");
  results.push("cena que falhou volta sozinha, com os veículos andando"); await trip.close();
  // Primeira abertura no caminho do Android, com WebView simulada e montagem
  // síncrona mais demorada do que a primeira parte do movimento.
  for (const side of ["motorista", "admin"]) {
    const phone = await open({ gl: false, touch: true, moving: true, before: () => {
      Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36" });
      window.Capacitor = { nativePromise: async (plugin, method) => {
        if (plugin === "NvuOpening" && method === "ready" && !window.__firstFrame) {
          window.__firstFrame = ["#root", ".en-mundo"].map(s => getComputedStyle(document.querySelector(s)).opacity);
        }
      }};
    } });
    await phone.waitForFunction(() => !!window.__firstFrame);
    assert.deepEqual(await phone.evaluate(() => window.__firstFrame), ["1", "1"], "o Android recebe uma cena opaca");
    await phone.getByRole("button", { name: "Escolher perfil" }).click();
    await phone.locator("#root .en-" + side).waitFor();
    await settled(phone);
    const trace = await phone.evaluate(side => new Promise(resolve => {
      const scene = document.querySelector(".en-mundo"), root = document.getElementById("root"), steps = [];
      window.__heavy = 600;
      const frame = () => {
        if (scene.hidden) return resolve(steps);
        const s = getComputedStyle(scene), panel = getComputedStyle(root);
        if (s.transform !== "none" && +s.opacity > 0 && +s.opacity < 1)
          steps.push([+s.opacity, +panel.opacity, new DOMMatrix(s.transform).m42, panel.visibility]);
        requestAnimationFrame(frame);
      };
      document.querySelector("#root .en-" + side).click(); frame();
    }), side);
    assert(trace.length >= 3 && trace.some(([old]) => old < .85 && old > .1), "quadros intermediários da saída");
    assert(trace.every(([old, next, y, visible], i) => visible === "visible" && next >= .81 &&
      (side === "admin" ? y > 0 : y < 0) && (!i || old <= trace[i-1][0] && next >= trace[i-1][1])), "movimento contínuo com painel por baixo");
    await phone.waitForFunction(out);
    await phone.getByRole("heading", { name: "Página aberta" }).waitFor();
    results.push(`Android simulado, ${side}: ${trace.length} quadros intermediários com página pesada`);
    await phone.close();
  }
  // Placa que não dá conta: as mesmas telas, com as imagens paradas e nenhum quadro gasto.
  const weak = await open({ gl: false, moving: true }); await ready(weak, false);
  assert(await weak.evaluate(() => [...document.querySelectorAll(".en-mundo .en-vivo")].every(c => getComputedStyle(c).opacity === "0" || getComputedStyle(c).display === "none" || getComputedStyle(c).visibility === "hidden") && [...document.querySelectorAll(".en-mundo .en-parado")].every(i => i.naturalWidth > 0 && getComputedStyle(i).opacity === "1"))); await weak.getByRole("button", { name: "Escolher perfil" }).click(); await weak.getByRole("heading", { name: "Motorista" }).waitFor();
  await weak.locator("#root .en-admin").click(); await weak.getByRole("heading", { name: "Página aberta" }).waitFor(); await weak.waitForFunction(out);
  results.push("sem placa de vídeo: imagens paradas, mesmas funções");
}
await browser.close();
assert.deepEqual(errors, []);
console.log(`entry-ui ${what}: PASS ${results.length}`); results.forEach(r => console.log(" ", r));
