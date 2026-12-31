import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

// Tráfego 3D sem piscar: em passos de 2 ms quase nada muda na tela, então um ponto que acende e apaga (ou o contrário) de um quadro
// para o outro é cintilação, não movimento. Confere também que nenhum veículo é cortado na borda do canvas e que a imagem de abertura
// é o primeiro quadro ao vivo.
// A placa daqui perdoa contas sem resultado (potência de número negativo); as de verdade pintam branco. O teste desenha com uma placa que
// não perdoa: nada pode mudar em relação à que perdoa.
const SIZE = { v: [1080, 2280], h: [2414, 1391] }, LIMIT = 150;
const bundle = await build({ stdin: { resolveDir: process.cwd(), loader: "ts", contents: `import {createTraffic} from "./src/components/traffic/traffic";import {TRAFFIC_STILL} from "./src/components/traffic/still";
const canvas=(w:number,h:number)=>{const c=document.createElement("canvas");c.width=w;c.height=h;return c;},load=async(u:string)=>{const i=new Image();i.src=u;await i.decode();return i;};
const loose=WebGL2RenderingContext.prototype.shaderSource,strict=function(this:any,shader:any,code:string){return loose.call(this,shader,code.replace("precision highp float;","precision highp float;float rigor(float a,float b){return a<0.?1000.:pow(a,b);}\\n#define pow rigor\\n"));};
(window as any).__steady=async(mode:"v"|"h",W:number,H:number)=>{
 const still=TRAFFIC_STILL[mode],[x,y,w,h]=still.box.map((v,i)=>Math.round(v*(i%2?H:W))),c=canvas(W,H),soft=canvas(W,H),make=async(on:HTMLCanvasElement,how:any)=>{WebGL2RenderingContext.prototype.shaderSource=how;const gl=on.getContext("webgl2",{alpha:true,antialias:true,preserveDrawingBuffer:true})!,T=(await createTraffic(gl,{over:true}))!;
  return (t:number)=>{gl.viewport(0,0,W,H);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);T.draw({mode,w:W,h:H,k:1,land:[0,0,W,H],lum:1,t,star:.6,show:1});};},easy=await make(soft,loose),draw=await make(c,strict);
 const o=canvas(W,H),g=o.getContext("2d",{willReadFrequently:true})!,land=await load("/serra-"+mode+".webp");
 // conta sem resultado: o que a placa que não perdoa pinta a mais
 let wild=0;const seen=(from:HTMLCanvasElement)=>{g.clearRect(0,0,W,H);g.drawImage(from,0,0);return g.getImageData(0,0,W,H).data;};
 for(const t of [0,9.3,31.7,64.1]){draw(still.start+t);easy(still.start+t);const a=seen(c),b=seen(soft);for(let k=0;k<a.length;k+=4)if(Math.abs(a[k]-b[k])>6||Math.abs(a[k+3]-b[k+3])>6)wild++;}
 // fora da caixa não sobra nada
 let cut=0;for(const t of [5,26,51,83,119,143,171]){draw(still.start+t);g.clearRect(0,0,W,H);g.drawImage(c,0,0);g.clearRect(x,y,w,h);const d=g.getImageData(0,0,W,H).data;for(let k=3;k<d.length;k+=4)if(d[k]>24)cut++;}
 // a imagem de abertura
 const at=(from:CanvasImageSource)=>{g.globalAlpha=1;g.drawImage(land,0,0,W,H);from===c?g.drawImage(c,0,0):g.drawImage(from,x,y,w,h);return g.getImageData(x,y,w,h).data;};
 const poster=at(await load(still.src));draw(still.start);const live=at(c);let off=0;for(let k=0;k<live.length;k+=4)if(Math.abs(live[k+1]-poster[k+1])>40)off++;
 // cintilação
 let A:any=null,B:any=null,sum=0,n=0;
 for(let i=0;i<34;i++){draw(still.start+i*.002);const d=at(c),L=new Uint8Array(w*h);for(let k=0,j=0;k<L.length;k++,j+=4)L[k]=(d[j]*77+d[j+1]*150+d[j+2]*29)>>8;
  if(A&&B){n++;for(let k=0;k<L.length;k++){const a=B[k]-A[k],e=B[k]-L[k];if(a*e>0&&Math.min(Math.abs(a),Math.abs(e))>22)sum++;}}A=B;B=L;}
 return {wild,cut,off,blink:Math.round(sum/n)};};` }, bundle: true, write: false, format: "iife" });
