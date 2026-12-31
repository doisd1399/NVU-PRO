import fs from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

// Estrela de abertura da entrada (public/assets/entry/estrela-v.webp e -h.webp): o mesmo cristal que a cena ao vivo desenha
// (createLoneStar), no instante em que ela começa, transparente. Ao entrar por cima, o desenho vivo não muda nada na tela.
//   node scripts/build-entry-star.mjs
const bundle = await build({ stdin: { resolveDir: process.cwd(), loader: "ts", contents: `import {createLoneStar} from "./src/components/driver/guide/scene";import {entryFrame,entryPose,wideRoad,HOME_VIEW} from "./src/components/entry/layout";
(window as any).__star=async(w:number,h:number)=>{const f=entryFrame(w,h),i=new Image();i.src="/serra-v.webp";await i.decode();const land=await createImageBitmap(i,{resizeWidth:270,resizeHeight:570});
 const c=document.createElement("canvas"),draw=(await createLoneStar(c.getContext("webgl2",{alpha:true,antialias:false,preserveDrawingBuffer:true})!,land))!;
 const p=entryPose(f,HOME_VIEW,2,[.5,.5]).star,side=p.r*8,k=720/side,[x,y,lw,lh]=wideRoad(f);
 draw({side,r:p.r,k,t:0,yaw:.5*Math.sin(.86),pit:.13*Math.sin(1.18),rol:0,abre:0,aneis:1,land:[x-p.x+side/2,y-p.y+side/2,lw,lh]});return c.toDataURL("image/webp",.9);};` }, bundle: true, write: false, format: "iife" });
const browser = await chromium.launch({ args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), page = await browser.newPage();
await page.route("**/*", async r => { const n = new URL(r.request().url()).pathname; return n.endsWith(".webp") ? r.fulfill({ body: await fs.readFile("public/assets/entry" + n), contentType: "image/webp" }) : r.fulfill({ body: "<!doctype html>", contentType: "text/html" }); });
await page.goto("http://127.0.0.1:43999/"); await page.addScriptTag({ content: bundle.outputFiles[0].text });
for (const [road, w, h] of [["v", 407, 904], ["h", 1440, 810]]) {
  const url = await page.evaluate(([w, h]) => window.__star(w, h), [w, h]);
  await fs.writeFile(`public/assets/entry/estrela-${road}.webp`, Buffer.from(url.split(",")[1], "base64"));
}
await browser.close();
