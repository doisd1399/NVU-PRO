import fs from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

// Estrela de abertura do Acesso (public/assets/entry/estrela.webp): a luz que a cena ao vivo põe na imagem, com brilho e anéis.
// As imagens de saída viram transparência (o que a luz soma à paisagem) e são salvas em 840 px.
//   node scripts/build-entry-star.mjs <pasta>   grava com.png e sem.png (a cena com e sem a estrela, estrela no meio)
const out = process.argv[2];
const bundle = await build({ stdin: { resolveDir: process.cwd(), loader: "ts", contents: `import {createGuideScene} from "./src/components/driver/guide/scene";import {entryFrame,entryPose,divider} from "./src/components/entry/layout";
(window as any).__star=async(w:number,h:number,k:number)=>{const f=entryFrame(w,h),c=document.createElement("canvas");c.width=f.w*k;c.height=f.h*k;c.getContext("webgl2",{alpha:true,antialias:true,preserveDrawingBuffer:true});
 const S=(await createGuideScene(c,{split:true}))!,i=new Image();i.src="/serra-"+(f.format==="v"?"v":"h")+".webp";await i.decode();await S.photo(await createImageBitmap(i));
 const p=entryPose(f,{screen:"acesso",options:false,sides:{admin:true,driver:true},current:"",focus:""},2.124,[.5,.55]),[nx,ny,nd]=divider(f,p.axis),v=f.format==="v",d=f.format==="d",tall=p.truck[3];
 const go=(on:boolean)=>{S.draw({w:f.w,h:f.h,k,t:0,foto:p.road,foto2:p.truck,div:[nx,ny,nd,v?58:d?110:60],lum:p.lum,soft:v?235:d?110:60,borda:[80/tall,70/tall],faixa:[0,1],corre:false,dia:[0,0],wipe:[0,0,0],clear:[-3,-2,f.h+400,-1],foco:0,win:[0,0,1,1],winF:[.2,.5],txt:f.h+200,lente:0,pl:new Float32Array(20),plA:new Float32Array(15),
  e:{x:p.star.x,y:on?p.star.y:-4000,r:p.star.r,vx:0,vy:0,yaw:.38,pit:.12,rol:0,abre:0,tor:0,al:on?1:0,aneis:p.star.aneis,bolha:0,arco:0,luz:on?p.star.luz:0,alc:p.star.alc,glow:1,carga:0,turn:0,spin:0},onda:[0,0,0,0],farol:[0,0],vel:.55,exp:0,tr:Array(42).fill(0),espelho:0,veu:1,rev:[0,0,4000,1],neb:0} as any);return c.toDataURL("image/png");};
 go(true);const a=go(true);go(false);return [a,go(false),f,p];};` }, bundle: true, write: false, format: "iife" });
const browser = await chromium.launch({ args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), page = await browser.newPage();
await page.route("**/*", async r => { const n = new URL(r.request().url()).pathname; return n.endsWith(".webp") ? r.fulfill({ body: await fs.readFile("public/assets/entry" + n), contentType: "image/webp" }) : r.fulfill({ body: "<!doctype html>", contentType: "text/html" }); });
await page.goto("http://127.0.0.1:43999/"); await page.addScriptTag({ content: bundle.outputFiles[0].text });
for (const [name, w, h] of [["v", 412, 880], ["h", 915, 412], ["d", 1440, 810]]) {
  const [a, b, f, p] = await page.evaluate(([w, h]) => window.__star(w, h, 2), [w, h]);
  for (const [n, u] of [["com", a], ["sem", b]]) await fs.writeFile(`${out}/${name}-${n}.png`, Buffer.from(u.split(",")[1], "base64"));
  await fs.writeFile(`${out}/${name}.json`, JSON.stringify({ f, p }));
}
await browser.close();
