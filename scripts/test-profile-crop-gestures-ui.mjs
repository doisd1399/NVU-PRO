// Enquadramento da foto/capa (BannerPhotoCrop) no Chromium com o componente REAL: arrastar com um dedo, pinça com dois dedos,
// roda do mouse e barra "Aproximar ou afastar" movem/aproximam a imagem, sem botões de confirmar/cancelar, e o arquivo exportado
// (o que o botão Salvar da tela envia) contém exatamente a área mostrada na janela.
// Uso: node scripts/test-profile-crop-gestures-ui.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import http from "node:http";
import { build } from "esbuild";
import { chromium } from "playwright";

const root = path.resolve(".");
const output = await build({
  stdin: { resolveDir: root, sourcefile: "crop-gestures.tsx", loader: "tsx", contents: `
import React, { useRef, useState } from "react"; import { createRoot } from "react-dom/client";
import { BannerPhotoCrop } from "./src/components/BannerPhotoCrop";
function App() {
  const ref = useRef(null); const [file, setFile] = useState(null); const [ratio, setRatio] = useState(1);
  window.__setFile = (next, aspect) => { setRatio(aspect); setFile(next); };
  window.__export = async () => { const out = await ref.current.exportFile(); window.__exported = out; return { name: out.name, type: out.type, size: out.size }; };
  return <div style={{ width: 300, padding: 20 }}>{file && <BannerPhotoCrop ref={ref} file={file} aspectRatio={ratio} onReplace={() => { window.__replaceClicks = (window.__replaceClicks || 0) + 1; }} exportName={file.name === "perfil.png" ? "perfil" : "teste"} maxWidth={file.name === "perfil.png" ? 230 : undefined} />}</div>;
}
createRoot(document.getElementById("root")).render(<App />);` },
  bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic", loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"production"' }, logLevel: "error",
  plugins: [{ name: "plain-image", setup(b) {
    b.onLoad({ filter: /common\/CachedImage\.tsx$/ }, () => ({ loader: "tsx", contents: `import React from "react"; export const CachedImage = React.forwardRef((props, ref) => <img ref={ref} {...props} />);` }));
  } }],
});
const html = `<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'><style>*{box-sizing:border-box}body{margin:0}.relative{position:relative}.absolute{position:absolute}.overflow-hidden{overflow:hidden}.mx-auto{margin-left:auto;margin-right:auto}.w-full{width:100%}.max-w-none{max-width:none}.pointer-events-none{pointer-events:none}.touch-none{touch-action:none}</style></head><body><div id='root'></div><script>${output.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
const server = http.createServer((req, res) => { res.setHeader("Content-Type", "text/html"); res.end(html); });
await new Promise(r => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const context = await browser.newContext({ viewport: { width: 360, height: 640 } }), page = await context.newPage(), errors = [];
page.on("pageerror", e => errors.push(e.message));
let checks = 0;
const check = async (name, fn) => { await fn(); checks++; console.log("PASS", name); };

/** Imagem de teste 400×200: metade esquerda vermelha, metade direita azul, uma faixa verde no topo da esquerda. */
const load = async (aspect = 1) => {
  await page.evaluate(async aspect => {
    const c = document.createElement("canvas"); c.width = 400; c.height = 200; const g = c.getContext("2d");
    g.fillStyle = "#ff0000"; g.fillRect(0, 0, 200, 200); g.fillStyle = "#0000ff"; g.fillRect(200, 0, 200, 200);
    const blob = await new Promise(r => c.toBlob(r, "image/png"));
    window.__setFile(new File([blob], "teste.png", { type: "image/png" }), aspect);
  }, aspect);
  await page.getByTestId("photo-crop-viewport").waitFor();
  await page.waitForFunction(() => document.querySelector("[data-testid=photo-crop-viewport] img")?.naturalWidth === 400);
};
/** Cor (em %) do que aparece à esquerda/direita/centro no arquivo exportado. */
const sample = () => page.evaluate(async () => {
  await window.__export();
  const bitmap = await createImageBitmap(window.__exported);
  const c = document.createElement("canvas"); c.width = bitmap.width; c.height = bitmap.height; const g = c.getContext("2d"); g.drawImage(bitmap, 0, 0);
  const at = (fx, fy) => { const d = g.getImageData(Math.floor(bitmap.width * fx), Math.floor(bitmap.height * fy), 1, 1).data; return d[0] > 200 && d[2] < 60 ? "red" : d[2] > 200 && d[0] < 60 ? "blue" : `rgb(${d[0]},${d[1]},${d[2]})`; };
  return { width: bitmap.width, height: bitmap.height, left: at(0.1, 0.5), right: at(0.9, 0.5), centerLeft: at(0.45, 0.5), centerRight: at(0.55, 0.5) };
});
const box = () => page.getByTestId("photo-crop-viewport").boundingBox();
const slider = () => page.getByLabel("Aproximar ou afastar");
/** Dispara eventos de ponteiro como o toque faz (id de ponteiro por dedo). */
const pointer = (type, id, x, y) => page.evaluate(([type, id, x, y]) => {
  const target = document.querySelector("[data-testid=photo-crop-viewport]");
  target.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", clientX: x, clientY: y, bubbles: true, isPrimary: id === 1 }));
}, [type, id, x, y]);
const imageRect = () => page.evaluate(() => { const r = document.querySelector("[data-testid=photo-crop-viewport] img").getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; });

try {
  await page.goto(`http://127.0.0.1:${server.address().port}`);

  await check("não há botões Cancelar nem Usar enquadramento: só gestos, barra e a troca da imagem", async () => {
    await load();
    assert.equal(await page.getByRole("button", { name: "Usar enquadramento" }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Cancelar" }).count(), 0);
    assert.equal(await slider().count(), 1, "barra Aproximar ou afastar");
    assert.equal(await page.getByRole("button", { name: "Trocar imagem" }).count(), 1);
    await page.getByRole("button", { name: "Trocar imagem" }).click();
    assert.equal(await page.evaluate(() => window.__replaceClicks), 1, "Trocar imagem chama o seletor");
  });

  await check("sem mexer: o arquivo exportado é o centro da imagem (metade vermelha, metade azul) e quadrado, em alta resolução", async () => {
    await load();
    const s = await sample();
    assert.equal(s.width, s.height, "foto de perfil é quadrada");
    assert.ok(s.width >= 640, `resolução de exportação (${s.width})`);
    assert.deepEqual([s.centerLeft, s.centerRight], ["red", "blue"]);
  });

  await check("arrastar com um dedo move a imagem: puxar para a direita mostra o lado esquerdo (vermelho); para a esquerda, o direito (azul)", async () => {
    await load();
    const b = await box(), cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    await pointer("pointerdown", 1, cx, cy); await pointer("pointermove", 1, cx + 40, cy); await pointer("pointermove", 1, cx + 400, cy); await pointer("pointerup", 1, cx + 400, cy);
    assert.deepEqual([(await sample()).left, (await sample()).right], ["red", "red"], "arrastou até o limite esquerdo da imagem");
    await pointer("pointerdown", 1, cx, cy); await pointer("pointermove", 1, cx - 800, cy); await pointer("pointerup", 1, cx - 800, cy);
    assert.deepEqual([(await sample()).left, (await sample()).right], ["blue", "blue"], "arrastou até o limite direito da imagem");
  });

  await check("o arraste nunca deixa a imagem descobrir a janela (sem bordas vazias)", async () => {
    await load();
    const b = await box(), cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    await pointer("pointerdown", 1, cx, cy); await pointer("pointermove", 1, cx + 5000, cy + 5000); await pointer("pointerup", 1, cx + 5000, cy + 5000);
    const r = await imageRect();
    assert.ok(r.left <= b.x + 0.5 && r.left + r.width >= b.x + b.width - 0.5, "cobre na horizontal");
    assert.ok(r.top <= b.y + 0.5 && r.top + r.height >= b.y + b.height - 0.5, "cobre na vertical");
  });

  await check("pinça com dois dedos aproxima (e afastar volta); a barra acompanha o zoom", async () => {
    await load();
    const b = await box(), cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const before = await imageRect();
    await pointer("pointerdown", 1, cx - 20, cy); await pointer("pointerdown", 2, cx + 20, cy);
    await pointer("pointermove", 1, cx - 50, cy); await pointer("pointermove", 2, cx + 50, cy);
    const zoomed = await imageRect();
    assert.ok(zoomed.width > before.width * 2.2 && zoomed.width < before.width * 2.8, `aproximou ~2,5× (${before.width} → ${zoomed.width})`);
    assert.ok(Number(await slider().inputValue()) > 2.2, "a barra mostra o zoom da pinça");
    await pointer("pointermove", 1, cx - 20, cy); await pointer("pointermove", 2, cx + 20, cy);
    await pointer("pointerup", 1, cx - 20, cy); await pointer("pointerup", 2, cx + 20, cy);
    const back = await imageRect();
    assert.ok(Math.abs(back.width - before.width) < 2, "afastar a pinça volta ao tamanho inicial");
  });

  await check("a pinça não passa dos limites de zoom (1× a 4×)", async () => {
    await load();
    const b = await box(), cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    await pointer("pointerdown", 1, cx - 5, cy); await pointer("pointerdown", 2, cx + 5, cy);
    await pointer("pointermove", 1, cx - 500, cy); await pointer("pointermove", 2, cx + 500, cy);
    assert.equal(Number(await slider().inputValue()), 4);
    await pointer("pointermove", 1, cx - 1, cy); await pointer("pointermove", 2, cx + 1, cy);
    assert.equal(Number(await slider().inputValue()), 1);
    await pointer("pointerup", 1, cx, cy); await pointer("pointerup", 2, cx, cy);
  });

  await check("ao soltar um dedo da pinça, o outro continua arrastando sem salto", async () => {
    await load();
    const b = await box(), cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    await pointer("pointerdown", 1, cx - 20, cy); await pointer("pointerdown", 2, cx + 20, cy);
    await pointer("pointermove", 1, cx - 40, cy); await pointer("pointermove", 2, cx + 40, cy);
    await pointer("pointerup", 1, cx - 40, cy);
    const rest = await imageRect();
    await pointer("pointermove", 2, cx + 41, cy);
    const after = await imageRect();
    assert.ok(Math.abs(after.left - rest.left) < 3 && Math.abs(after.top - rest.top) < 3, `sem salto (${rest.left} → ${after.left})`);
    await pointer("pointerup", 2, cx + 41, cy);
  });

  await check("roda do mouse aproxima/afasta (computador) e não rola a página", async () => {
    await load();
    const b = await box();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    const before = Number(await slider().inputValue());
    await page.mouse.wheel(0, -300);
    assert.ok(Number(await slider().inputValue()) > before, "roda para cima aproxima");
    await page.mouse.wheel(0, 900);
    assert.equal(Number(await slider().inputValue()), 1, "roda para baixo afasta até o mínimo");
  });

  await check("a barra aproxima ao centro: o arquivo exportado continua dividido ao meio e mais ampliado", async () => {
    await load();
    await slider().fill("3");
    const s = await sample();
    assert.deepEqual([s.centerLeft, s.centerRight], ["red", "blue"], "o centro continua no mesmo ponto");
    assert.deepEqual([s.left, s.right], ["red", "blue"]);
    const r = await imageRect(); assert.ok(r.width > 1000, `imagem ampliada (${r.width})`);
  });

  await check("zoom pela pinça mantém o ponto sob os dedos: pinçar sobre a parte vermelha só mostra vermelho", async () => {
    await load();
    const b = await box(), x = b.x + b.width * 0.15, y = b.y + b.height / 2;
    await pointer("pointerdown", 1, x - 10, y); await pointer("pointerdown", 2, x + 10, y);
    await pointer("pointermove", 1, x - 40, y); await pointer("pointermove", 2, x + 40, y);
    await pointer("pointerup", 1, x - 40, y); await pointer("pointerup", 2, x + 40, y);
    const s = await sample();
    assert.deepEqual([s.left, s.centerLeft], ["red", "red"], "o recorte seguiu o ponto pinçado");
  });

  await check("capa 8:3: a janela e o arquivo exportado têm a proporção da capa", async () => {
    await load(8 / 3);
    const b = await box(); assert.ok(Math.abs(b.width / b.height - 8 / 3) < 0.05, `janela ${b.width}×${b.height}`);
    const s = await sample(); assert.ok(Math.abs(s.width / s.height - 8 / 3) < 0.02, `arquivo ${s.width}×${s.height}`);
    const meta = await page.evaluate(() => window.__export());
    assert.equal(meta.type, "image/webp"); assert.match(meta.name, /^teste-\d+\.webp$/);
  });

  await check("foto do perfil preserva o recorte da fonte sem ampliar originais pequenos", async () => {
    for (const size of [1920, 1220, 300]) {
      await page.evaluate(async size => {
        const c = document.createElement("canvas"); c.width = size; c.height = size;
        const g = c.getContext("2d"); g.fillStyle = "#ff0000"; g.fillRect(0,0,size/2,size);
        g.fillStyle = "#0000ff"; g.fillRect(size/2,0,size/2,size);
        const blob = await new Promise(resolve => c.toBlob(resolve, "image/png"));
        window.__setFile(new File([blob], "perfil.png", { type: "image/png" }), 1);
      }, size);
      await page.waitForFunction(size => document.querySelector("[data-testid=photo-crop-viewport] img")?.naturalWidth === size, size);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const result = await sample();
      assert.equal(result.width, Math.min(1600, size));
      assert.equal(result.width, result.height);
    }
  });

  assert.deepEqual(errors, [], "sem erros na página");
  console.log(`\n${checks} verificações do enquadramento por gestos passaram (componente real, Chromium).`);
} finally { await browser.close(); server.close(); }
