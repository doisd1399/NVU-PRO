import fs from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

// Imagens de abertura da entrada (public/assets/entry/mar/aberta-* e estrela-*): a Serra do Mar e o cristal que a cena ao vivo desenha,
// no instante em que ela começa, em quatro horas do dia. O cristal reflete sempre a mesma imagem (reflexo.webp): é um por formato. Quando o desenho vivo entra por cima, nada muda de lugar.
//   node scripts/build-entry-scene.mjs
const MAR = "public/assets/entry/mar", bundle = await build({ stdin: { resolveDir: process.cwd(), loader: "ts", contents: `
import {createLoneStar} from "./src/components/driver/guide/scene";import {entryFrame,entryPose,wideRoad,HOME_VIEW,PLATE} from "./src/components/entry/layout";
import {createSea} from "./src/components/entry/serra/scene";import {EXTRA_SKY} from "./src/components/entry/serra/size";import {PERIODS} from "./src/components/entry/serra/light";import {START} from "./src/components/entry/live";
const w=window as any,get=(src:string)=>fetch(src),gl=(c:HTMLCanvasElement,antialias:boolean)=>c.getContext("webgl2",{alpha:true,antialias,preserveDrawingBuffer:true})!;w.__periods=Object.keys(PERIODS);
w.__make=async(road:"v"|"h",period:keyof typeof PERIODS,wide:number,high:number)=>{
 const f=entryFrame(wide,high),[x,y,lw,lh]=wideRoad(f),extra=EXTRA_SKY[road],p=entryPose(f,HOME_VIEW,2,[.5,.5]).star,c=document.createElement("canvas");c.width=PLATE[road].w;c.height=Math.round(PLATE[road].h*(1+extra));
 const sea=(await createSea(gl(c,true),get("/assets/traffic/frota.bin").then(r=>r.arrayBuffer()),n=>get("/assets/entry/mar/"+n+".webp").then(r=>r.blob())))!;if(!await sea.prepare(road,PERIODS[period]))throw new Error("paisagem");
 sea.draw({t:START[road],plate:[lw,lh],window:[-x,-y,f.w,f.h],see:[0,0,1,1],star:[p.x-x,p.y-y,p.alc,p.luz]});const open=c.toDataURL("image/webp",.84);
 const land=await get("/assets/entry/mar/reflexo.webp").then(r=>r.blob()).then(b=>createImageBitmap(b)),s=document.createElement("canvas"),star=(await createLoneStar(gl(s,false),land))!,side=p.r*8;
 star({side,r:p.r,k:720/side,t:0,yaw:.5*Math.sin(.86),pit:.13*Math.sin(1.18),rol:0,abre:0,aneis:1,land:[x-p.x+side/2,y-lh*extra-p.y+side/2,lw,lh*(1+extra)]});return [open,s.toDataURL("image/webp",.9)];};` }, bundle: true, write: false, format: "iife" });
const browser = await chromium.launch({ args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), page = await browser.newPage();
page.on("console", m => { if (["warning", "error"].includes(m.type())) console.log(m.text()); });
await page.route("**/*", async r => { const n = new URL(r.request().url()).pathname; return n.startsWith("/assets/") ? r.fulfill({ body: await fs.readFile("public" + n), contentType: n.endsWith(".webp") ? "image/webp" : "application/octet-stream" }) : r.fulfill({ body: "<!doctype html>", contentType: "text/html" }); });
await page.goto("http://127.0.0.1:43999/"); await page.addScriptTag({ content: bundle.outputFiles[0].text });
for (const period of await page.evaluate(() => window.__periods)) for (const [road, w, h] of [["v", 407, 904], ["h", 1440, 810]]) {
  const urls = await page.evaluate(a => window.__make(...a), [road, period, w, h]);
  await Promise.all([`aberta-${road}-${period}`, `estrela-${road}`].map((name, i) => fs.writeFile(`${MAR}/${name}.webp`, Buffer.from(urls[i].split(",")[1], "base64"))));
}
await browser.close();
