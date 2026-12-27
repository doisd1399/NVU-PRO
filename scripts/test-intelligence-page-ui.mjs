// NVU Intelligence, Assistente de voz e Frota nas rotas reais (AdminLayout → AssistantPage / Fleet → VehiclesTab) com o CSS de
// produção (dist). Só a sessão e o acesso remoto são simulados. Confere: um fundo só, nada fora da largura, rodapé à vista,
// tipo do veículo perguntado e salvo. NVU_SHOTS=pasta guarda as capturas.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";
import { dragRow } from "./lib/drag-row.mjs";

const root = process.cwd(), shots = process.env.NVU_SHOTS;
if (shots) await fs.mkdir(shots, { recursive: true });
const assets = (await fs.readdir("dist/assets")).filter((n) => n.endsWith(".css")).sort((a, b) => Number(!a.startsWith("index-")) - Number(!b.startsWith("index-")));
assert(assets.length, "Faça o build antes deste teste");
const css = (await Promise.all(assets.map((n) => fs.readFile(path.join("dist/assets", n), "utf8")))).join("\n");
const avatar = `data:image/png;base64,${(await fs.readFile("scripts/fixtures/central-management/avatar.png")).toString("base64")}`;
const fixtures = `
import React,{createContext,useContext,useSyncExternalStore} from "react";
const noop=()=>{},load=async()=>{},empty=[],avatar=${JSON.stringify(avatar)};
const q=new URLSearchParams(location.search),rich=!["new","empty"].includes(q.get("scene"));
const listeners=new Set();let revision=0;const publish=()=>{revision++;listeners.forEach(f=>f());};
const useFixture=()=>useSyncExternalStore(f=>{listeners.add(f);return()=>listeners.delete(f);},()=>revision);
const names=["Lucas Almeida","Mariana Souza","Rafael Costa","Beatriz Lima"];
const users=[{id:"admin",name:"David Canto",profilePhotoURL:avatar,status:"active",roles:["admin","driver"]},...names.map((name,i)=>({id:"d"+i,name,status:"active",roles:["driver"],...(i===0?{profilePhotoURL:avatar}:{})}))];
const companies=[{id:"dc",companyName:"DC Transportes",ownerId:"admin",userId:"admin",simulatorId:"gto",simulator:"GTO",status:"active"}];
const simulators=[{id:"gto",name:"GTO"}];
let vehicles=[["v1","Scania R 500","carreta"],["v2","Volvo FH 540","carreta"],["v3","Mercedes Atego 2430","truck"],["v4","Iveco Tector"],["v5","DAF XF 530"],["v6","Volkswagen Constellation 24.280"]]
 .map(([id,name,vehicleCategory])=>({id,name,companyId:"dc",paintCode:"",status:"available",...(rich&&vehicleCategory?{vehicleCategory}:{})}));if(q.get("scene")==="empty")vehicles=[];
window.__fleet=()=>vehicles;window.__saved=[];
const updateVehicle=async(id,patch)=>{window.__saved.push({id,...patch});vehicles=vehicles.map(v=>v.id===id?{...v,...patch}:v);publish();};
const addVehicle=async data=>{window.__saved.push({added:true,...data});vehicles=[...vehicles,{id:"n"+vehicles.length,companyId:"dc",status:"available",...data}];publish();};
const jobs=[{id:"j1",operationId:"j1",companyId:"dc",driverId:"d0",vehicleId:"v1",simulatorId:"gto",status:"active",progress:4,totalDeliveries:12}];
export function useSessionStore(){useFixture();return {currentUser:users[0],activeRole:"admin",switchRole:load,logOutApp:load,setSeniorMode:noop,updateUserProfile:load};}
export function useCompanyStore(){useFixture();const m=users.map(u=>({id:"m"+u.id,userId:u.id,companyId:"dc",roles:u.roles,status:"active"}));return {activeCompanyId:"dc",setActiveCompanyId:noop,companies,allCompanies:companies,memberships:m,allCompanyMembers:m,allCompanyMembersReady:true,recruitmentApplications:empty,driverRequests:empty};}
export function useOperationalStore(){useFixture();return {sequences:empty,addVehicle,updateVehicle,deleteVehicle:load,createSequence:load,updateSequence:async(id,patch)=>{(window.__renames||=[]).push({id,...patch});folders=folders.map(f=>f.id===id?{...f,...patch}:f);},deleteSequence:load,users,contracts:empty,jobs,vehicles,trailers,simulators,cancelJob:load,rejectJobDemand:load,operationalDataReady:true,operationalDataRefreshing:false};}
export function useActivityStore(){return {jobDemands:empty};}
export function useNotificationStore(){return {notifications:empty,markNotificationAsRead:load};}
export function useTripHistory(){return {historicoTrips:empty,loading:false};}
export function useVehiclePhoto(){return {src:""};}
export function useProfileCover(){return {src:"",pending:false,failed:false,retry:noop};}
export function usePersistentRankingImage(src){return {src,onLoad:noop,onError:noop};}
export const auth={currentUser:{uid:"admin",getIdToken:async()=>"t"}},db={},storage={},functions={};
export function onIdTokenChanged(a,fn){queueMicrotask(()=>fn(a.currentUser));return noop;}
export const preloadRoute=load,preloadFleetPanel=load,preloadWorkspacePage=load,warmRegisteredRankingPhotos=load,waitForRankingWarmup=load,beginRankingWarmupSession=noop;
export function CompactProfileEditorModal(){return null;}export function GlobalMenu(){return null;}export function AvailableVehiclesButton(){return <button>Veículos disponíveis</button>;}
export function OperationalQueuesManager({onClose}){return <div role="dialog" aria-label="Filas"><button onClick={onClose}>Fechar filas</button></div>;}
const trailers=[{id:"s",name:"Sider",companyId:"dc"},{id:"r",name:"Rodotrem",companyId:"dc"}];
const work=[["truck","Baú",6,2],["carreta","s",12,4],["truck","Carga aberta",6,2],["carreta","r",12,7],["carreta","s",12,4],["truck","Baú",6,2]];
const label={truck:"Truck",carreta:"Carreta",onibus:"Ônibus"},contracts=work.map(([intelligenceKind,item,totalDeliveries,deadlineDays],i)=>({id:"c"+i,companyId:"dc",intelligenceKind,name:label[intelligenceKind]+" · "+(trailers.find(t=>t.id===item)?.name||item),totalDeliveries,deadlineDays}));
let folders=rich?[{id:"f1",name:"Missão 01",token:"t"},{id:"f2",name:"Missão 02",token:"t2"}]:[];
let settings={companyId:"dc",schemaVersion:1,revision:3,vehicleIds:null,driverVehicles:[],plan:{repeat:true},queues:rich?[{id:"f1",folderId:"f1",state:"active",audience:"all",driverIds:[],orderIds:contracts.map(c=>c.id),mission:{fleet:{truck:{vehicles:["v3"],minimum:0},carreta:{vehicles:["v1","v2","v5"],minimum:3}},newcomers:true}},{id:"f2",folderId:"f2",state:"paused",audience:"all",driverIds:[],orderIds:["c0"],mission:{fleet:{truck:{vehicles:["v3"],minimum:0}},newcomers:true}}]:[]};
let assets=0;
const api={scopeKey:"dc:admin",loadPreparation:async()=>({ready:true,enabled:true}),
 loadCatalog:async()=>({settings,configRevision:settings.revision,companyId:"dc",folders,drivers:users.slice(1).map(u=>({id:u.id,name:u.name})),vehicles:vehicles.map(({id,name})=>({id,name})),trailers,contracts}),
 loadProgress:async id=>{const done=[2,4,0,6][Number(id.slice(1))];return {driverId:id,viewToken:"v",currentJob:done<6?{id:"j1"}:null,reason:id==="d2"?"review":"ok",queues:[{id:"f1",name:"Missão 01",state:"active",count:6,done},{id:"q0",name:"Extras",state:"active",count:3,done:1}],
  intelligence:{cycle:1,kind:"carreta",missionName:"Missão 01",closed:false,choice:{ids:["v1","v2"],current:"v1",count:1,minimum:3,locked:done<4,lastJob:null}},items:contracts.map((c,i)=>({...c,queueId:"f1",folderName:"Missão 01",position:i,state:i<done?"done":i===done?"current":"pending"}))};},
 save:async input=>{(window.__actions||=[]).push(input);if(input.action==="newModel"){const id="x"+(++assets);if(input.asset==="trailer")trailers.push({id,name:input.name,companyId:"dc"});else vehicles=[...vehicles,{id,name:input.name,companyId:"dc",status:"available"}];publish();}if(window.__refuse){window.__refuse=false;throw new Error("A configuração mudou.");}
 if(input.expectedRevision!==settings.revision)throw new Error("revisão antiga "+input.expectedRevision+" x "+settings.revision);
 let queues=settings.queues;if(input.action==="saveQueue")queues=queues.map(q=>q.id===input.queue.folderId?{...q,...input.queue}:q);if(input.action==="reorderQueues")queues=input.queueIds.map(id=>queues.find(q=>q.id===id));if(input.action==="missionFleet")queues=queues.map(q=>q.id===input.queueId?{...q,mission:{...q.mission,fleet:input.fleet}}:q);
 settings={...settings,queues,revision:settings.revision+1};return {settings};}};
export const AutomaticOperationsContext=createContext(api);export const useAutomaticOperations=()=>useContext(AutomaticOperationsContext),useOptionalAutomaticOperations=useAutomaticOperations;
export default function Secondary(){return <div data-testid="secondary-page">Ferramenta da empresa</div>;}
`;
const adapters = new Set(["AppContext.tsx", "CompanyContext.tsx", "NotificationsContext.tsx", "AutomaticOperationsProvider.tsx", "useTripHistory.ts", "useVehiclePhoto.ts", "usePersistentRankingImage.ts", "useProfileCover.ts", "firebase.ts", "routePreload.ts", "rankingPhotoWarmup.ts", "CompactProfileEditorModal.tsx", "GlobalMenu.tsx", "OperationalQueuesManager.tsx",
  "CompanyTab.tsx", "TrailersTab.tsx", "DriversTab.tsx", "ContractsTab.tsx", "RecruitmentTab.tsx", "TripHistory.tsx", "Reports.tsx", "OperationsTab.tsx"]);
