import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

// A Serra do Mar viva (entrada e NVU Intelligence) sem piscar: em passos de 2 ms quase nada muda na tela, então um ponto que acende e
// apaga (ou o contrário) de um quadro para o outro é cintilação, não movimento. Confere também que os veículos só existem na estrada e que
// a imagem de abertura é o primeiro quadro ao vivo.
// A placa daqui perdoa contas sem resultado (potência de número negativo); as de verdade pintam branco. O teste desenha também com uma
// que não perdoa: nada pode mudar em relação à que perdoa.
// A abertura é comparada nos tamanhos em que o app desenha de verdade: o celular em pé (orçamento de 2 milhões de pontos) e o monitor de 1920.
const SIZE = { v: [480, 1196], h: [1000, 757] }, REAL = { v: [900, 2242], h: [1920, 1454] }, LIMIT = 60;
const bundle = await build({ stdin: { resolveDir: process.cwd(), loader: "ts", contents: `import {createSea} from "./src/components/entry/serra/scene";import {createCars} from "./src/components/entry/serra/cars";import {lightAt,mapsOf,PERIODS} from "./src/components/entry/serra/light";
import {PLACES} from "./src/components/entry/serra/places";import {EXTRA_SKY} from "./src/components/entry/serra/size";import {entryFrame,entryPose,wideRoad,HOME_VIEW} from "./src/components/entry/layout";import {START} from "./src/components/entry/live";
const get=(s:string)=>fetch(s),fleet=()=>get("/assets/traffic/frota.bin").then(r=>r.arrayBuffer()),file=(n:string)=>get("/assets/entry/mar/"+n+".webp").then(r=>r.blob()),canvas=(w:number,h:number)=>{const c=document.createElement("canvas");c.width=w;c.height=h;return c;};
const loose=WebGL2RenderingContext.prototype.shaderSource,strict=function(this:any,shader:any,code:string){return loose.call(this,shader,code.replace("precision highp float;","precision highp float;float rigor(float a,float b){return a<0.?1000.:pow(a,b);}\\n#define pow rigor\\n"));};
const glOf=(c:HTMLCanvasElement)=>c.getContext("webgl2",{alpha:true,antialias:true,preserveDrawingBuffer:true})!;
(window as any).__steady=async(road:"v"|"h",W:number,H:number)=>{
 const f=road==="v"?entryFrame(407,904):entryFrame(1440,810),[x,y,lw,lh]=wideRoad(f),p=entryPose(f,HOME_VIEW,2,[.5,.5]).star,star=[p.x-x,p.y-y,p.alc,p.luz],make=async(how:any)=>{WebGL2RenderingContext.prototype.shaderSource=how;const c=canvas(W,H),sea=(await createSea(glOf(c),fleet(),file))!;return {c,sea,draw:(t:number)=>sea.draw({t,plate:[lw,lh],see:[0,0,1,1],star})};},easy=await make(loose),hard=await make(strict);
 const g=canvas(W,H).getContext("2d",{willReadFrequently:true})!,seen=(from:CanvasImageSource)=>{g.drawImage(from,0,0,W,H);return g.getImageData(0,0,W,H).data;},T0=START[road],out:any={wild:0,blink:{}};
 for(const period of ["dia","tarde","noite"] as const){for(const s of [easy,hard])if(!await s.sea.prepare(road,PERIODS[period]))throw new Error("paisagem");
  for(const t of [0,23.7]){easy.draw(T0+t);hard.draw(T0+t);const a=seen(easy.c),b=seen(hard.c);for(let k=0;k<a.length;k+=4)if(Math.abs(a[k]-b[k])>6)out.wild++;}
  // cintilação
  let A:any=null,B:any=null,sum=0,n=0;
  for(let i=0;i<12;i++){hard.draw(T0+i*.002);const d=seen(hard.c),L=new Uint8Array(W*H);for(let k=0,j=0;k<L.length;k++,j+=4)L[k]=(d[j]*77+d[j+1]*150+d[j+2]*29)>>8;
   if(A&&B){n++;for(let k=0;k<L.length;k++){const a=B[k]-A[k],e=B[k]-L[k];if(a*e>0&&Math.min(Math.abs(a),Math.abs(e))>22)sum++;}}A=B;B=L;}
  out.blink[period]=Math.round(sum/n);}
 WebGL2RenderingContext.prototype.shaderSource=loose;return out;};
// A imagem de abertura contra o primeiro quadro ao vivo.
(window as any).__open=async(road:"v"|"h",W:number,H:number)=>{
 const f=road==="v"?entryFrame(407,904):entryFrame(1440,810),[x,y,lw,lh]=wideRoad(f),p=entryPose(f,HOME_VIEW,2,[.5,.5]).star,c=canvas(W,H),sea=(await createSea(glOf(c),fleet(),file))!,g=canvas(W,H).getContext("2d",{willReadFrequently:true})!,seen=(from:CanvasImageSource)=>{g.drawImage(from,0,0,W,H);return g.getImageData(0,0,W,H).data;},off:any={};
 for(const period of ["dia","tarde","noite"] as const){if(!await sea.prepare(road,PERIODS[period]))throw new Error("paisagem");sea.draw({t:START[road],plate:[lw,lh],see:[0,0,1,1],star:[p.x-x,p.y-y,p.alc,p.luz]});
  const live=seen(c),image=new Image();image.src="/assets/entry/mar/aberta-"+road+"-"+period+".webp";await image.decode();const still=seen(image);let sum=0;for(let k=0;k<live.length;k+=4)sum+=Math.abs(live[k+1]-still[k+1]);off[period]=+(sum/(live.length/4)).toFixed(2);}
 return off;};
// O rastro de todos os veículos em três minutos: só pode haver estrada. Um pedaço longe dela é um veículo que aparece através do morro.
(window as any).__trail=async(road:"v"|"h",W:number,H:number)=>{
 const c=canvas(W,H),gl=glOf(c),cars=(await createCars(gl,fleet()))!,place=PLACES[road],e=EXTRA_SKY[road],vp=place.vp.map((n,i)=>i%4===1?(n-e*place.vp[i+2])/(1+e):n),image=await createImageBitmap(await file(mapsOf(road)[1]),{premultiplyAlpha:"none",colorSpaceConversion:"none"}),far=gl.createTexture()!;
 gl.bindTexture(gl.TEXTURE_2D,far);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);for(const [n,v] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,n,v);
 const M=cars.roadAt(place,far),light=lightAt(PERIODS.dia),px=new Uint8Array(W*H*4),on=new Uint8Array(W*H),line:number[][]=[];place.x.forEach((X,i)=>{const P=[X,place.y0+i,place.z[i]+.6,1],q=(j:number)=>vp[j]*P[0]+vp[4+j]*P[1]+vp[8+j]*P[2]+vp[12+j],w=q(3);if(w>2)line.push([(q(0)/w*.5+.5)*W,(q(1)/w*.5+.5)*H,Math.hypot(vp[0],vp[4],vp[8])/2/w*W]);});
 for(let t=0;t<180;t+=1){gl.viewport(0,0,W,H);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);cars.draw(M,{w:W,h:H,extra:e,vp,t,light,star:0} as any);gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,px);for(let k=0;k<on.length;k++)if(px[k*4+3]>225)on[k]=1;}
 let astray=0,all=0;for(let k=0;k<on.length;k++)if(on[k]){all++;const a=k%W,b=(k/W)|0;if(!line.some(([X,Y,m])=>Math.abs(a-X)<m*3.4+3&&b>Y-m*3.2-3&&b<Y+m*3.6+3))astray++;}
 return {all,astray};};` }, bundle: true, write: false, format: "iife" });
