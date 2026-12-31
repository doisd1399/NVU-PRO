import fs from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

// Imagem de abertura do tráfego: os veículos 3D no instante em que a cena ao vivo começa (TRAFFIC_STILL), sobre fundo transparente.
// Recortar o PNG na caixa de still.ts e salvar em public/assets/traffic/trafego-<modo>.webp (qualidade 90).
//   node scripts/build-traffic-poster.mjs <pasta> [segundo ...]   grava <modo>-<segundo>.png no tamanho da paisagem
const [out, ...at] = process.argv.slice(2), SIZE = { v: [1080, 2280], h: [2414, 1391] };
const bundle = await build({ stdin: { resolveDir: process.cwd(), loader: "ts", contents: `import {createTraffic} from "./src/components/traffic/traffic";import {TRAFFIC_STILL} from "./src/components/traffic/still";
  (window as any).__start={v:TRAFFIC_STILL.v.start,h:TRAFFIC_STILL.h.start};(window as any).__bake=async(mode:any,w:number,h:number,times:number[])=>{const c=document.createElement("canvas");c.width=w;c.height=h;
  const gl=c.getContext("webgl2",{alpha:true,antialias:true,preserveDrawingBuffer:true})!,T=await createTraffic(gl,{over:true}),list:string[]=[];
  for(const t of times){gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);T!.draw({mode,w,h,k:1,land:[0,0,w,h],lum:1,t,star:.6,show:1});list.push(c.toDataURL("image/png"));}return list;};` }, bundle: true, write: false, format: "iife" });
const browser = await chromium.launch({ args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), page = await browser.newPage();
await page.route("**/*", async r => r.request().url().endsWith(".bin") ? r.fulfill({ body: await fs.readFile("public/assets/traffic/frota.bin") }) : r.fulfill({ body: "<!doctype html>", contentType: "text/html" }));
await page.goto("http://127.0.0.1:43999/"); await page.addScriptTag({ content: bundle.outputFiles[0].text });
const start = await page.evaluate(() => window.__start);
for (const mode of ["v", "h"]) {
  const times = at.length ? at.map(Number) : [start[mode]], list = await page.evaluate(([m, w, h, t]) => window.__bake(m, w, h, t), [mode, ...SIZE[mode], times]);
  for (const [i, url] of list.entries()) await fs.writeFile(`${out}/${mode}-${times[i]}.png`, Buffer.from(url.split(",")[1], "base64"));
}
await browser.close();