const FIRESTORE = "const e={docs:[],empty:true,size:0,forEach(){},docChanges:()=>[],metadata:{}};const f=()=>({});export const doc=f,collection=f,query=f,where=f,orderBy=f,limit=f,serverTimestamp=f,startAfter=f,documentId=f,increment=f,arrayUnion=f,arrayRemove=f,deleteField=f,writeBatch=f,getFirestore=f,limitToLast=f,startAt=f,endAt=f,endBefore=f,or=f,and=f,getCountFromServer=f,getAggregateFromServer=f,sum=f,count=f,average=f,initializeFirestore=f,persistentLocalCache=f,persistentMultipleTabManager=f;export const onSnapshot=()=>()=>{};const m=async()=>({exists:()=>false,data:()=>undefined});export const getDoc=m,getDocFromServer=m,getDocFromCache=m,setDoc=m,updateDoc=m,addDoc=m,deleteDoc=m,runTransaction=m;const l=async()=>e;export const getDocs=l,getDocsFromServer=l,getDocsFromCache=l;export class Timestamp{static now(){return new Timestamp()}toMillis(){return Date.now()}toDate(){return new Date()}}export class FieldPath{}export class Bytes{}export class GeoPoint{}";
const NOW = Date.now(), H = 36e5;
const bundle = await build({
  stdin: { resolveDir: root, sourcefile: "intelligence-page-qa.tsx", loader: "tsx", contents: `
import React from "react";import {createRoot} from "react-dom/client";import {MemoryRouter,Routes,Route,useNavigate} from "react-router-dom";import {Toaster} from "sonner";
import AdminLayout from "./src/layouts/AdminLayout";import {DesktopFrame} from "./src/components/desktop/DesktopFrame";import Fleet from "./src/pages/admin/Fleet";import AssistantPage from "./src/pages/AssistantPage";
import {voiceAssistant} from "./src/lib/voiceAssistant";import {assistantRuntime} from "./src/lib/assistant/runtime";
window.Audio=class{volume=1;onended=null;constructor(s){this.src=s}play(){return Promise.resolve()}pause(){}removeAttribute(){}load(){}};
const q=new URLSearchParams(location.search);document.documentElement.classList.toggle("dark",q.get("theme")!=="light");try{localStorage.setItem("theme",q.get("theme")==="light"?"light":"dark");}catch{}
voiceAssistant.setContext({userId:"admin",role:"admin",companyId:"dc",simulatorId:"gto",route:"/admin"});voiceAssistant.updateSettings({enabled:true,voice:"male",volume:.65});
assistantRuntime.configure({accountId:"admin",role:"admin",companyId:"dc",simulatorKey:"gto"},{online:()=>true,pendingSync:()=>0});assistantRuntime.setDirectory([["d0","Lucas Almeida"],["d1","Mariana Souza"]]);
const job=o=>({companyId:"dc",simulatorId:"gto",status:"active",totalDeliveries:12,progress:7,startedAt:${NOW - 80 * H},...o});
assistantRuntime.ingest("jobs",{loaded:true,synchronized:true,rows:[job({id:"a",driverId:"d0",contractName:"Sider · Carreta",dueAt:${NOW - 27 * H}}),job({id:"b",driverId:"d1",contractName:"Baú · Truck",progress:12,status:"awaiting_completion",dueAt:${NOW + 40 * H}})]});
assistantRuntime.ingest("members",{loaded:true,rows:[]});assistantRuntime.ingest("candidates",{loaded:true,rows:[{id:"k",companyId:"dc",status:"pending",fullName:"Fulano",createdAt:${NOW - 30 * H}}]});assistantRuntime.ingest("partnerships",{loaded:true,rows:[]});assistantRuntime.ingest("payments",{loaded:true,rows:[]});
const Go=()=>{window.__go=useNavigate();return null;};
createRoot(document.getElementById("root")).render(<MemoryRouter initialEntries={[q.get("at")==="fleet"?{pathname:"/admin/fleet",state:{activeTab:"fleet",activeFleetTab:"vehicles"}}:"/admin/assistente"]}><DesktopFrame pathname="/admin"/><Toaster position="top-right" richColors/><Go/><Routes><Route path="/admin" element={<AdminLayout/>}><Route path="fleet" element={<Fleet/>}/><Route path="assistente" element={<AssistantPage/>}/><Route path="*" element={<div>Destino</div>}/></Route></Routes></MemoryRouter>);` },
  bundle: true, write: false, outfile: "x.js", format: "iife", platform: "browser", jsx: "automatic", loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"test"', "import.meta.env.BASE_URL": '"/"', "import.meta.env.PROD": "false" },
  plugins: [{ name: "adapters", setup(b) {
    b.onResolve({ filter: /^firebase\/firestore$/ }, () => ({ path: "firestore", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: FIRESTORE, loader: "js" }));
    b.onResolve({ filter: /^page-fixtures$/ }, () => ({ path: "fixtures", namespace: "fixture" }));
    b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: fixtures, resolveDir: root, loader: "tsx" }));
    b.onLoad({ filter: /src[\\/].*\.tsx?$/ }, (args) => adapters.has(path.basename(args.path)) ? { contents: 'export * from "page-fixtures";export {default} from "page-fixtures";', resolveDir: root, loader: "tsx" } : undefined);
  } }],
});
const js = bundle.outputFiles.find((f) => f.path.endsWith(".js")).text.replace(/<\/script/gi, "<\\/script");
const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`;
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const only = process.env.NVU_ONLY;

async function open({ width, height, theme = "dark", scene = "rich", at = "", touch = true }) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: shots ? 2 : 1, isMobile: touch, hasTouch: touch });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") return route.abort();
    if (/\.woff2$/.test(url.pathname)) for (const base of ["dist", "public"]) try { return await route.fulfill({ contentType: "font/woff2", body: await fs.readFile(path.join(base, url.pathname)) }); } catch { /* tenta a próxima pasta */ }
    return route.request().resourceType() === "document" ? route.fulfill({ contentType: "text/html", body: html }) : route.fulfill({ status: 404, body: "" });
  });
  await page.goto(`http://127.0.0.1:43829/?theme=${theme}&scene=${scene}&at=${at}`);
  const tag = `${width}x${height}-${theme}`;
  const click = (name, i = 0) => page.getByRole("button", { name }).nth(i).click();
  /** Um fundo só (nenhum contêiner da página pinta por cima do piso) e nada passando da largura. */
  const look = async (name) => {
    await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(260);
    const r = await page.evaluate(() => {
      const el = document.querySelector(".nvu-central-page"), clear = (n) => { const s = getComputedStyle(n); return s.backgroundColor === "rgba(0, 0, 0, 0)" && s.backgroundImage === "none"; };
      const over = [...document.querySelectorAll(".nvu-central-page *, [role=dialog] *")].filter((n) => { const b = n.getBoundingClientRect(); return b.width > 1 && (b.right > innerWidth + 1 || b.left < -1) && !n.closest(".ni-drivers, .ni-busy, .sr-only") && getComputedStyle(n).position !== "absolute"; });
      const cut = [...document.querySelectorAll(".nk :is(b, h1, h2, h3, small, button)")].filter((n) => n.checkVisibility() && n.scrollWidth > n.clientWidth + 2 && getComputedStyle(n).overflow !== "visible" && getComputedStyle(n).textOverflow !== "ellipsis");
      return { page: !el || clear(el), stack: !el || clear(el.querySelector(".nvu-central-stack") || el), portrait: innerHeight > innerWidth, over: over.slice(0, 3).map((n) => n.className + ":" + n.textContent.slice(0, 40)), cut: cut.slice(0, 3).map((n) => n.className + ":" + n.textContent.slice(0, 40)), wide: document.documentElement.scrollWidth > innerWidth };
    });
    if (shots) { await page.screenshot({ path: path.join(shots, `${name}-${tag}.png`) }); }
    assert(r.page, `${name} ${tag}: a página pinta um segundo fundo`);
    assert(r.stack, `${name} ${tag}: o conteúdo pinta um segundo fundo`);
    assert.deepEqual(r.over, [], `${name} ${tag}: fora da largura`); assert(!r.wide, `${name} ${tag}: rolagem lateral`);
    assert.deepEqual(r.cut, [], `${name} ${tag}: texto cortado`);
  };
  const full = async (name) => { if (shots) { const h = await page.evaluate(() => { const m = [...document.querySelectorAll("*")].filter((n) => n.scrollHeight > n.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(n).overflowY)); return Math.max(document.documentElement.scrollHeight, ...m.map((n) => n.scrollHeight + n.getBoundingClientRect().top)); }); await page.setViewportSize({ width, height: Math.min(3200, Math.ceil(h)) }); await page.waitForTimeout(150); await page.screenshot({ path: path.join(shots, `${name}-${tag}-inteira.png`) }); await page.setViewportSize({ width, height }); await page.waitForTimeout(100); } };
  const close = async () => { assert.deepEqual(errors, [], "erros na página"); await context.close(); };
  return { page, click, look, full, close, tag };
}

