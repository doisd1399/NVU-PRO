import { checkHorizontal } from "./check-horizontal-a3.mjs";
import assert from "node:assert/strict";
// 1.0.675 — tema Rota (claro e escuro) em todo o app, visto pela empresa (1.0.705: a Central em pé no layout aprovado): a Central de gestão, as outras abas e Trabalhos
// ativos. Rotas reais (AdminLayout -> Fleet -> OperationsTab -> ManagementDashboard) com o CSS de produção. Veio de
// test-home-rota-674-central-ui.mjs (1.0.674, tema só na Central).
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

// Real AdminLayout -> Fleet -> OperationsTab -> management components and built
// production CSS. Only session/remote adapters and secondary pages are fixtures.
const root = process.cwd();
const audit489 = false;
const output = path.resolve("verification/rota-675/central");
await fs.mkdir(output, { recursive: true });
let playwright;
try { playwright = await import("playwright"); }
catch { playwright = await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, "playwright/index.mjs")).href); }
const photo = `data:image/jpeg;base64,${(await fs.readFile("scripts/fixtures/central-management/vehicle.jpg")).toString("base64")}`;
const avatar = `data:image/png;base64,${(await fs.readFile("scripts/fixtures/central-management/avatar.png")).toString("base64")}`;
const assets = await fs.readdir("dist/assets");
// Which chunk holds the management styles changes with what else imports them (operations tab, Teams sheet, the profile's
// "Sair da empresa" dialog). Load every built stylesheet, the main one first, like the other UI checks do.
const cssFiles = assets.filter(name => name.endsWith(".css")).sort((a, b) => Number(!a.startsWith("index-")) - Number(!b.startsWith("index-")));
assert(cssFiles.some(name => name.startsWith("index-")), "Build the app before running the UI check");
const css = (await Promise.all(cssFiles.map(name => fs.readFile(path.join("dist/assets", name), "utf8")))).join("\n");
const fontPath=async url=>{const p=new URL(url,'http://qa').pathname;for(const base of ['dist','public']){const file=path.join(root,base,p);try{await fs.access(file);return file;}catch{}}return path.join(root,'public',p);};
const ROTA674_FIRESTORE="const empty={docs:[],empty:true,size:0,forEach(){},docChanges:()=>[],metadata:{fromCache:false,hasPendingWrites:false}};\nconst noop=()=>{};\nconst missing=ref=>({id:ref?.id,ref,exists:()=>false,data:()=>undefined,get:()=>undefined,metadata:{fromCache:false,hasPendingWrites:false}});\nexport const getFirestore=()=>({}),initializeFirestore=()=>({}),persistentLocalCache=()=>({}),persistentMultipleTabManager=()=>({}),persistentSingleTabManager=()=>({}),memoryLocalCache=()=>({}),connectFirestoreEmulator=noop,enableNetwork=async()=>{},disableNetwork=async()=>{};\nexport function collection(parent,...p){return {type:'collection',path:[parent?.path,...p].filter(Boolean).join('/')};}\nexport function collectionGroup(db,id){return {type:'collection',path:id};}\nexport function doc(parent,...p){const path=[parent?.type==='collection'||parent?.type==='doc'?parent.path:'',...p].filter(Boolean).join('/')||'qa/auto';return {type:'doc',path,id:path.split('/').at(-1)};}\nexport function query(ref){return {...ref,type:ref?.type==='doc'?'doc':'collection'};}\nexport const where=()=>({}),orderBy=()=>({}),limit=()=>({}),limitToLast=()=>({}),startAfter=()=>({}),startAt=()=>({}),endBefore=()=>({}),endAt=()=>({}),documentId=()=>'__name__',and=()=>({}),or=()=>({});\nexport async function getDocs(){return empty;}\nexport const getDocsFromCache=getDocs,getDocsFromServer=getDocs;\nexport async function getDoc(ref){return missing(ref);}\nexport const getDocFromCache=getDoc,getDocFromServer=getDoc;\nexport async function getCountFromServer(){return {data:()=>({count:0})};}\nexport const getAggregateFromServer=async()=>({data:()=>({})}),sum=()=>({}),count=()=>({}),average=()=>({});\nexport function onSnapshot(ref,options,next,error){if(typeof options==='function'){error=next;next=options;}else if(options&&typeof options.next==='function'){next=options.next.bind(options);}else if(next&&typeof next==='object'&&typeof next.next==='function'){next=next.next.bind(next);}queueMicrotask(()=>next?.(ref?.type==='collection'?empty:missing(ref)));return noop;}\nexport async function setDoc(){} export async function updateDoc(){} export async function deleteDoc(){} export async function addDoc(){return {id:'qa'};}\nexport function writeBatch(){return {set:noop,update:noop,delete:noop,commit:async()=>{}};}\nexport async function runTransaction(db,fn){return fn({get:getDoc,set:noop,update:noop,delete:noop});}\nexport const serverTimestamp=()=>'SERVER_TIMESTAMP',increment=n=>n,arrayUnion=(...v)=>v,arrayRemove=()=>[],deleteField=()=>null;\nexport class Timestamp{constructor(s,n){this.seconds=s;this.nanoseconds=n;}toMillis(){return this.seconds*1000;}toDate(){return new Date(this.toMillis());}static now(){return Timestamp.fromMillis(Date.now());}static fromMillis(ms){return new Timestamp(Math.floor(ms/1000),0);}static fromDate(d){return Timestamp.fromMillis(d.getTime());}}\nexport class FieldValue{} export class FirestoreError extends Error{} export class DocumentReference{} export class Query{} export class DocumentSnapshot{} export class QuerySnapshot{} export class CollectionReference{}\nexport const waitForPendingWrites=async()=>{},onSnapshotsInSync=()=>noop,clearIndexedDbPersistence=async()=>{},terminate=async()=>{},loadBundle=async()=>{},namedQuery=async()=>null,setLogLevel=noop,refEqual=(a,b)=>a?.path===b?.path,queryEqual=()=>false,snapshotEqual=()=>false;\n";
const fixtures = `
import React,{useSyncExternalStore} from "react";
const photo=${JSON.stringify(photo)},avatar=${JSON.stringify(avatar)};
const noop=()=>{},load=async()=>{},empty=[];
const simulators=[{id:"gto",name:"GTO"}];
const companies=[{id:"dc",companyName:"DC Transportes",ownerId:"driver",userId:"driver",simulatorId:"gto",simulator:"GTO",status:"active"},{id:"other",companyName:"Outra Empresa",ownerId:"driver",simulatorId:"gto",status:"active"}];
const users=[{id:"driver",name:"David Canto",profilePhotoURL:avatar,isOnline:true,status:"active",roles:["admin","driver"]}];
const memberships=companies.map(c=>({id:c.id,userId:"driver",companyId:c.id,roles:["admin","driver"],status:"active"}));
const contracts=[{id:"bls",companyId:"dc",name:"BLS - 140",simulatorId:"gto",simulator:"GTO",totalDeliveries:10,deadlineDays:7,mode:"simple"}];
const vehicles=[{id:"iveco",companyId:"dc",name:"Iveco S Way",paintCode:"https://example.com/pintura",status:"in_use"},...${audit489 ? 15 : 0}?Array.from({length:${audit489 ? 15 : 0}},(_,i)=>({id:"v"+i,companyId:"dc",name:"Veículo "+i,status:"available"})):[]];
const trailers=[{id:"trailer",companyId:"dc",name:"Rodocaçamba 6 eixos",paintCode:"NVU-2026",status:"in_use"}];
const jobs=[{id:"operation",operationId:"operation",companyId:"dc",driverId:"driver",vehicleId:"iveco",trailerId:"trailer",contractId:"bls",simulatorId:"gto",status:"active",progress:99,assignedAt:"2026-10-15T10:00:00Z",dueAt:"2026-10-22T12:49:00Z",totalDeliveries:10}];
const manyUsers=["Lucas Almeida","Mariana Souza","Rafael Costa","Beatriz Lima","Gustavo Rocha","Camila Duarte","Thiago Martins"].map((name,i)=>({id:"drv"+i,name,profilePhotoURL:avatar,isOnline:true,status:"active",roles:["driver"]}));
const manyJobs=manyUsers.map((user,i)=>({id:"many"+i,operationId:"many"+i,companyId:"dc",driverId:user.id,vehicleId:"iveco",trailerId:"trailer",contractId:"bls",simulatorId:"gto",status:"active",assignedAt:"2026-10-15T10:00:00Z",dueAt:"2026-10-2"+(i%5+2)+"T12:49:00Z",totalDeliveries:10}));
const trips=Array.from({length:5},(_,i)=>({id:"trip-"+i,jobId:i<3?"operation":"previous",driverId:"driver",companyId:"dc",contractId:"bls",simulatorId:"gto",simulator:"GTO",status:"completed",recordStatus:"completed",serverValidatedAt:"2026-10-19T12:00:00Z",completedAt:"2026-10-19T12:00:00Z",valorCents:[3000000,3000000,3000000,3000000,2168200][i],currency:"BRL",currencyStatus:"known"}));
let revision=0;const listeners=new Set(),goalListeners=new Set();
const state={activeCompanyId:"dc",empty:false,missing:false,denied:false,authorized:true,mixed:false,late:false,many:false};
window.__fixtureState=state;window.__writes=[];window.__cancels=[];window.__photos=[];window.__goalManagedCalls=0;window.__goalSubscriptions=0;window.__goalReadStarts=0;window.__fleetMounts=0;window.__roleRequests=[];
const publish=()=>{revision++;listeners.forEach(f=>f());};
window.__scenario=(next)=>{Object.assign(state,next);publish();};
window.__goalError=(denied)=>{state.denied=denied;goalListeners.forEach(f=>f());};
function subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);}
function useFixture(){useSyncExternalStore(subscribe,()=>revision);}
export function useSessionStore(){useFixture();return {currentUser:state.authorized?users[0]:{...users[0],id:"viewer"},activeRole:"admin",switchRole:async role=>{window.__roleRequests.push(role);},logOutApp:load,setSeniorCompanyId:noop};}
export function useCompanyStore(){useFixture();return {activeCompanyId:state.activeCompanyId,setActiveCompanyId:id=>window.__scenario({activeCompanyId:id}),companies,allCompanies:companies,memberships,allCompanyMembers:memberships,allCompanyMembersReady:true,recruitmentApplications:empty,driverRequests:empty};}
export function useOperationalStore(){useFixture();return {sequences:empty,addVehicle:load,updateVehicle:load,deleteVehicle:load,createSequence:load,updateSequence:load,deleteSequence:load,users:state.many?[...users,...manyUsers]:users,contracts,jobs:(!navigator.onLine||state.empty)?empty:state.late?[{...jobs[0],dueAt:"2026-10-18T12:00:00Z"}]:state.many?[...jobs,...manyJobs]:jobs,vehicles,trailers,simulators,cancelJob:async id=>{window.__cancels.push(id);window.__scenario({empty:true});},rejectJobDemand:load,operationalDataReady:navigator.onLine,operationalDataRefreshing:false};}
export function useActivityStore(){return {jobDemands:empty};}
export function useNotificationStore(){return {notifications:empty,markNotificationAsRead:load};}
const mixed=[...trips,{...trips[4],id:"eur",currency:"EUR",valorCents:9999900}];
export function useTripHistory(){useFixture();return {historicoTrips:navigator.onLine?(state.mixed?mixed:trips):empty,loading:!navigator.onLine};}
export function useVehiclePhoto(identity){useFixture();if(identity)window.__photos.push(identity);return {src:state.missing?"":photo};}
export function useProfileCover(){return {src:"",pending:false,failed:false,retry:()=>{}};}
export function usePersistentRankingImage(src){return {src,onLoad:noop,onError:noop};}
const tokenListeners=new Set();
export const auth={currentUser:{uid:"driver",getIdToken:async()=>"fixture-token"}},db={},storage={},functions={};
export function onIdTokenChanged(auth,fn){tokenListeners.add(fn);queueMicrotask(()=>fn(auth.currentUser));return()=>tokenListeners.delete(fn);}
window.__goalAuth=(ready)=>{auth.currentUser=ready?{uid:"driver",getIdToken:async()=>"fixture-token"}:null;tokenListeners.forEach(fn=>fn(auth.currentUser));};
export const preloadRoute=load,preloadFleetPanel=load,preloadWorkspacePage=load,warmRegisteredRankingPhotos=load,waitForRankingWarmup=load,beginRankingWarmupSession=noop;
export function CompactProfileEditorModal({open,onClose}){return open?<div role="dialog"><button onClick={onClose}>Fechar perfil</button></div>:null;}
export function GlobalMenu({open,onClose,onSwitchRole}){window.__switchFromMenu=onSwitchRole;return open?<div data-testid="shell-menu"><button onClick={onClose}>Fechar menu</button></div>:null;}
export function doc(db,collection,id){return {collection,id};}
export function serverTimestamp(){return "SERVER_TIMESTAMP";}
export function onSnapshot(ref,options,next,error){if(typeof options==="function"){error=next;next=options;}window.__goalSubscriptions++;window.__goalReadStarts++;let alive=true;const emit=()=>{if(!alive)return;if(!navigator.onLine){next({metadata:{fromCache:true},exists:()=>false,data:()=>undefined});return;}if(state.denied||!auth.currentUser)error({code:"permission-denied"});else next({metadata:{fromCache:false},exists:()=>true,data:()=>({targetAmount:ref.id.startsWith("other__")?500000:200000})});};goalListeners.add(emit);queueMicrotask(emit);return()=>{alive=false;goalListeners.delete(emit);window.__goalSubscriptions--;};}
export async function setDoc(ref,data,options){window.__writes.push({ref,data,options});}
export function AvailableVehiclesButton(){return <button>Veículos disponíveis</button>;}
export async function accessManagedGoal(scope,documentId,amount){window.__goalManagedCalls++;if(state.denied)throw {code:"functions/permission-denied"};return {companyId:scope.companyId,simulatorId:scope.simulatorId,targetAmount:amount??200000,periodKey:"range:2026-10-01:2026-10-31",exists:true};}
export default function Secondary(){return <div data-testid="secondary-page">Ferramenta da empresa</div>;}
`;
const adapters = new Set(["AppContext.tsx", "CompanyContext.tsx", "NotificationsContext.tsx", "useTripHistory.ts", "useVehiclePhoto.ts", "usePersistentRankingImage.ts", "useProfileCover.ts", "firebase.ts", "routePreload.ts", "rankingPhotoWarmup.ts", "CompactProfileEditorModal.tsx", "GlobalMenu.tsx", "operationalGoalAccess.ts", "OperationalQueuesManager.tsx"]);
const secondary = new Set(["CompanyTab.tsx", "VehiclesTab.tsx", "TrailersTab.tsx", "DriversTab.tsx", "ContractsTab.tsx", "RecruitmentTab.tsx", "TripHistory.tsx", "Reports.tsx"]);
if(audit489) secondary.delete("VehiclesTab.tsx");
const bundle = await build({
  stdin: { resolveDir: root, sourcefile: "central-ui-qa.tsx", loader: "tsx", contents: `
import React from "react";import {createRoot} from "react-dom/client";import {MemoryRouter,Routes,Route,useLocation,useNavigate} from "react-router-dom";
import {ActivityIndicator} from "./src/components/common/ActivityIndicator";import {beginActivity} from "./src/lib/activity";window.qaBegin=beginActivity;import AdminLayout from "./src/layouts/AdminLayout";import Fleet from "./src/pages/admin/Fleet";import {WorkspaceSwipeNavigation} from "./src/components/WorkspaceSwipeNavigation";import {WorkspaceScrollMemory} from "./src/components/common/WorkspaceScrollMemory";
function TrackedFleet(){React.useState(()=>++window.__fleetMounts);return <Fleet/>;}
function Probe(){const location=useLocation(),navigate=useNavigate();window.__route={pathname:location.pathname,state:location.state};window.__go=navigate;return null;}
createRoot(document.getElementById("root")).render(<MemoryRouter initialEntries={[{pathname:"/admin/fleet",state:{activeTab:"operations"}}]}><ActivityIndicator/><Probe/><WorkspaceScrollMemory scope="qa:driver:dc"/><WorkspaceSwipeNavigation/><Routes><Route path="/admin" element={<AdminLayout/>}><Route path="fleet" element={<TrackedFleet/>}/><Route path="*" element={<div>Destino</div>}/></Route><Route path="*" element={<div>Outra página</div>}/></Routes></MemoryRouter>);
` }, bundle: true, write: false, outfile: path.join(output, "fixture.js"), format: "iife", platform: "browser", jsx: "automatic", loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"test"', "import.meta.env.BASE_URL": '"/"', "import.meta.env.PROD": "false" },
  plugins: [{name:'rota674-firestore-stub',setup(plugin){plugin.onResolve({filter:/^firebase\/firestore$/},args=>/\/src\//.test(args.importer.split(path.sep).join("/"))&&!/\/(OperationsTab|useOperationalGoal)\.tsx?$/.test(args.importer.split(path.sep).join("/"))?{path:'firestore',namespace:'rota674-firestore'}:undefined);plugin.onLoad({filter:/.*/,namespace:'rota674-firestore'},()=>({contents:ROTA674_FIRESTORE,loader:'js'}));}}, { name: "central-remote-adapters", setup(plugin) {
    plugin.onResolve({ filter: /^central-fixtures$/ }, () => ({ path: "fixtures", namespace: "central-fixture" }));
    plugin.onLoad({ filter: /.*/, namespace: "central-fixture" }, () => ({ contents: fixtures, resolveDir: root, loader: "tsx" }));
    plugin.onResolve({ filter: /^firebase\/(firestore|auth)$/ }, args => /\/(OperationsTab|useOperationalGoal)\.tsx?$/.test(args.importer.split(path.sep).join("/")) ? { path: "fixtures", namespace: "central-fixture" } : undefined);
    plugin.onLoad({ filter: /src[\\/].*\.tsx?$/ }, args => adapters.has(path.basename(args.path)) || secondary.has(path.basename(args.path)) ? { contents: 'export * from "central-fixtures";export {default} from "central-fixtures";', resolveDir: root, loader: "tsx" } : undefined);
  } }],
});
const js = bundle.outputFiles.find(file => file.path.endsWith(".js")).text;
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div id="root"></div><script>${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
const browser = await playwright.chromium.launch({ headless: true, ...(process.env.NVU_CHROMIUM_EXECUTABLE ? { executablePath: process.env.NVU_CHROMIUM_EXECUTABLE } : {}), args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const context = await browser.newContext({ viewport: { width: 412, height: 916 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: "America/Sao_Paulo" });
const errors = [], outbound = [], results = [];
await context.addInitScript(() => {
  if(localStorage.getItem("__qa-offline")==="true")Object.defineProperty(navigator,"onLine",{value:false,configurable:true});
  const RealDate = Date, fixed = new RealDate("2026-10-20T09:06:00Z").getTime();
  window.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [fixed])); } static now() { return fixed; } };
});
await context.route("**/*", async route => {
  const url = new URL(route.request().url());
  if (url.hostname !== "127.0.0.1") { outbound.push(url.href); return route.abort(); }
  if (url.pathname.endsWith(".woff2")) return route.fulfill({contentType:"font/woff2",body:await fs.readFile(await fontPath(url.pathname))});
  return route.fulfill({ contentType: "text/html", body: html });
});
const page = await context.newPage();
page.on("pageerror", error => errors.push(error.message));
async function check(name, run) { await run(); results.push({ name, pass: true }); console.log("PASS " + name); }
async function ready() {
  await page.getByTestId("management-dashboard").waitFor(); await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.querySelectorAll('.nvu-admin-header img,.nvu-central-avatar img,.nvu-central-photo-frame img')].every(image => image.complete && image.naturalWidth > 0));
}
async function fresh(reset = true) {
  if (reset && page.url().startsWith("http://127.0.0.1")) await page.evaluate(() => {sessionStorage.clear();localStorage.clear();});
  await page.goto("http://127.0.0.1:43828/"); await ready();
}
const setTheme=async theme=>{await page.evaluate(value=>window.dispatchEvent(new CustomEvent("nvu:theme-change",{detail:value})),theme);await page.waitForFunction(theme=>document.documentElement.classList.contains("dark")===(theme==="dark"),theme);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await page.waitForTimeout(450);};
// O tema não depende mais de uma classe por página (a nvu-rota-home da 1.0.674 saiu): o fundo do app já é o do tema.
const rota=()=>page.evaluate(()=>{const html=document.documentElement,bg=getComputedStyle(document.body).backgroundColor;return !html.classList.contains("nvu-rota-home")&&bg===(html.classList.contains("dark")?"rgb(14, 16, 17)":"rgb(244, 244, 244)");});
async function heading(){
  return page.evaluate(()=>{const h=document.querySelector(".nvu-workspace-page-title"),h1=h.querySelector("h1"),p=h.querySelector("p"),a=h1.getBoundingClientRect(),b=p.getBoundingClientRect(),hs=getComputedStyle(h1),ps=getComputedStyle(p);
    const range=document.createRange();range.selectNodeContents(h1);const text=range.getBoundingClientRect();range.selectNodeContents(p);const desc=range.getBoundingClientRect();
    return {texts:[...h.children].map(n=>n.textContent),h1Font:hs.fontFamily,h1Size:parseFloat(hs.fontSize),h1Center:(text.left+text.right)/2,descCenter:(desc.left+desc.right)/2,mid:document.querySelector(".nvu-workspace-page-title").getBoundingClientRect().left+document.querySelector(".nvu-workspace-page-title").getBoundingClientRect().width/2,gap:b.top-a.bottom,pBorder:ps.borderTopWidth,pBg:ps.backgroundColor,pPad:ps.paddingTop};});
}
try {
  await fresh();
// Swipe fluido: a página atual e a vizinha (pré-renderizada) acompanham o dedo 1:1 desde o primeiro quadro, lado a lado;
// antes a página andava 55% do dedo (no máximo 96 px) e a vizinha só existia depois de soltar.
await check("Arrasto 1:1 com a vizinha visível; reversão e cancelamento", async () => {
 await page.waitForSelector('[data-nvu-retained-route="/admin/history"]',{state:"attached",timeout:15000});
 // Uma página guardada fica escondida de dois jeitos: `display: none` (ainda não preparada) ou `content-visibility: hidden`
 // (preparada, lib/workspaceParking). No segundo a caixa existe com altura 0, então contar retângulos não diz se ela
 // aparece: vale o conteúdo estar visível, a página ocupar espaço ou algum ponto da tela cair nela.
 await page.evaluate(()=>{window.__pageShown=node=>{
   if(!node) return false;
   const content=node.querySelector("h1,h2,p,button")||node.firstElementChild;
   if(node.getBoundingClientRect().height>0||content?.checkVisibility()) return true;
   for(let y=5;y<innerHeight;y+=15) for(let x=5;x<innerWidth;x+=15) if(node.contains(document.elementFromPoint(x,y))) return true;
   return false;
 };});
 const run=async(type,dx,dy=0)=>page.evaluate(async ({type,dx,dy})=>{
   const node=document.querySelector(".nvu-central-intro")||document.querySelector("main");
   const touch=new Touch({identifier:1,target:node,clientX:210+dx,clientY:270+dy});
   const ev=new TouchEvent(type,{bubbles:true,cancelable:true,touches:type==="touchend"?[]:[touch],changedTouches:[touch]});
   node.dispatchEvent(ev);
   // O gesto pinta no próximo quadro, não dentro do touchmove.
   if(type==="touchmove") await new Promise(resolve=>requestAnimationFrame(()=>resolve()));
   const cur=document.querySelector('[data-nvu-retained-route="/admin/fleet"]'),next=document.querySelector('[data-nvu-retained-route="/admin/history"]');
   // Deslocamento efetivo (o arraste usa animação pausada, sem reescrever o atributo style a cada quadro).
   const at=n=>{const t=n?getComputedStyle(n).translate:"none";return t==="none"?"":t;};
   return {prevented:ev.defaultPrevented,x:at(cur),nx:at(next),nextShown:window.__pageShown(next),route:window.__route.pathname,width:(cur?.closest("main")||document.documentElement).clientWidth};
 },{type,dx,dy});
 await run("touchstart",0);
 const first=await run("touchmove",-8);
 assert(first.prevented && first.route==="/admin/fleet", JSON.stringify(first));
 assert.equal(parseFloat(first.x),-8,"a página segue o dedo 1:1 desde o início");
 assert(first.nextShown,"a vizinha já aparece no primeiro quadro do arraste");
 assert.equal(parseFloat(first.nx),-8+first.width,"a vizinha encosta na página atual");
 const longDrag=await run("touchmove",-103), reverse=await run("touchmove",-18);
 assert.equal(parseFloat(longDrag.x),-103,longDrag.x);assert.equal(parseFloat(longDrag.nx),-103+longDrag.width,longDrag.nx);
 assert.equal(parseFloat(reverse.x),-18,reverse.x);assert.equal(parseFloat(reverse.nx),-18+reverse.width,reverse.nx);
 assert.equal(reverse.route,"/admin/fleet","nada navega durante o arraste");
 await run("touchcancel",-18);
 await page.waitForFunction(()=>!document.querySelector("[data-nvu-pager]")&&getComputedStyle(document.querySelector('[data-nvu-retained-route="/admin/fleet"]')).translate==="none",null,{timeout:2000});
 const neighborShown=()=>page.evaluate(()=>window.__pageShown(document.querySelector('[data-nvu-retained-route="/admin/history"]')));
 assert.equal(await neighborShown(),false,"cancelar devolve a vizinha ao estado oculto");
 // O gesto cancelado não segura o preparo das páginas, e preparada a vizinha continua escondida.
 await page.waitForFunction(()=>document.querySelector('[data-nvu-retained-route="/admin/history"]').dataset.nvuPark==="ready",null,{timeout:4000});
 assert.equal(await neighborShown(),false,"a vizinha preparada continua escondida");
 await run("touchstart",0);
 assert.equal((await run("touchmove",-13,96)).prevented,false);
 await run("touchend",-13,96);
 assert.equal((await run("touchstart",0)).route,"/admin/fleet");
 await run("touchmove",-125);
 await run("touchend",-125);
 await page.waitForFunction(()=>window.__route.pathname==="/admin/history",null,{timeout:3500});
 await page.waitForTimeout(300);
 assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll("[data-nvu-swipe-page]")].map(n=>n.style.translate||(getComputedStyle(n).translate==="none"?"":getComputedStyle(n).translate)).filter(Boolean)),[],"nenhum deslocamento sobra depois da troca");
 assert.equal(await page.evaluate(()=>Boolean(document.querySelector("[data-nvu-pager]"))),false);
 await page.evaluate(()=>window.__go(-1));await ready();
});
await check("Indicador à esquerda da estrela e do sino, sem salto e sem sobreposição",async()=>{
 const bell=page.locator(".nvu-notification-trigger").first();
 const before=await bell.boundingBox();
 await page.evaluate(()=>{window.end=window.qaBegin()});
 const ind=page.locator(".nvu-activity.is-on");
 await ind.waitFor({timeout:2500});
 const a=await ind.boundingBox(),b=await bell.boundingBox();
 const star=await page.locator(".nvu-driver-star").first().boundingBox();
 assert(a.x+a.width<star.x && star.x+star.width<=b.x, JSON.stringify({a,star,b}));
 console.log({a,b}); assert.equal(a.width,14);assert(a.x+a.width<b.x);assert(Math.abs(a.y+a.height/2-b.y-b.height/2)<1);assert.deepEqual(before,b);
 await page.evaluate(()=>window.end());
 await ind.waitFor({state:"detached",timeout:2500});
});

  // 1.0.705 — Central de gestão em pé no layout aprovado, no tema do Painel do motorista (petróleo); deitado continua A3.
  const shellBg = () => page.evaluate(() => { const cs = n => getComputedStyle(document.querySelector(n)); return { body: getComputedStyle(document.body).backgroundColor, shell: cs(".nvu-workspace-shell").backgroundImage,
    header: cs(".nvu-admin-header").backgroundColor, headerImage: cs(".nvu-admin-header").backgroundImage, dock: cs(".nvu-driver-dock").backgroundImage, dockColor: cs(".nvu-driver-dock").backgroundColor }; });
  const cgLayout = () => page.evaluate(() => {
    const box = n => { const r = (typeof n === "string" ? document.querySelector(n) : n).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; };
    const clipped = n => n.scrollWidth > n.clientWidth + 1;
    return { wide: [...document.querySelectorAll(".nvu-cg-wide-card")].map(n => ({ action: n.dataset.action, label: n.querySelector(".nvu-cg-label").textContent, detail: n.querySelector("small").textContent, box: box(n), clipped: clipped(n.querySelector(".nvu-cg-label")) || clipped(n.querySelector("small")) })),
      tiles: [...document.querySelectorAll(".nvu-cg-tile")].map(n => ({ action: n.dataset.action, label: n.querySelector(".nvu-cg-label").textContent, box: box(n), clipped: clipped(n.querySelector(".nvu-cg-label")) })),
      summary: box(".nvu-cg-summary"), tab: box(".nvu-cg-period"), heading: box(".nvu-cg-summary-head .nvu-cg-heading > span"), dock: box(".nvu-workspace-dock-region nav"),
      path: document.querySelector(".nvu-cg-frame-line").getAttribute("d"), viewBox: document.querySelector(".nvu-cg-frame").getAttribute("viewBox"),
      page: document.documentElement.scrollHeight - innerHeight, overflowX: document.documentElement.scrollWidth - innerWidth, legacyList: document.querySelectorAll(".nvu-cg .nvu-central-action, .nvu-cg [data-fit]").length };
  });
  const readMetrics = () => page.evaluate(() => [...document.querySelectorAll(".nvu-cg .nvu-animated-metric")].map(n => ({ final: n.getAttribute("aria-label"), shown: n.dataset.animating === "true" ? n.dataset.displayValue : n.getAttribute("aria-label"), animating: n.dataset.animating })));
  await check("Tema do Painel do motorista na Central em pé (escuro): fundo sob o cabeçalho, dock petróleo e cartão do resumo encaixado na aba", async () => {
    await setTheme("dark"); assert.equal(await rota(), true);
    const s = await shellBg();
    assert.equal(s.header, "rgb(19, 22, 22)", JSON.stringify(s)); assert.match(s.headerImage, /radial-gradient/, JSON.stringify(s));
    assert.match(s.shell, /rgb\(19, 22, 22\)/, "o fundo da página é o grafite do Painel: " + JSON.stringify(s)); assert.match(s.dock, /linear-gradient\(105deg/, JSON.stringify(s));
    const l = await cgLayout();
    assert.match(l.path, /^M16 /, JSON.stringify(l)); assert.equal(l.viewBox, `-1 -1 ${l.summary.width} ${l.summary.height}`);
    assert(Math.abs(l.tab.top - l.summary.top) <= 1 && Math.abs(l.tab.right - l.summary.right) <= 1, "aba do período encaixada no canto do cartão: " + JSON.stringify(l));
    assert(l.heading.right <= l.tab.left, "título do resumo não encosta na aba: " + JSON.stringify(l));
    const t = await page.evaluate(() => { const h1 = document.querySelector(".nvu-workspace-page-title h1"), m = getComputedStyle(document.querySelector(".nvu-central-company-name"), "::before"), cs = n => getComputedStyle(document.querySelector(n));
      return { before: getComputedStyle(h1, "::before").content, after: getComputedStyle(h1, "::after").content, h1Color: getComputedStyle(h1).color, marker: [m.clipPath, m.height, m.backgroundColor],
        simulator: [cs(".nvu-central-simulator").backgroundColor, cs(".nvu-central-simulator").borderTopColor], earnings: cs(".nvu-cg-value").fontFamily, wordmark: cs(".nvu-admin-header .nvu-wordmark:not([hidden])").fontFamily }; });
    assert.equal(t.before, "none", "sem barras decorativas ao lado do título"); assert.equal(t.after, "none"); assert.equal(t.h1Color, "rgb(255, 255, 255)");
    assert.deepEqual(t.marker, ["none", "21px", "rgb(25, 227, 214)"], "marcador reto do nome da empresa"); assert.equal(t.simulator[0], "rgba(0, 0, 0, 0)", "simulador com fundo transparente");
    assert.match(t.earnings, /Saira NVU/); assert.match(t.wordmark, /Saira NVU/);
  });
  await check("1.0.707: ganhos e viagens aparecem direto no valor final (sem contagem), sem mudar medidas; a meta conta uma vez", async () => {
    await fresh();
    const run = await page.evaluate(() => new Promise(resolve => { const frames = []; const start = performance.now();
      const rects = () => [...document.querySelectorAll(".nvu-cg-summary,.nvu-cg-metrics,.nvu-cg-goal,.nvu-cg-card,.nvu-cg-value,.nvu-cg-goal-amount")].map(n => { const r = n.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(v => v.toFixed(1)).join(","); }).join("|");
      const step = () => { const s = [...document.querySelectorAll(".nvu-cg-metrics .nvu-cg-static-metric")].map(n => n.textContent);
        if (s.length === 2) frames.push({ rects: rects(), shown: s, counting: document.querySelectorAll(".nvu-cg-metrics .nvu-animated-metric").length });
        if (performance.now() - start < 4200) requestAnimationFrame(step); else resolve(frames); }; requestAnimationFrame(step); }));
    assert(run.length >= 20, "ganhos e viagens na tela (" + run.length + " quadros)");
    assert(run.every(f => f.counting === 0), "ganhos e viagens sem contagem");
    assert.equal(new Set(run.map(f => JSON.stringify(f.shown))).size, 1, "o valor mostrado é o final desde o primeiro quadro: " + JSON.stringify(run[0]?.shown));
    assert.equal(new Set(run.map(f => f.rects)).size, 1, "nenhuma medida muda");
    const summaryAnim = await page.evaluate(() => document.querySelector(".nvu-cg-summary").getAnimations().map(a => a.animationName));
    assert.deepEqual(summaryAnim, [], "o resumo não esmaece na entrada");
    const finals = await readMetrics(); assert(finals.every(m => m.animating === "false" && m.shown === m.final), JSON.stringify(finals));
    assert.equal(await page.locator(".nvu-cg-progress .nvu-premium-progress").getAttribute("data-motion"), "done");
    await setTheme("light"); await setTheme("dark"); await page.setViewportSize({ width: 393, height: 852 }); await page.setViewportSize({ width: 412, height: 916 });
    const again = await page.evaluate(() => new Promise(resolve => { let seen = false, n = 0; const step = () => { seen ||= !!document.querySelector('.nvu-cg .nvu-animated-metric[data-animating="true"]'); if (++n < 30) requestAnimationFrame(step); else resolve(seen); }; requestAnimationFrame(step); }));
    assert.equal(again, false, "uma nova renderização com os mesmos valores não reinicia a meta");
    assert.equal(await page.locator(".nvu-cg-progress .nvu-premium-progress").getAttribute("data-motion"), "done", "a barra não volta a encher");
  });
  await check("Título centralizado, descrição logo abaixo sem moldura e sem textos novos", async () => {
    const h = await heading();
    assert.deepEqual(h.texts, ["Central de gestão", "Resultados e ferramentas da sua empresa."], JSON.stringify(h));
    assert.match(h.h1Font, /Saira NVU/); assert(h.h1Size >= 22 && h.h1Size <= 27.5, JSON.stringify(h)); assert(Math.abs(h.h1Center - h.mid) <= 2, JSON.stringify(h)); assert(Math.abs(h.descCenter - h.mid) <= 2, JSON.stringify(h));
    assert(h.gap >= 0 && h.gap <= 10, JSON.stringify(h)); assert.equal(h.pBorder, "0px"); assert.equal(h.pBg, "rgba(0, 0, 0, 0)"); assert.equal(h.pPad, "0px");
    assert.equal(await page.locator(".nvu-cg-actions > h2").textContent(), "Gerenciar empresa", "Sem contador ao lado do título");
    assert.equal(await page.locator('.nvu-cg-card[data-action="activeJobs"] .nvu-cg-badge').textContent(), "1", "O contador mostra só o número");
    assert.doesNotMatch(await page.locator(".nvu-central-intro").innerText(), /GESTÃO DA EMPRESA|ativos/i);
  });
  await check("Gerenciar empresa: 2 cartões largos e grade 4×2 inteiros acima da dock, sem lista com rolagem interna", async () => {
    for (const [width, height] of [[412, 916], [393, 852]]) {
      await page.setViewportSize({ width, height }); await page.waitForTimeout(150);
      const l = await cgLayout(), info = JSON.stringify({ width, height, l });
      assert.deepEqual(l.wide.map(w => [w.action, w.label, w.detail]), [["operations", "Operações", "Visão geral"], ["activeJobs", "Trabalhos ativos", "Em andamento"]], info);
      assert.deepEqual(l.tiles.map(t => t.label), ["Designar Trabalhos", "Equipes", "Recursos Humanos", "Frota", "Viagens", "Parcerias B2P", "Carteira", "Arena NVU"], info);
      assert.equal(l.legacyList, 0, info); assert(l.page <= 2, "a página não rola: " + info); assert(l.overflowX <= 0, info);
      assert([...l.wide, ...l.tiles].every(c => !c.clipped && c.box.bottom <= l.dock.top - 8), "nada cortado nem sob a dock: " + info);
      assert(new Set(l.tiles.map(t => t.box.height.toFixed(1))).size === 1 && new Set(l.tiles.map(t => t.box.width.toFixed(1))).size === 1, "grade proporcional: " + info);
    }
    await page.screenshot({ path: path.join(output, "central-escuro.png") });
  });
  await check("Outras abas da Central e Trabalhos ativos continuam no tema delas", async () => {
    const frame = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.evaluate(() => window.__go("/admin/fleet", { state: { activeTab: "fleet" } })); await page.waitForFunction(() => window.__route.state?.activeTab === "fleet"); await frame();
    assert.equal(await rota(), true, "aba Frota");
    // 1.0.706: as telas de gestão aprovadas (Frota incluída) usam em pé o mesmo piso petróleo da Central.
    assert.equal((await shellBg()).header, "rgb(19, 22, 22)", "a Frota em pé usa o tema aprovado da gestão");
    const fleet = await page.evaluate(() => { const h = [...document.querySelectorAll(".nvu-workspace-page-heading h1")].find(n => n.getClientRects().length); return h && { text: h.textContent, font: getComputedStyle(h).fontFamily, transform: getComputedStyle(h).textTransform }; });
    assert(fleet, "Frota has its page title"); assert.match(fleet.font, /Saira NVU/); assert.equal(fleet.transform, "uppercase");
    await page.evaluate(() => window.__go("/admin/fleet", { state: { activeTab: "operations" } })); await page.getByTestId("management-dashboard").waitFor(); await frame();
    assert.equal(await rota(), true); assert.equal((await shellBg()).header, "rgb(19, 22, 22)");
    await page.locator(".nvu-cg-card", { hasText: "Trabalhos ativos" }).click(); await frame();
    assert.equal(await page.locator("[data-testid=management-dashboard]:visible").count(), 0);
    assert.equal(await rota(), true, "Trabalhos ativos");
    await page.evaluate(() => window.__go("/admin/fleet", { state: { activeTab: "operations" } })); await page.getByTestId("management-dashboard").waitFor(); await frame();
    assert.equal(await rota(), true);
    assert((await readMetrics()).every(m => m.animating === "false"), "voltar à Central não reinicia a contagem");
    assert.equal(await page.evaluate(() => document.getAnimations().filter(a => a.animationName === "nvu-cg-enter").length), 0, "voltar à Central não repete a entrada");
    assert.equal(await page.locator(".nvu-cg").getAttribute("data-cg-enter"), "done");
  });
  await check("Também no claro: piso claro do Painel, cartões verde-água e marcador verde", async () => {
    await setTheme("light"); assert.equal(await rota(), true);
    const h = await heading();
    assert.deepEqual(h.texts, ["Central de gestão", "Resultados e ferramentas da sua empresa."], JSON.stringify(h));
    assert(Math.abs(h.h1Center - h.mid) <= 2, JSON.stringify(h)); assert.equal(h.pBorder, "0px"); assert.equal(h.pBg, "rgba(0, 0, 0, 0)");
    const s = await page.evaluate(() => { const q = s => document.querySelector(s), cs = s => getComputedStyle(q(s)); return { shell: cs(".nvu-workspace-shell").backgroundImage, header: cs(".nvu-admin-header").backgroundImage,
      h1: cs(".nvu-workspace-page-title h1").color, marker: getComputedStyle(q(".nvu-central-company-name"), "::before").backgroundColor, frame: cs(".nvu-cg-frame-line").stroke, tile: cs(".nvu-cg-tile").clipPath,
      badge: cs(".nvu-cg-badge").backgroundColor, value: cs(".nvu-cg-value").color }; });
    assert.match(s.shell, /rgb\(242, 244, 244\)/, JSON.stringify(s)); assert.match(s.header, /rgb\(242, 244, 244\)/, JSON.stringify(s));
    assert.equal(s.h1, "rgb(32, 36, 36)"); assert.equal(s.marker, "rgb(15, 118, 128)"); assert.match(s.frame, /rgba\(15, 118, 128/); assert.match(s.tile, /^polygon/); assert.equal(s.badge, "rgb(44, 51, 54)"); assert.equal(s.value, "rgb(32, 36, 36)");
    const l = await cgLayout(); assert(l.page <= 2 && [...l.wide, ...l.tiles].every(c => !c.clipped && c.box.bottom <= l.dock.top - 8), JSON.stringify(l));
    await page.screenshot({ path: path.join(output, "central-claro.png") });
  });
  await check("Telas estreitas e baixas: a página rola sem cortes; A3 em paisagem igual e retorno ao retrato", async () => {
    await setTheme("dark");
    for (const [width, height] of [[320, 640], [360, 560]]) {
      await page.setViewportSize({ width, height }); await page.waitForTimeout(150);
      const l = await cgLayout(), info = JSON.stringify({ width, height, l });
      assert(l.page > 0 && l.overflowX <= 0, "rola só na vertical: " + info); assert(l.heading.right <= l.tab.left + 1, info);
      assert([...l.wide, ...l.tiles].every(c => !c.clipped), "nenhum rótulo cortado: " + info);
    }
    await checkHorizontal(page, false);
    await page.screenshot({ path: path.join(output, "central-escuro-915x412.png") });
    await page.setViewportSize({ width: 360, height: 780 }); await page.waitForTimeout(150);
    const l = await cgLayout(); assert.equal(await page.locator('.nvu-central-dashboard[data-cg="portrait"]').count(), 1); assert(l.overflowX <= 0 && l.tiles.length === 8, JSON.stringify(l));
    await page.screenshot({ path: path.join(output, "central-escuro-360.png") });
  });
  assert.deepEqual(errors, [], "Browser exceptions"); assert.deepEqual(outbound, [], "Unexpected external access");
  await fs.mkdir("reports", { recursive: true }); await fs.writeFile("reports/rota-675-central-ui.json", JSON.stringify({ suite: "rota-675-central-ui", results }, null, 2));
  console.log("ROTA_675_CENTRAL_UI_PASS " + results.length + " checks");
} catch (error) { console.error("BROWSER_ERRORS", errors); await page.screenshot({ path: path.join(output, "failure.png"), fullPage: true }); throw error; }
finally { await browser.close(); }