const browser = await chromium.launch({ args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const result = await Promise.all(["v", "h"].map(async road => {
  const page = await browser.newPage(); page.on("console", m => { if (m.type() === "error") console.log(m.text()); });
  await page.route("**/*", async route => {
    const { pathname } = new URL(route.request().url()), file = `public${pathname}`;
    return pathname === "/" ? route.fulfill({ body: "<!doctype html>", contentType: "text/html" }) : route.fulfill({ body: await fs.readFile(file), contentType: file.endsWith(".webp") ? "image/webp" : "application/octet-stream" });
  });
  await page.goto("http://127.0.0.1:43999/"); await page.addScriptTag({ content: bundle.outputFiles[0].text });
  return [road, { trail: await page.evaluate(a => window.__trail(...a), [road, ...SIZE[road]]), ...await page.evaluate(a => window.__steady(...a), [road, ...SIZE[road]]), off: await page.evaluate(a => window.__open(...a), [road, ...REAL[road]]) }];
}));
await browser.close();
for (const [road, r] of result) console.log(`traffic-steady ${road}:`, JSON.stringify(r));
for (const [road, r] of result) {
  assert(r.trail.all > 2000, `${road}: a estrada está vazia`); assert(r.trail.astray < 12, `${road}: veículo fora da estrada (${r.trail.astray} pontos)`);
  assert.equal(r.wild, 0, `${road}: ${r.wild} pontos com conta sem resultado, que uma placa de verdade pinta de branco`);
  for (const [period, n] of Object.entries(r.off)) assert(n < 3, `${road} ${period}: a imagem de abertura não é o primeiro quadro (diferença média ${n})`);
  for (const [period, n] of Object.entries(r.blink)) assert(n < LIMIT, `${road} ${period}: ${n} pontos cintilando por quadro`);
}
console.log("traffic-steady: PASS");