async function tour(options) {
  const { page, click, look, full, close, tag } = await open(options);
  await page.getByRole("heading", { name: "Missão 01", exact: true }).waitFor(); await look("01-inicio"); if (options.height > options.width) await full("01-inicio");
  const names = () => page.evaluate(() => (window.__actions || []).map((a) => a.action)), touch = options.touch !== false;
  // Ordem entre as missões: arraste no início, salva sozinha.
  await dragRow(page, "Ordem das missões", 0, 1, { touch }); await page.getByText("Ordem salva").waitFor();
  assert.deepEqual(await page.evaluate(() => window.__actions.at(-1).queueIds), ["f2", "f1"], "a nova ordem das missões é gravada");
  await dragRow(page, "Ordem das missões", 1, 0, { touch }); await page.waitForFunction(() => window.__actions.length === 2);
  // Nome: edita no cartão do início.
  await click("Editar nome de Missão 02"); await page.getByLabel("Nome da missão").fill("Rota do Sul"); await look("01-renomear"); await click("Salvar nome");
  await page.getByRole("heading", { name: "Rota do Sul", exact: true }).waitFor(); assert.deepEqual(await page.evaluate(() => window.__renames), [{ id: "f2", name: "Rota do Sul" }]);
  await page.getByText("Nome atualizado.").waitFor({ state: "detached", timeout: 9000 }).catch(() => {});
  assert.deepEqual(await page.locator(".ni-fleet b").allTextContents(), ["Truck", "Carreta"], "a frota mostra só os tipos que a empresa tem");
  await click("Ver operações"); await page.getByRole("heading", { name: "Veículos" }).waitFor(); await look("02-missao"); await full("02-missao");
  // Um cartão por tipo; tocar mostra só os veículos dele.
  const garage = page.locator(".ni-garage-card"); assert.equal(await garage.count(), 2); assert.equal(await page.locator(".ni-garage-list").count(), 0, "as listas começam fechadas");
  await garage.nth(1).getByRole("button").first().click(); await page.getByRole("group", { name: "Veículos: Carreta" }).waitFor(); await look("02-missao-veiculos"); await full("02-missao-veiculos");
  // Operações: dois arrastes seguidos viram a ordem final; recusa do servidor devolve a ordem confirmada.
  const first = () => page.getByRole("list", { name: "Operações da missão" }).locator(":scope > li").first().locator(".nk-grow b").textContent();
  await dragRow(page, "Operações da missão", 0, 1, { touch }); assert.equal(await first(), "Sider", "a tela muda na hora");
  await dragRow(page, "Operações da missão", 1, 3, { touch }); await page.getByText("Ordem salva").waitFor();
  assert.deepEqual(await page.evaluate(() => window.__actions.at(-1).queue.orderIds), ["c1", "c2", "c3", "c0", "c4", "c5"]);
  assert.equal((await names()).filter((a) => a === "saveQueue").length <= 2, true); await look("02-missao-ordem");
  await page.evaluate(() => { window.__refuse = true; }); await dragRow(page, "Operações da missão", 0, 1, { touch }); assert.equal(await first(), "Aberta", "a carroceria gravada como Carga aberta aparece como Aberta");
  await page.waitForFunction(() => document.querySelector('[aria-label="Operações da missão"] .nk-grow b').textContent === "Sider");
  // A DAF está na missão sem tipo: não dá para salvar os veículos enquanto isso não for resolvido.
  assert(await page.getByRole("button", { name: "Salvar veículos" }).isDisabled(), "missão com veículo sem tipo não salva");
  await click("Voltar"); await click(/veículos sem tipo/); await look("03-tipos");
  assert(await page.getByRole("button", { name: "Escolha os tipos" }).isDisabled());
  await page.getByRole("radiogroup", { name: "Tipo de Iveco Tector" }).getByRole("radio", { name: "Truck" }).click(); await look("03-tipos-1");
  await click("Salvar 1 veículo"); await page.getByText("2 veículos sem tipo").waitFor();
  assert.deepEqual(await page.evaluate(() => window.__saved), [{ id: "v4", vehicleCategory: "truck" }], "o tipo fica salvo na frota");
  if (options.height > options.width) { await click(/Progresso por motorista/); } else await click(/Lucas Almeida/);
  await page.getByRole("heading", { name: "Lucas Almeida" }).waitFor(); await look("04-progresso"); await full("04-progresso");
  await click("Voltar"); await click("Nova missão"); await look("05-etapa1-vazia");
  await click("Truck"); await click("Carreta"); await look("05-etapa1"); await click("Continuar");
  await page.getByRole("heading", { name: "Com quais veículos?" }).waitFor();
  await click(/Volkswagen Constellation/); await page.getByRole("dialog").waitFor(); await look("06-pergunta-tipo");
  const confirm = page.getByRole("button", { name: "Salvar e usar na missão" }); assert(await confirm.isDisabled(), "sem tipo não confirma");
  await page.getByRole("dialog").getByRole("radio", { name: "Truck" }).click(); await confirm.click(); await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.equal(await page.getByRole("button", { name: /Volkswagen Constellation/ }).getAttribute("aria-pressed"), "true", "o veículo entra na missão");
  await click("Baú"); assert.equal(await page.getByRole("group", { name: "Tipo" }).getByRole("button", { name: "Truck" }).getAttribute("aria-pressed"), "true", "escolher a carroceria do Truck não pula para a Carreta"); await click("Aberta"); await page.getByRole("button", { name: "Caçamba", exact: true }).waitFor(); await look("07-etapa2-truck"); await click("Continuar para Carreta");
  await page.getByRole("button", { name: "Sider" }).waitFor(); await click("Sider"); await click("Rodotrem"); await look("07-etapa2-carreta"); await full("07-etapa2-carreta");
  await click("Continuar"); await page.getByLabel("Truck Baú operações", { exact: true }).fill("3"); await look("08-etapa3"); await click("Aumentar Carreta Sider operações");
  await click("Continuar"); await look("09-etapa4"); await full("09-etapa4"); await click("Continuar"); await look("10-etapa5");
  await page.getByText("Veículos e distribuição").click();
  const rules = await page.locator(".ni-summary > p").allTextContents(); assert(rules.length === 3 && rules[2].startsWith("Motoristas"), "tipos e motoristas no resumo");
  assert(!/Volkswagen|Scania|Volvo|DAF/.test(rules.join()), "o resumo não lista os nomes dos veículos"); await look("10-etapa5-distribuicao");
  await click(/^Ver .*selecionados?$/); await page.getByRole("dialog", { name: "Veículos selecionados" }).getByText("Volkswagen Constellation").waitFor(); await page.waitForTimeout(250); await look("10-etapa5-veiculos");
  await click("Fechar veículos selecionados"); await page.getByRole("dialog").waitFor({ state: "detached" }); await page.getByText("Veículos e distribuição").click();
  await click("Ordenar"); await look("10-etapa5-ordenar"); await dragRow(page, "Ordem das operações", 0, 2, { touch }); await full("10-etapa5-ordenar");
  const foot = await page.locator(".ni-foot").boundingBox(); assert(foot.y + foot.height <= options.height + 1 && foot.y > options.height / 2, `${tag}: rodapé fixo à vista`);
  await click("Ativar missão"); await page.getByText("Missão ativada.").waitFor();
  const mission = (await page.evaluate(() => window.__actions)).find((a) => a.action === "saveMission");
  assert.equal(mission.operations.length, 7); assert(!mission.fleet.carreta.vehicles.includes("v5"), "veículo sem tipo não vai para a missão"); assert(mission.fleet.truck.vehicles.includes("v6"));
  await click("Assistente de voz"); await page.getByRole("switch", { name: "Ativar assistente de voz" }).waitFor(); await look("11-voz"); await full("11-voz");
  assert.equal(await page.locator(".nvu-workspace-page-title h1").textContent(), "NVU Intelligence");
  await click("Preferências do assistente"); await page.getByRole("dialog", { name: "Preferências de voz" }).waitFor(); await page.waitForTimeout(250); await look("12-preferencias");
  if (shots) { await page.locator(".nvu-voice-sheet-body").evaluate((n) => n.scrollTo(0, 700)); await page.waitForTimeout(100); await page.screenshot({ path: path.join(shots, `12-preferencias-b-${tag}.png`) }); }
  await click("Fechar"); await page.getByRole("tab", { name: "Como está a empresa?" }).click(); await look("11-voz-empresa");
  await click("Situação detalhada e mensagens"); await page.waitForTimeout(250); await look("13-situacao"); await click("Fechar");
  await click("Missões"); await page.getByRole("heading", { name: "Missão 01", exact: true }).waitFor();
  await close(); console.log(`PASS percurso ${tag}`);
}
async function fleet(options) {
  const { page, click, look, full, close, tag } = await open({ ...options, at: "fleet" });
  await page.getByRole("heading", { name: /Falta o tipo/ }).waitFor(); await look("20-frota"); await full("20-frota");
  assert.deepEqual(await page.locator("[data-fleet-type]").evaluateAll((n) => n.map((x) => x.dataset.fleetType + x.querySelectorAll(".nvu-fleet-asset-row").length)), ["none3", "truck1", "carreta2"], "quem não tem tipo vem primeiro");
  await click("Definir tipo de Iveco Tector"); await page.getByRole("dialog").getByRole("radio", { name: "Truck" }).click(); await look("21-frota-pergunta"); await click("Salvar tipo");
  await page.getByRole("dialog").waitFor({ state: "detached" }); assert.deepEqual(await page.evaluate(() => window.__saved.at(-1)), { id: "v4", vehicleCategory: "truck" });
  await click("Editar DAF XF 530"); await page.getByRole("menu").getByRole("menuitem", { name: "Excluir veículo" }).waitFor(); await look("22-frota-opcoes"); await page.getByRole("menuitem", { name: "Editar veículo" }).click(); const dialog = page.getByRole("dialog"); await dialog.waitFor(); await look("22-frota-editar");
  assert(await dialog.getByRole("button", { name: /Salvar/ }).isDisabled(), "veículo antigo: só salva depois de informar o tipo");
  await dialog.getByRole("radio", { name: "Carreta" }).click(); await dialog.getByRole("button", { name: /Salvar/ }).click(); await dialog.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => window.__saved.at(-1).vehicleCategory), "carreta");
  await click("Registrar veículo"); await page.getByPlaceholder(/./).first().fill("Marcopolo G8"); await look("23-frota-novo");
  const submit = page.getByRole("dialog").locator("button[type=submit]"); assert(await submit.isDisabled(), "novo veículo exige o tipo");
  await page.getByRole("dialog").getByRole("radio", { name: "Ônibus" }).click(); await submit.click();
  await page.getByText("Marcopolo G8").waitFor(); assert.equal(await page.evaluate(() => window.__saved.at(-1).vehicleCategory), "bus");
  await close(); console.log(`PASS frota ${tag}`);
}
async function firstMission(options) {
  const { page, look, close, click, tag } = await open({ scene: "new", ...options });
  await page.getByRole("button", { name: "Criar com o Intelligence" }).waitFor(); await look("30-primeira"); assert.equal(await page.getByText("Montar manualmente").count(), 0); await click("Criar com o Intelligence");
  // Sem veículo cadastrado em um tipo, o tipo (e as carrocerias do Truck) não aparece.
  const type = (name) => page.locator(".ni-type").filter({ hasText: name });
  assert.equal(await page.locator(".ni-type").count(), 0, "nenhum tipo sem veículo cadastrado"); assert(await page.getByRole("button", { name: "Continuar" }).isDisabled()); await look("30-sem-tipo");
  if (await page.getByLabel("Nome do veículo").count()) { await page.getByLabel("Nome do veículo").fill("Atego 2430"); await page.locator(".ni-first form button").click(); } else await click(/Volkswagen Constellation/);
  await page.getByRole("dialog").getByRole("radio", { name: "Truck" }).click(); await page.getByRole("dialog").getByRole("button", { name: /Cadastrar veículo|Salvar e usar/ }).click(); await page.getByRole("dialog").waitFor({ state: "detached" });
  await type("Truck").waitFor(); assert.equal(await page.locator(".ni-type").count(), 1, "só o Truck passa a aparecer"); await look("30-com-truck");
  assert.equal(await type("Truck").getAttribute("aria-pressed"), "true"); await click("Continuar");
  assert.deepEqual(await page.locator(".ni-pair > div").nth(1).locator(".nk-card button").allInnerTexts().then((l) => l.map((t) => t.trim())), ["Baú", "Aberta", "Caçamba"], "carrocerias do Truck"); await look("30-carrocerias");
  await click("Voltar"); await click("Salvar rascunho e sair");
  await page.getByText("Rascunho · Etapa 1 de 5").waitFor(); await look("31-rascunho"); await click("Descartar rascunho"); await page.getByRole("button", { name: "Criar com o Intelligence" }).waitFor();
  await close(); console.log(`PASS primeira missão ${tag}`);
}
const phone = { width: 390, height: 844 }, small = { width: 360, height: 740 }, light = { width: 412, height: 915, theme: "light" }, side = { width: 844, height: 390 }, desk = { width: 1366, height: 860, touch: false };
const runs = [["tour", phone], ["tour", light], ["tour", side], ["tour", desk], ["fleet", phone], ["fleet", { ...light }], ["fleet", side], ["fleet", desk], ["first", { width: 320, height: 640 }], ["first", small], ["first", { width: 393, height: 852, scene: "empty" }], ["first", desk], ["tour", { width: 320, height: 640 }]];
const failures = [];
try {
  const queue = runs.filter(([kind, o]) => !only || only.split(",").includes(`${kind}:${o.width}`));
  await Promise.all(Array.from({ length: 3 }, async () => { for (let r; (r = queue.shift());) try { await { tour, fleet, first: firstMission }[r[0]](r[1]); } catch (e) { failures.push(e); console.error(`FAIL ${r[0]} ${r[1].width}: ${String(e.message).slice(0, 700)}`); } }));
} finally { await browser.close(); }
if (failures.length) process.exit(1);
console.log("INTELLIGENCE_PAGE_PASS");
