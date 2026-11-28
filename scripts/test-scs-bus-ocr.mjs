// ETS2 modo print, OCR REAL em Chromium: print do ônibus ("Trabalho concluído", valor em verde, km em laranja).
// Antes da v91 o app lia tudo vazio ("nenhum dado pôde ser confirmado") e a viagem não era lançada.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { build } from "esbuild";
import { chromium } from "playwright";

const root = path.resolve(import.meta.dirname, "..");
const publicDir = path.join(root, "public");
const image = path.join(root, "tests/fixtures/scs/ets2-bus-trabalho-concluido.jpg");
const entry = `import { extractScsTripData } from "./src/services/scsTripOcrService";
const load = async (url) => { const b = await (await fetch(url)).blob(); return createImageBitmap(b); };
// Variações do MESMO print, geradas no navegador: outra resolução, barras 20:9, JPEG comprimido, mais escuro/claro.
const variant = async (url, spec) => {
  const bmp = await load(url);
  const W = spec.w || bmp.width, H = spec.h || bmp.height, outW = spec.canvasW || W, outH = spec.canvasH || H;
  const canvas = document.createElement("canvas"); canvas.width = outW; canvas.height = outH;
  const ctx = canvas.getContext("2d"); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingQuality = "high"; if (spec.filter) ctx.filter = spec.filter;
  ctx.drawImage(bmp, Math.round((outW - W) / 2), Math.round((outH - H) / 2), W, H);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(new File([blob], "variante.jpg", { type: "image/jpeg" })), "image/jpeg", spec.quality || 0.92));
};
window.runScs = async (url, sim, spec, options) => {
  const file = spec ? await variant(url, spec) : new File([await (await fetch(url)).blob()], "print.jpg", { type: "image/jpeg" });
  const started = performance.now();
  const result = await extractScsTripData(file, sim, options || {});
  return { result, ms: Math.round(performance.now() - started) };
};`;
const bundled = await build({ stdin: { contents: entry, loader: "ts", resolveDir: root }, bundle: true, write: false, format: "iife", platform: "browser", loader: { ".css": "empty" } });
const html = `<!doctype html><meta charset="utf-8"><script>${bundled.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script>`;
const types = { ".wasm": "application/wasm", ".js": "text/javascript; charset=utf-8", ".jpg": "image/jpeg" };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/") { res.setHeader("Content-Type", "text/html; charset=utf-8"); return res.end(html); }
  if (url.pathname === "/print.jpg") { res.setHeader("Content-Type", "image/jpeg"); return res.end(fs.readFileSync(image)); }
  const file = path.join(publicDir, decodeURIComponent(url.pathname));
  if (!file.startsWith(publicDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.statusCode = 404; return res.end(); }
  res.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream"); res.setHeader("Access-Control-Allow-Origin", "*");
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || process.env.NVU_CHROMIUM_EXECUTABLE;
let browser;
try { browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: ["--no-sandbox", "--disable-dev-shm-usage"] }); }
catch (error) {
  await new Promise((resolve) => server.close(resolve));
  if (/socket\(\) failed: Operation not permitted|Executable doesn't exist/.test(String(error))) { console.error("SCS_BUS_OCR_BLOCKED: Chromium indisponível; leitura real não executada."); process.exit(2); }
  throw error;
}
try {
  const page = await browser.newPage();
  // O app carrega o worker/núcleo do Tesseract pelo CDN no celular; aqui usa os mesmos arquivos locais do projeto.
  await page.route(/cdn\.jsdelivr\.net\/npm\/tesseract\.js@[^/]+\/dist\/worker\.min\.js/, (r) => r.fulfill({ path: path.join(publicDir, "tesseract/worker.min.js"), contentType: "text/javascript", headers: { "access-control-allow-origin": "*" } }));
  await page.route(/cdn\.jsdelivr\.net\/npm\/tesseract\.js-core@[^/]+\/(.+)/, (r) => {
    const file = path.join(publicDir, "tesseract/core", r.request().url().split("/").pop());
    return fs.existsSync(file) ? r.fulfill({ path: file, headers: { "access-control-allow-origin": "*" } }) : r.abort();
  });
  if (process.env.DEBUG_SCS) page.on("console", (m) => { if (/NVU SCS OCR\] (words pass|words dump|money votes|km votes|timing)/.test(m.text())) console.log("   ", m.text().slice(0, 4000)); });
  if (process.env.DEBUG_SCS) await page.addInitScript(() => { window.__NVU_OCR_DEBUG = true; });
  await page.goto(`${origin}/`);
  const read = (spec, options) => page.evaluate(([spec, options]) => window.runScs("/print.jpg", "ETS2", spec, options), [spec ?? null, options ?? null]);
  const norm = (text) => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const complete = (r) => r && r.origin === "Porto" && /^gij/.test(norm(r.destination)) && r.distanceKm === 618 && r.sourceDistanceUnit === "km" && r.value === "10.595,00";

  // 1) print original
  const original = (await read()).result;
  assert(original, "o OCR devolveu resultado");
  assert.equal(original.origin, "Porto");
  assert.equal(original.destination, "Gijon");
  assert.equal(original.distanceKm, 618, "km da viagem");
  assert.equal(original.sourceDistanceUnit, "km");
  assert.equal(original.value, "10.595,00", "Total € 10.595 (nunca o XP 1.026)");

  // 2) outras resoluções, barras, compressão e brilho: precisam ler tudo
  const mustRead = {
    "1920x1080": { w: 1920, h: 1080 },
    "1600x900": { w: 1600, h: 900 },
    "1366x768": { w: 1366, h: 768 },
    "20:9 com barras": { w: 1920, h: 1080, canvasW: 2400, canvasH: 1080 },
    "JPEG qualidade 35": { quality: 0.35 },
    "mais escuro": { filter: "brightness(0.65)" },
    "mais claro": { filter: "brightness(1.35)" },
  };
  for (const [label, spec] of Object.entries(mustRead)) {
    const { result } = await read(spec);
    assert(complete(result), `${label}: leitura incompleta ou errada: ${JSON.stringify(result)}`);
  }

  // 3) imagens ruins (baixa resolução, borrada): pode não ler, mas NUNCA devolver dado errado
  const mayFail = { "960x540": { w: 960, h: 540 }, "854x480": { w: 854, h: 480 }, "borrada": { filter: "blur(1.1px)" } };
  for (const [label, spec] of Object.entries(mayFail)) {
    const { result } = await read(spec);
    if (result) {
      assert(result.value === null || result.value === "10.595,00", `${label}: valor errado devolvido: ${result.value}`);
      assert(result.distanceKm === null || result.distanceKm === 618, `${label}: km errado devolvido: ${result.distanceKm}`);
    }
  }

  // 4) nunca fica preso: cancelada devolve na hora; orçamento de tempo estourado devolve só o confirmado
  const aborted = await page.evaluate(async () => {
    const controller = new AbortController(); controller.abort();
    return window.runScs("/print.jpg", "ETS2", null, { signal: controller.signal });
  });
  assert.equal(aborted.result, null, "leitura cancelada não devolve dado");
  assert(aborted.ms < 1500, `cancelamento demorou ${aborted.ms} ms`);
  const noBudget = await page.evaluate(() => window.runScs("/print.jpg", "ETS2", null, { deadlineMs: 1 }));
  assert(noBudget.ms < 4000, `sem orçamento a leitura demorou ${noBudget.ms} ms`);
  if (noBudget.result) assert(noBudget.result.value === null || noBudget.result.value === "10.595,00");

  console.log("SCS_BUS_OCR_PASS: Porto → Gijon, 618 km, 10.595,00 no original e em 7 variações; imagens ruins nunca dão dado errado; cancelar/estourar tempo não prende.");
} finally { await browser.close(); await new Promise((resolve) => server.close(resolve)); }
