import fs from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {productionCss} from "./lib/visual-production-css.mjs";
const mode=process.env.NVU_VISUAL_INPUT;
const routes=["src/layouts/AdminLayout.tsx","src/pages/admin/Partnerships.tsx","src/pages/admin/Rewards.tsx"];
const manifests=routes.map(route=>productionCss(route));
const assets=[...new Set(manifests.flatMap(m=>m.assets))];
let source=await fs.readFile("scripts/test-rota-675-driver-ui.mjs","utf8");
const marker="try{\n await page.goto(origin+'/driver/profile');";
const index=source.indexOf(marker);if(index<0)throw Error("missing B2P fixture anchor");
source=source.slice(0,index);
const cssLine=source.split("\n").find(l=>l.startsWith("const css="));if(!cssLine)throw Error("missing CSS anchor");
source=source.replace(cssLine,'const css=(await Promise.all('+JSON.stringify(assets)+'.map(name=>fs.readFile("dist/"+name,"utf8")))).join("\\n");');
source=source.replace("isMobile:true,hasTouch:true,deviceScaleFactor:2","isMobile:mode==='touch',hasTouch:mode==='touch',deviceScaleFactor:1");
source=source.replace("verification/rota-675/motorista","verification/foundation/b2p-"+mode);
source=source.replace("const adapters=new Set([","const adapters=new Set(['usePartnerships.ts',");
source=source.replace("const fixtures=\`", "const fixtures=\`\n"+`
import {normalizePartnership} from './src/lib/partnerships';
const sampleTime=Date.now(), day=86400000;
const sampleRows=Array.from({length:12},(_,i)=>{
 const status=i<4?'pending':i<8?'active':'completed', receive=i%2===0;
 const amount=987654321+i*100;
 return normalizePartnership('qa-partnership-'+i,{status,contractorCompanyId:receive?'qa-partner':'dc',executorCompanyId:receive?'dc':'qa-partner',contractorName:receive?'Logística Internacional de Cargas Refrigeradas':'DC Transportes',executorName:receive?'DC Transportes':'Logística Internacional de Cargas Refrigeradas',operationName:'Operação de transporte intermunicipal de longa distância '+(i+1),simulatorId:'gto',currency:'BRL',totalTrips:120,progress:status==='completed'?120:status==='active'?43:0,durationDays:7,createdAt:sampleTime-day,acceptedAt:sampleTime-day,updatedAt:sampleTime,deadlineMs:sampleTime+6*day,agreedAmountCents:amount,earningsCents:123456789,goalAmountCents:100000000,jobId:status==='active'?'qa-job-'+i:null,driverId:status==='active'?'driver':null,driverName:'Motorista de teste com nome comprido',vehicleName:'Caminhão de teste',vehiclePlate:'ABC-1234',completedAtMs:status==='completed'?sampleTime:0,settlement:status==='completed'?{agreedCents:amount,finalCents:amount,late:false,penaltyPercent:0,discountCents:0,deadlineMs:sampleTime+day,completedAtMs:sampleTime}:null,payment:status==='completed'?{status:'settled',paidAt:sampleTime,settledAt:sampleTime}:null,hiddenFor:[]});
});
export function usePartnerships(companyId){return {rows:companyId==='dc'?sampleRows:[],ready:true,error:false};}
`);
source="const mode=process.env.NVU_VISUAL_INPUT;\n"+source;
source+=`
try{
 await page.goto(origin+'/driver/profile');await openDashboard();
 const sizes=[[320,568],[393,873],[800,900],[740,390],[915,412],[964,434],[1366,600],[1920,1080],[393,873]];
 const cases=[];
 const check=async(name,fn)=>{try{const geometry=await fn();cases.push({name,result:"PASS",geometry});console.log("FOUNDATION_B2P_PASS",mode,name);}catch(e){cases.push({name,result:"FAIL",error:String(e)});console.error("FOUNDATION_B2P_FAIL",mode,name,String(e));await page.screenshot({path:path.join(output,name+"-failure.png")}).catch(()=>{});}};
 const inspect=async(name,w,h)=>{
  const root=page.locator(".nvu-b2p:visible").first();await root.waitFor();await page.evaluate(()=>document.fonts.ready);await tick();
  const g=await root.evaluate(n=>{
   const r=e=>{const b=e.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height};};
   const vis=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden";
   const selectors=".b2p-sec,.b2p-row,.b2p-wrow,.b2p-sum,.b2p-facts,.b2p-input,.b2p-pix,.b2p-form,.b2p-btn,.b2p-tabs,.b2p-subtabs";
   const elements=[...n.querySelectorAll(selectors)].filter(vis).map(e=>({...r(e),className:e.className,overflow:e.scrollWidth-e.clientWidth,display:getComputedStyle(e).display,radius:parseFloat(getComputedStyle(e).borderTopLeftRadius)}));
   const rails=[...document.querySelectorAll(".nvu-workspace-dock-region > nav")].filter(vis).map(r);
   return {root:r(n),elements,rails,documentWidth:document.documentElement.scrollWidth,rootOverflow:n.scrollWidth-n.clientWidth};
  });
  assert(g.documentWidth<=w+2&&g.rootOverflow<=3&&g.elements.length>=2,JSON.stringify(g));
  assert(g.elements.every(e=>e.left>=g.root.left-3&&e.right<=g.root.right+3&&e.overflow<=4&&e.width>0&&e.height>0),JSON.stringify(g));
  assert(g.elements.filter(e=>String(e.className).split(" ").includes("b2p-row")).every(e=>e.display==="grid"&&e.radius>=8),JSON.stringify(g));
  assert(g.rails.length===1,JSON.stringify(g));
  if(w>h)assert(g.root.right<=g.rails[0].left-3,JSON.stringify(g));
  if(w>h && name.endsWith("parcerias-Painel")){
   const counters=root.locator(".b2p-facts .nvu-animated-metric");
   assert.equal(await counters.count(),3);
   assert(await counters.evaluateAll(nodes=>nodes.every(n=>n.dataset.animating!=="true"||parseFloat(getComputedStyle(n.firstElementChild).fontSize)===0)),"duplicate counter text");
  }
  if(name.endsWith("parcerias-Carteira")){
   const pix=root.getByRole("group",{name:"Tipo da chave Pix"});
   await pix.waitFor();
   assert(await pix.evaluate(el=>el.scrollWidth<=el.clientWidth+2),"Pix controls clipped");
  }
  await page.screenshot({path:path.join(output,name+".png"),animations:"disabled"});
  return g;
 };
 for(const [i,[w,h]] of sizes.entries())for(const theme of ["light","dark"]){
  await page.setViewportSize({width:w,height:h});await go("/admin/parcerias");await setTheme(theme);
  const tabs=page.getByRole("tablist",{name:"Seções de parcerias"});
  for(const label of ["Painel","Ofertas","Carteira","Histórico"]){
   const name=w+"x"+h+"-"+i+"-"+theme+"-parcerias-"+label;
   await check(name,async()=>{
    await tabs.getByRole("tab",{name:new RegExp("^"+label)}).click();
    if(label==="Painel")await page.locator(".b2p-oplist > *").first().waitFor();
    if(label==="Ofertas"){await page.locator(".b2p-row").first().waitFor();await page.getByRole("tab",{name:/Enviadas/}).click();await page.locator(".b2p-row").first().click({trial:true});}
    if(label==="Carteira"){await page.getByRole("tab",{name:"Ganhos",exact:true}).click();await page.locator(".b2p-wrow").first().waitFor();await page.getByRole("button",{name:"Ver parceria"}).first().click({trial:true});await page.getByRole("tab",{name:"Todos",exact:true}).click();}
    if(label==="Histórico")await page.locator(".b2p-wrow").first().click({trial:true});
    await tabs.scrollIntoViewIfNeeded();return inspect(name,w,h);
   });
  }
  await check(w+"x"+h+"-"+i+"-"+theme+"-nova-oferta",async()=>{
   await tabs.getByRole("tab",{name:/^Painel/}).click();await page.getByRole("button",{name:/Nova oferta/}).click();
   await page.getByRole("textbox",{name:"Nome da operação"}).fill("Operação local de validação");
   await page.getByRole("textbox",{name:"Quantidade de viagens"}).fill("120");
   await page.getByRole("textbox",{name:"Prazo em dias"}).fill("7");
   await page.getByRole("tab",{name:"Valor por viagem"}).click();
   await page.getByRole("textbox",{name:"Valor por viagem"}).fill("123456");
   const g=await inspect(w+"x"+h+"-"+i+"-"+theme+"-nova-oferta",w,h);
   await page.getByRole("button",{name:"Cancelar",exact:true}).click();return g;
  });
  await go("/admin/recompensas");
  const rewards=page.getByRole("tablist",{name:"Seções de pagamentos"});
  for(const label of ["Operações","Folha","Transferências"]){
   const name=w+"x"+h+"-"+i+"-"+theme+"-carteira-"+label;
   await check(name,async()=>{await rewards.getByRole("tab",{name:new RegExp("^"+label)}).click();return inspect(name,w,h);});
  }
 }
 await fs.writeFile(path.join(output,"results.json"),JSON.stringify({mode,cases,errors,outbound,manifests:${JSON.stringify(manifests)}},null,2));
 assert.equal(cases.length,144);assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
 assert(cases.every(c=>c.result==="PASS"),"B2P visual gate failed");
 console.log("FOUNDATION_B2P_MATRIX_PASS",mode,cases.length);
 const {reviewDetails}=await import("./lib/foundation-detail-review.mjs");
 await reviewDetails({page,output,go,tick,setTheme,mode});
 assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
`;
const temp="scripts/.foundation-b2p.mjs";await fs.writeFile(temp,source);
try{const r=spawnSync(process.execPath,[temp],{stdio:"inherit",timeout:420000,env:process.env});if(r.status!==0)process.exitCode=1;}finally{await fs.unlink(temp);}
