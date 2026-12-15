import fs from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {productionCss} from "./lib/visual-production-css.mjs";
const suites=[
 {name:"reports",route:"src/pages/admin/Reports.tsx",source:"scripts/test-rota-675-driver-ui.mjs",marker:"try{\n await page.goto(origin+'/driver/profile');"},
 {name:"active-jobs",route:"src/pages/admin/ActiveJobs.tsx",source:"scripts/test-rota-675-central-ui.mjs",marker:"try {\n  await fresh();"},
 {name:"trips",route:"src/pages/driver/TripHistory.tsx",source:"scripts/test-trip-history-neutral-493-ui.mjs",marker:" assert.equal(await page.getByRole('button',{name:'Expandir detalhes da viagem',exact:true}).count(),30);"}
];
function replace(s,a,b){if(!s.includes(a))throw Error("Missing fixture anchor "+a.slice(0,90));return s.replace(a,b);}
let failed=false;
for(const spec of suites){
 let manifest;
 try{manifest=productionCss(spec.route);}
 catch(e){failed=true;console.error("FOUNDATION_VISUAL_MANIFEST_FAILED",spec.name,String(e));continue;}
 const assets=spec.name==="reports"||spec.name==="active-jobs"?[...new Set([...productionCss("src/pages/admin/Fleet.tsx").assets,...manifest.assets])]:manifest.assets;
 console.log("FOUNDATION_VISUAL_MANIFEST",spec.name,JSON.stringify({...manifest,assets}));
 let s=await fs.readFile(spec.source,"utf8"),i=s.indexOf(spec.marker);
 if(i<0)throw Error("Missing fixture marker "+spec.name);
 s="import {visualMatrix} from './lib/foundation-visual-matrix.mjs';\nconst suite="+JSON.stringify(spec.name)+",mode=process.env.NVU_VISUAL_INPUT,visualManifest="+JSON.stringify({...manifest,assets})+";\n"+s.slice(0,i);
 const css='const css = (await Promise.all(visualManifest.assets.map(name=>fs.readFile("dist/"+name,"utf8")))).join("\\n");';
 if(spec.name==="reports"){
   s=replace(s,s.split("\n").find(l=>l.startsWith("const css=")),css);
   s+=["try{","await page.goto(origin+'/driver/profile');await go('/admin/reports');",
    "await visualMatrix({page,suite,mode,manifest:visualManifest,errors,outbound,expected:48,body:async({name,theme,w,h,inspect})=>{",
    "await go('/admin/reports');await setTheme(theme);",
    "await page.getByRole('button',{name:'Da Empresa',exact:true}).click();await page.getByRole('button',{name:'Semanal',exact:true}).click();",
    "await inspect(name+'-weekly','.nvu-company-report-card',1,{carousel:w>h,maxWidth:440});",
    "await page.getByRole('button',{name:'Mensal',exact:true}).click();await inspect(name+'-monthly','.nvu-company-report-card',1,{carousel:w>h,maxWidth:440});",
    "await page.getByRole('button',{name:'Dos Funcionários',exact:true}).click();await page.locator('.nvu-company-reports-list').getByText('David Canto',{exact:true}).click();",
    "await inspect(name+'-driver','.nvu-company-report-card',1,{carousel:w>h,maxWidth:440});",
    "}});}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}"].join("\n");
 }else if(spec.name==="active-jobs"){
   s=replace(s,s.split("\n").find(l=>l.startsWith("const css = ")),css);
   // The Central fixture used to route the real action into a generic stub.
   // Mount the same page component and route used by App.tsx.
   s=replace(s,'import Fleet from "./src/pages/admin/Fleet";','import Fleet from "./src/pages/admin/Fleet";import ActiveJobs from "./src/pages/admin/ActiveJobs";');
   s=replace(s,'<Route path="fleet" element={<TrackedFleet/>}/>','<Route path="fleet" element={<TrackedFleet/>}/><Route path="trabalhos-ativos" element={<ActiveJobs/>}/>');
   s+=["try{await fresh();",
    "await visualMatrix({page,suite,mode,manifest:visualManifest,errors,outbound,expected:32,body:async({name,theme,inspect})=>{",
    "await fresh();await setTheme(theme);await page.evaluate(()=>window.__scenario({many:true}));",
    "await page.getByTestId('management-dashboard').getByRole('button',{name:/Trabalhos ativos/i}).click();await page.waitForFunction(()=>window.__route.pathname==='/admin/trabalhos-ativos');await page.getByTestId('management-active-jobs').waitFor();",
    "await inspect(name+'-jobs',\"[data-testid='management-active-jobs'] .nvu-central-operation\",2,{requireBorder:false,expectedDisplay:'flex'});",
    "const operation=page.getByTestId('management-active-jobs').locator('.nvu-central-operation').first();",
    "await operation.getByRole('button',{name:/Expandir operação de/}).click();await operation.locator('.nvu-central-vehicle-photo').waitFor();",
    "await inspect(name+'-expanded',\"[data-testid='management-active-jobs'] .nvu-central-operation\",2,{requireBorder:false,expectedDisplay:'flex'});",
    "await operation.getByRole('button',{name:/Minimizar operação de/}).click();await operation.locator('.nvu-central-vehicle-photo').waitFor({state:'detached'});",
    "}});}finally{await browser.close();}"].join("\n");
 }else{
   s=replace(s,'export const db={};export const doc=()=>({});',[
    "export const db={},storage={},functions={},auth={currentUser:{uid:'driver',getIdToken:async()=>'fixture-token'}};",
    "export const doc=()=>({}),serverTimestamp=()=>null;",
    "const missing=()=>({exists:()=>false,data:()=>undefined,metadata:{fromCache:false}});",
    "export const getDoc=async()=>missing(),getDocFromServer=getDoc;",
    "export const onSnapshot=(ref,...args)=>{const next=args.find(a=>typeof a==='function');if(next)queueMicrotask(()=>next(missing()));return()=>{};};",
    "export const runTransaction=async()=>{throw Error('Fixture writes blocked');};"].join("\n"));
   s=replace(s,s.split("\n").find(l=>l.startsWith("const cssNames=")),css);
   s=replace(s,"browser.newPage({viewport:{width:390,height:844}})","browser.newPage({viewport:{width:390,height:844},isMobile:mode==='touch',hasTouch:mode==='touch',deviceScaleFactor:1})");
   s=replace(s,"await page.route('**/*',route=>route.fulfill({body:html,contentType:'text/html'}));",[
    "await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.hostname!=='127.0.0.1')return route.abort();",
    "if(url.pathname.startsWith('/assets/')){for(const base of ['dist','public']){try{return route.fulfill({body:await fs.readFile(path.join(root,base,url.pathname)),contentType:url.pathname.endsWith('.woff2')?'font/woff2':'application/octet-stream'});}catch{}}return route.abort();}",
    "return route.fulfill({body:html,contentType:'text/html'});});"].join("\n"));
   s+=["await visualMatrix({page,suite,mode,manifest:visualManifest,errors,expected:32,body:async({name,theme,inspect})=>{",
    "await page.evaluate(t=>document.documentElement.classList.toggle('dark',t==='dark'),theme);",
    "await inspect(name+'-trips','.nvu-trip-card',30,{expectedDisplay:'flex'});",
    "await page.getByRole('button',{name:'Expandir detalhes da viagem',exact:true}).first().click();",
    "await inspect(name+'-expanded','.nvu-trip-card',30,{expectedDisplay:'flex'});",
    "await page.getByRole('button',{name:'Recolher detalhes da viagem',exact:true}).first().click();",
    "}});await page.evaluate(()=>window.__more());await page.waitForFunction(()=>document.querySelectorAll('[aria-label=\"Expandir detalhes da viagem\"]').length===60);",
    "}finally{await browser.close();}"].join("\n");
 }
 s=s.replace(/isMobile:\s*true,\s*hasTouch:\s*true/g,"isMobile:mode==='touch',hasTouch:mode==='touch'").replace(/deviceScaleFactor:\s*2/g,"deviceScaleFactor:1");
 const temp="scripts/.foundation-"+spec.name+".mjs";await fs.writeFile(temp,s);
 try{for(const mode of ["mouse","touch"]){
   const r=spawnSync(process.execPath,[temp],{stdio:"inherit",timeout:240000,env:{...process.env,NVU_VISUAL_INPUT:mode}});
   if(r.status!==0){failed=true;console.error("FOUNDATION_VISUAL_FAILED",spec.name,mode,r.status,r.error?.message);}
 }}finally{await fs.unlink(temp);}
}
if(failed)process.exitCode=1;