// O rastro de todos os veículos em três minutos, num canvas menor: só pode haver estrada. Um pedaço solto no meio do morro é um veículo que
// já passou da crista e aparece através dele.
const trail = await build({ stdin: { resolveDir: process.cwd(), loader: "ts", contents: `import {createTraffic} from "./src/components/traffic/traffic";
(window as any).__trail=async(mode:"v"|"h",W:number,H:number)=>{const c=document.createElement("canvas"),w=c.width=Math.round(W/3),h=c.height=Math.round(H/3),gl=c.getContext("webgl2",{alpha:true,preserveDrawingBuffer:true})!,T=(await createTraffic(gl,{over:true}))!,px=new Uint8Array(w*h*4),on=new Uint8Array(w*h);
 for(let t=0;t<180;t+=.5){gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);T.draw({mode,w,h,k:1,land:[0,0,w,h],lum:1,t,star:.6,show:1});gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,px);for(let k=0;k<on.length;k++)if(px[k*4+3]>140)on[k]=1;}
 const parts:number[][]=[];for(let s=0;s<on.length;s++)if(on[s]===1){const q=[s];on[s]=2;let n=0,x=0,y=0;while(q.length){const k=q.pop()!,a=k%w,b=(k/w)|0;n++;x+=a;y+=b;for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){const u=a+i,v=b+j,m=v*w+u;if(u>=0&&u<w&&v>=0&&v<h&&on[m]===1){on[m]=2;q.push(m);}}}parts.push([n,Math.round(x/n*3),Math.round(H-y/n*3)]);}
 return parts.sort((a,b)=>b[0]-a[0]);};` }, bundle: true, write: false, format: "iife" });
const browser = await chromium.launch({ args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const result = await Promise.all(["v", "h"].map(async mode => {
  const page = await browser.newPage();
  await page.route("**/*", async route => {
    const { pathname } = new URL(route.request().url()), file = pathname.startsWith("/serra-") ? `public/assets/entry${pathname}` : `public${pathname}`;
    return pathname === "/" ? route.fulfill({ body: "<!doctype html>", contentType: "text/html" }) : route.fulfill({ body: await fs.readFile(file), contentType: file.endsWith(".webp") ? "image/webp" : "application/octet-stream" });
  });
  await page.goto("http://127.0.0.1:43999/"); await page.addScriptTag({ content: bundle.outputFiles[0].text + trail.outputFiles[0].text });
  return [mode, { trail: await page.evaluate(([m, w, h]) => window.__trail(m, w, h), [mode, ...SIZE[mode]]), ...await page.evaluate(([m, w, h]) => window.__steady(m, w, h), [mode, ...SIZE[mode]]) }];
}));
await browser.close();
for (const [mode, r] of result) {
  console.log(`traffic-steady ${mode}:`, JSON.stringify(r));
  assert.equal(r.trail.length, 1, `${mode}: veículo aparece através do morro, fora da estrada ${JSON.stringify(r.trail)}`);
  assert.equal(r.wild, 0, `${mode}: ${r.wild} pontos com conta sem resultado, que uma placa de verdade pinta de branco`);
  assert.equal(r.cut, 0, `${mode}: veículo cortado na borda do canvas`);
  assert(r.off < 400, `${mode}: a imagem de abertura não é o primeiro quadro (${r.off} pontos)`);
  assert(r.blink < LIMIT, `${mode}: ${r.blink} pontos cintilando por quadro`);
}
console.log("traffic-steady: PASS");
