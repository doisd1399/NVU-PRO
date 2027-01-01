// O cristal da entrada não pode estourar no branco, seja qual for a paisagem em volta dele: um pôr do sol refletido já o deixou assim.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

const bundle = await build({ stdin: { resolveDir: process.cwd(), loader: "ts", contents: `import {createLoneStar} from "./src/components/driver/guide/scene";
(window as any).white=async(view:string)=>{const c=document.createElement("canvas"),land=await createImageBitmap(await(await fetch(view)).blob(),{resizeWidth:270,resizeHeight:672}),draw=(await createLoneStar(c.getContext("webgl2",{alpha:true,preserveDrawingBuffer:true})!,land))!,side=150,small=document.createElement("canvas");small.width=small.height=60;const x=small.getContext("2d",{willReadFrequently:true})!;let worst=0;
for(let i=0;i<8;i++){const t=i*2.1;draw({side,r:38,k:2,land:[-130,-130,620,1540],t,yaw:.5*Math.sin(t*.75+.86),pit:.13*Math.sin(t*.53+1.18),rol:0,abre:0,aneis:1});x.clearRect(0,0,60,60);x.drawImage(c,c.width*.25,c.height*.25,c.width*.5,c.height*.5,0,0,60,60);const p=x.getImageData(0,0,60,60).data;let solid=0,white=0;for(let j=0;j<p.length;j+=4)if(p[j+3]>250){solid++;if(p[j]>225&&p[j+1]>225)white++;}worst=Math.max(worst,white/solid);}
return worst;};` }, bundle: true, write: false, format: "iife" });
const browser = await chromium.launch({ args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), page = await browser.newPage();
await page.route("**/*", async r => { const n = new URL(r.request().url()).pathname; return n.startsWith("/assets/") ? r.fulfill({ body: await fs.readFile("public" + n), contentType: "image/webp" }) : r.fulfill({ body: "<!doctype html>", contentType: "text/html" }); });
await page.goto("http://127.0.0.1:43997/"); await page.addScriptTag({ content: bundle.outputFiles[0].text });
const seen = [];
for (const name of ["reflexo", "aberta-v-amanhecer", "aberta-v-dia", "aberta-v-tarde", "aberta-v-noite"]) { const share = await page.evaluate(view => window.white(view), `/assets/entry/mar/${name}.webp`); seen.push(`${name} ${Math.round(share * 100)}%`); assert(share > 0 && share < .2, `cristal esbranquiçado com ${name}: ${Math.round(share * 100)}% de branco`); }
await browser.close();
console.log("entry-star: PASS branco no cristal —", seen.join(", "));
