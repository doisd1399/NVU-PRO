// NVU Intelligence, Assistente de voz e Frota nas rotas reais (AdminLayout → AssistantPage / Fleet → VehiclesTab) com o CSS de
// produção (dist). Só a sessão e o acesso remoto são simulados. Confere: um fundo só, nada fora da largura, rodapé à vista,
// tipo do veículo perguntado e salvo. NVU_SHOTS=pasta guarda as capturas.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";
import { dragRow } from "./lib/drag-row.mjs";
import { viteWorker } from "./lib/vite-worker.mjs";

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
const edit=q.get("scene")==="edit",direct=q.get("scene")==="direct",team=q.get("scene")==="team"||edit||direct,driver=q.get("role")==="driver",H=36e5,NOW=Date.now();
const names=["Lucas Almeida","Mariana Souza","Rafael Costa","Beatriz Lima",...(team&&!driver?["Diego Martins","Elaine Castro","Fábio Nunes","Gustavo Pires","Helena Dias","Igor Teles","Juliana Prado","Kleber Rocha","Larissa Melo do Nascimento","Marcos Alves","Nilton Barros"]:[])];
const users=[{id:"admin",name:"David Canto",profilePhotoURL:avatar,status:"active",roles:["admin","driver"]},...names.map((name,i)=>({id:"d"+i,name,status:"active",roles:["driver"],...(i===0?{profilePhotoURL:avatar}:{})}))];
const companies=[{id:"dc",nvuTripGoals:{weekly:15,monthly:60},companyName:"DC Transportes",ownerId:"admin",userId:"admin",simulatorId:"gto",simulator:"GTO",status:"active"}];
const simulators=[{id:"gto",name:"GTO"}];
let vehicles=[["v1","Scania R 500","carreta"],["v2","Volvo FH 540","carreta"],["v3","Mercedes Atego 2430","truck"],["v4","Iveco Tector"],["v5","DAF XF 530"],["v6","Volkswagen Constellation 24.280"]]
 .map(([id,name,vehicleCategory])=>({id,name,companyId:"dc",paintCode:"",status:"available",...(rich&&vehicleCategory?{vehicleCategory}:{})}));if(q.get("scene")==="empty")vehicles=[];
window.__fleet=()=>vehicles;window.__saved=[];
const updateVehicle=async(id,patch)=>{window.__saved.push({id,...patch});vehicles=vehicles.map(v=>v.id===id?{...v,...patch}:v);publish();};
const addVehicle=async data=>{window.__saved.push({added:true,...data});vehicles=[...vehicles,{id:"n"+vehicles.length,companyId:"dc",status:"available",...data}];publish();};
const work_=(i,contract,done,total,due,moved,extra={})=>({id:"t"+i,operationId:"t"+i,companyId:"dc",driverId:driver?"admin":"d"+i,contractId:contract,...(/^c[0-5]$/.test(contract)?{queueId:"f1",missionName:"Missão 01",intelligenceKind:contract==="c1"||contract==="c3"||contract==="c4"?"carreta":"truck"}:/^c\d$/.test(contract)?{queueId:"f3"}:{}),contractName:["Truck · Baú","Carreta · Sider","Truck · Carga aberta","Carreta · Rodotrem","","","","Coleta Norte"][Number(contract.slice(1))],vehicleId:"v1",simulatorId:"gto",status:"active",progress:done,totalDeliveries:total,startedAt:NOW-60*H,assignedAt:NOW-60*H,dueAt:NOW+due*H,progressUpdatedAt:NOW-moved*H,...extra});
const past=(i,contract,ago)=>work_(i,contract,6,6,48-ago,ago,{id:"p"+i+contract,operationId:"p"+i+contract,status:"completed",operationStatusUpdatedByCanonicalGateway:true,completionSource:"driver-explicit-confirmation",manualCompletionConfirmedAt:NOW-ago*H,completedAt:NOW-ago*H,startedAt:NOW-(ago+30)*H,assignedAt:NOW-(ago+30)*H});
const mine={ok:[2,4,12,46,3],soon:[2,4,12,9,3],late:[2,4,12,-20,3],idle:[2,4,12,60,30]}[q.get("me")||"ok"];
const jobs=driver?[work_(0,"c1",mine[1],mine[2],mine[3],mine[4]),past(0,"c0",70),past(0,"c0x",130)]:direct?[/* só d0 está na missão; d1 e d2 recebem as operações dela direto da empresa */...["c0","c1","c2","c3"].map((c,i)=>past(0,c,120-i*9)),work_(0,"c4",4,12,-72,80),past(1,"c0",90),{...past(1,"c1",60),operationStatusUpdatedByCanonicalGateway:undefined},work_(1,"c2",0,6,40,32),past(2,"c0",50),work_(2,"c1",3,12,19,2)]:team?[work_(0,"c1",7,12,46,2),work_(1,"c1",9,12,-20,3),work_(2,"c2",4,6,60,27),work_(3,"c3",11,12,9,2),work_(4,"c2",2,6,70,4),work_(5,"c1",3,12,-31,6),work_(6,"c0",5,6,30,1),work_(7,"c3",12,12,30,1,{status:"awaiting_completion"}),work_(8,"c1",6,12,55,5),work_(9,"c1",1,12,66,8),work_(14,"c7",3,10,40,7,{vehicleId:"v3"}),...(edit?[/* avulsa: enviada direto, sem missão nem fila */work_(12,"c9x",2,8,48,3,{contractName:"Carreta · Frigorífico"})]:[]),...Array.from({length:6},(_,c)=>past(11,"c"+c,20+c*9)),past(0,"c0",70),past(1,"c0",71)]:[{id:"j1",operationId:"j1",companyId:"dc",driverId:"d0",vehicleId:"v1",simulatorId:"gto",status:"active",progress:4,totalDeliveries:12}];
export function useSessionStore(){useFixture();return {currentUser:users[0],activeRole:driver?"driver":"admin",activeCompanyId:"dc",switchRole:load,logOutApp:load,setSeniorMode:noop,updateUserProfile:load};}
export function useCompanyStore(){useFixture();const m=users.map(u=>({id:"m"+u.id,userId:u.id,companyId:"dc",roles:u.roles,status:"active"}));return {activeCompanyId:"dc",setActiveCompanyId:noop,companies,allCompanies:companies,memberships:m,allCompanyMembers:m,allCompanyMembersReady:true,recruitmentApplications:empty,driverRequests:empty};}
export function useOperationalStore(){useFixture();return {sequences:folders,addVehicle,updateVehicle,deleteVehicle:load,createSequence:load,updateSequence:async(id,patch)=>{(window.__renames||=[]).push({id,...patch});folders=folders.map(f=>f.id===id?{...f,...patch}:f);},deleteSequence:async(id,o)=>log("deleteSequence",[id,o]),createContract,updateContract,deleteContract,users,contracts,jobs,vehicles,trailers,simulators,cancelJob:load,rejectJobDemand:load,operationalDataReady:true,operationalDataRefreshing:false};}
export function useActivityStore(){return {jobDemands:empty};}
export function useNotificationStore(){return {notifications:empty,markNotificationAsRead:load};}
// Viagens confirmadas de cada trabalho (6 h entre uma e outra), com o frete em reais; o recorte por trabalho ou período é o mesmo do app.
const trip=(job,n)=>{const at=(job.completedAt||NOW-H)-n*6*H;return {id:job.id+"-v"+n,tripId:job.id+"-v"+n,jobId:job.id,operationId:job.id,contractId:job.contractId,companyId:"dc",driverId:job.driverId,motoristaId:job.driverId,simulatorId:"gto",status:"completed",syncStatus:"synced",serverValidatedAt:at,completedAt:at,createdAt:at,metricAt:at,value:14841,valor:14841,currency:"BRL"};};
const allTrips=jobs.flatMap(job=>Array.from({length:job.progress},(_,n)=>trip(job,n)));
// O histórico do app traz a empresa inteira: as viagens dos colegas nunca entram nos números do motorista.
if(driver){const from=new Date(NOW).setHours(0,0,0,0)-6*24*H;window.__ownWeek=allTrips.filter(t=>t.completedAt>=from).length;allTrips.push(...["d1","d2"].flatMap(id=>Array.from({length:9},(_,n)=>trip({id:"col-"+id,contractId:"c2",driverId:id},n))));}
window.__companyWeek=allTrips.filter(t=>t.completedAt>=new Date(NOW).setHours(0,0,0,0)-6*24*H).length;
export function useTripHistory(company,{jobIds,metricWindow:w,enabled=true,userId,companyView}={}){enabled=enabled&&company==="dc"&&userId==="admin"&&(!w||driver||companyView);const key=[enabled,jobIds,w&&w.startMs].join();return React.useMemo(()=>({historicoTrips:!enabled?empty:jobIds?allTrips.filter(t=>jobIds.includes(t.jobId)):w?allTrips.filter(t=>t.completedAt>=w.startMs&&t.completedAt<=w.endMs):allTrips,loading:false}),[key]);}
export function useVehiclePhoto(photo,company){return {src:photo&&photo.vehicleId==="v3"&&photo.userId&&photo.simulatorId==="gto"&&company==="dc"?avatar:""};}
export function useProfileCover(){return {src:"",pending:false,failed:false,retry:noop};}
export function usePersistentRankingImage(src){return {src,onLoad:noop,onError:noop};}
export const authPersistenceReady=Promise.resolve();
export const auth={currentUser:{uid:"admin",getIdToken:async()=>"t"}},db={},storage={},functions={};
export function onIdTokenChanged(a,fn){queueMicrotask(()=>fn(a.currentUser));return noop;}
export const preloadRoute=load,preloadFleetPanel=load,preloadWorkspacePage=load,warmRegisteredRankingPhotos=load,waitForRankingWarmup=load,beginRankingWarmupSession=noop;
export function CompactProfileEditorModal(){return null;}export function GlobalMenu(){return null;}export function AvailableVehiclesButton(){return <button>Veículos disponíveis</button>;}
export function OperationalQueuesManager({onClose}){return <div role="dialog" aria-label="Filas"><button onClick={onClose}>Fechar filas</button></div>;}
const trailers=[{id:"s",name:"Sider",companyId:"dc"},{id:"r",name:"Rodotrem",companyId:"dc"}];
const work=[["truck","Baú",6,2],["carreta","s",12,4],["truck","Carga aberta",6,2],["carreta","r",12,7],["carreta","s",12,4],["truck","Baú",6,2]];const MAIN=work.length;
const label={truck:"Truck",carreta:"Carreta",onibus:"Ônibus"};let contracts=[...work.map(([intelligenceKind,item,totalDeliveries,deadlineDays],i)=>({id:"c"+i,companyId:"dc",intelligenceKind,name:label[intelligenceKind]+" · "+(trailers.find(t=>t.id===item)?.name||item),totalDeliveries,deadlineDays,sequenceId:"f1",sequenceOrder:i+1})),{id:"c6",companyId:"dc",intelligenceKind:"truck",name:"Truck · Baú",totalDeliveries:6,deadlineDays:2,sequenceId:"f2",sequenceOrder:1},{id:"c7",companyId:"dc",name:"Coleta Norte",totalDeliveries:10,deadlineDays:5,sequenceId:"f3",sequenceOrder:1},{id:"c8",companyId:"dc",name:"Entrega Norte",totalDeliveries:4,deadlineDays:3,sequenceId:"f3",sequenceOrder:2}];
if(!rich)contracts=[];let made=0;const log=(n,v)=>(window.__contracts||=[]).push([n,v]);
const createContract=async d=>{log("create",d);contracts=[...contracts,{id:"n"+(++made),...d}];},deleteContract=async id=>{log("delete",id);contracts=contracts.filter(c=>c.id!==id);},updateContract=async(id,p)=>{log("update",{id,...p});contracts=contracts.map(c=>c.id===id?{...c,...p}:c);};
let folders=rich?[{id:"f1",name:"Missão 01",token:"t"},{id:"f2",name:"Missão 02",token:"t2"},{id:"f3",name:"Rota Norte",token:"t3"}]:[];
let settings={companyId:"dc",schemaVersion:1,revision:3,vehicleIds:null,driverVehicles:[],plan:{repeat:!team},queues:rich?[{id:"f1",folderId:"f1",state:"active",audience:team?"selected":"all",driverIds:direct?["d0"]:team?["d0","d1","d2","d3","d4","d5","d6","d7","d8","d9","d10","d11"]:[],orderIds:contracts.slice(0,MAIN).map(c=>c.id),mission:{fleet:{truck:{vehicles:["v3"],minimum:0},carreta:{vehicles:["v1","v2","v5"],minimum:3}},newcomers:!team,excluded:[]}},{id:"f2",folderId:"f2",state:"paused",audience:"all",driverIds:[],orderIds:["c6"],mission:{fleet:{truck:{vehicles:["v3"],minimum:0}},newcomers:!team,excluded:[]}},/* fila montada só na Central, sem dados do Intelligence */{id:"f3",folderId:"f3",state:"active",audience:"selected",driverIds:team?["d14"]:["d3"],orderIds:["c7","c8"]}]:[]};
settings.revision+=window.__newRevision||0;let assets=0;
const items=contracts.slice(0,MAIN).map((c,i)=>({...c,queueId:"f1",position:i,state:i===0?"done":i===1?"current":"pending"}));
const api={scopeKey:JSON.stringify(["admin","dc",driver?"driver":"admin"]),...(driver?{view:{companyId:"dc",driverId:"admin",queues:[{id:"f1",name:"Missão 01",state:"active",count:6,done:1},{id:"f3",name:"Operação padrão",state:"active",count:2,done:1}],items:[...items,...contracts.filter(c=>c.sequenceId==="f3").map((c,i)=>({...c,queueId:"f3",position:i,state:i?"pending":"done"}))],vehicles:[],next:null,currentJob:{id:"t0",contractId:"c1",status:"active"},reason:"running"},fresh:true,loading:false}:{}),loadPreparation:async()=>({ready:true,enabled:true}),
 loadCatalog:async()=>(await new Promise(r=>setTimeout(r,window.__catalogDelay||0)),{...(edit?{missionEditVersion:1,tripRewardsVersion:1,driverOrderVersion:1}:{}),settings,configRevision:settings.revision,companyId:"dc",folders,drivers:users.slice(1).map(u=>({id:u.id,name:u.name})),vehicles:vehicles.map(({id,name})=>({id,name})),trailers,contracts}),
 loadProgress:async id=>{if(direct&&id!=="d0")return {driverId:id,viewToken:"v",currentJob:null,reason:"ok",queues:[],intelligence:{cycle:1,closed:false},items:[]};const done=[2,4,0,6][Number(id.slice(1))];return {driverId:id,viewToken:"v",currentJob:done<6?{id:"j1"}:null,reason:id==="d2"?"review":"ok",queues:[{id:"f1",name:"Missão 01",state:"active",count:6,done},{id:"q0",name:"Extras",state:"active",count:3,done:1}],
  intelligence:{cycle:1,kind:"carreta",missionName:"Missão 01",closed:false,choice:{ids:["v1","v2"],current:"v1",count:1,minimum:3,locked:done<4,lastJob:null}},items:contracts.slice(0,MAIN).map((c,i)=>({...c,queueId:"f1",folderName:"Missão 01",position:i,state:i<done?"done":i===done?"current":"pending"}))};},
 save:async input=>{(window.__actions||=[]).push(input);if(input.action==="newModel"){const id="x"+(++assets);if(input.asset==="trailer")trailers.push({id,name:input.name,companyId:"dc"});else vehicles=[...vehicles,{id,name:input.name,companyId:"dc",status:"available"}];publish();}if(window.__refuse){window.__refuse=false;throw new Error("A configuração mudou.");}
 if(input.expectedRevision!==settings.revision)throw new Error("revisão antiga "+input.expectedRevision+" x "+settings.revision);
 let queues=settings.queues;if(input.action==="saveQueue"){const own=contracts.filter(c=>c.sequenceId===input.queue.folderId).map(c=>c.id);if([...own].sort().join()!==[...input.queue.orderIds].sort().join())throw new Error("As operações da pasta mudaram: "+own+" x "+input.queue.orderIds);}
 if(input.action==="missionEdit"){queues=queues.map(q=>q.id!==input.queueId?q:{...q,...(input.audience?{audience:input.audience,driverIds:input.driverIds}:{}),mission:{...q.mission,...(input.newcomers!==undefined?{newcomers:input.newcomers}:{}),fleet:{...q.mission.fleet,...input.fleet}}});if(input.repeat!==undefined)settings={...settings,plan:{...settings.plan,repeat:input.repeat}};}
 if(input.action==="driverOrder"){const rest=(settings.driverOrders||[]).filter(x=>x.driverId!==input.driverId),all=contracts.filter(c=>["f1","f2","f3"].includes(c.sequenceId)).map(c=>c.id);if(!input.useDefault&&input.orderIds.some(id=>!all.includes(id)))throw new Error("As operações mudaram.");settings={...settings,driverOrders:input.useDefault?rest:[...rest,{driverId:input.driverId,queueIds:input.queueIds,orderIds:input.orderIds}]};}
 if(input.action==="setState")queues=queues.map(q=>q.id===input.queueId?{...q,state:input.state}:q);if(input.action==="saveQueue")queues=queues.map(q=>q.id===input.queue.folderId?{...q,...input.queue}:q);if(input.action==="reorderQueues")queues=input.queueIds.map(id=>queues.find(q=>q.id===id));if(input.action==="missionFleet")queues=queues.map(q=>q.id===input.queueId?{...q,mission:{...q.mission,fleet:input.fleet}}:q);
 if(input.action==="missionReward")queues=queues.map(q=>q.id!==input.queueId?q:q.mission?{...q,mission:{...q.mission,rewards:{...q.mission.rewards,[input.contractId]:input.pay}}}:{...q,rewards:{...q.rewards,[input.contractId]:input.pay}});if(input.action==="jobReward"){Object.assign(jobs.find(j=>j.id===input.jobId),{tripReward:input.pay});publish();}
 settings={...settings,queues,revision:settings.revision+1};return {settings};}};
export const AutomaticOperationsContext=createContext(api);export const useAutomaticOperations=()=>useContext(AutomaticOperationsContext),useOptionalAutomaticOperations=useAutomaticOperations;
export default function Secondary(){return <div data-testid="secondary-page">Ferramenta da empresa</div>;}
`;
const adapters = new Set(["AppContext.tsx", "CompanyContext.tsx", "NotificationsContext.tsx", "AutomaticOperationsProvider.tsx", "useTripHistory.ts", "useVehiclePhoto.ts", "usePersistentRankingImage.ts", "useProfileCover.ts", "firebase.ts", "routePreload.ts", "rankingPhotoWarmup.ts", "CompactProfileEditorModal.tsx", "GlobalMenu.tsx", "OperationalQueuesManager.tsx",
  "CompanyTab.tsx", "TrailersTab.tsx", "DriversTab.tsx", "ContractsTab.tsx", "RecruitmentTab.tsx", "TripHistory.tsx", "Reports.tsx", "OperationsTab.tsx"]);
const FIRESTORE = "const e={docs:[],empty:true,size:0,forEach(){},docChanges:()=>[],metadata:{}};const f=()=>({});export const doc=f,collection=f,query=f,where=f,orderBy=f,limit=f,serverTimestamp=f,startAfter=f,documentId=f,increment=f,arrayUnion=f,arrayRemove=f,deleteField=f,writeBatch=f,getFirestore=f,limitToLast=f,startAt=f,endAt=f,endBefore=f,or=f,and=f,getCountFromServer=()=>Promise.resolve({data:()=>({count:0})}),getAggregateFromServer=()=>Promise.resolve({data:()=>({})}),sum=f,count=f,average=f,initializeFirestore=f,persistentLocalCache=f,persistentMultipleTabManager=f;export const onSnapshot=()=>()=>{};const m=async()=>({exists:()=>false,data:()=>undefined});export const getDoc=m,getDocFromServer=m,getDocFromCache=m,setDoc=m,updateDoc=m,addDoc=m,deleteDoc=m,runTransaction=m;const l=async()=>e;export const getDocs=l,getDocsFromServer=l,getDocsFromCache=l;export class Timestamp{static now(){return new Timestamp()}toMillis(){return Date.now()}toDate(){return new Date()}}export class FieldPath{}export class Bytes{}export class GeoPoint{}";
const NOW = Date.now(), H = 36e5;
const bundle = await build({
  stdin: { resolveDir: root, sourcefile: "intelligence-page-qa.tsx", loader: "tsx", contents: `
import React from "react";import {createRoot} from "react-dom/client";import {MemoryRouter,Routes,Route,useNavigate} from "react-router-dom";import {Toaster} from "sonner";
import AdminLayout from "./src/layouts/AdminLayout";import DriverLayout from "./src/layouts/DriverLayout";import {DesktopFrame} from "./src/components/desktop/DesktopFrame";import Fleet from "./src/pages/admin/Fleet";import AssistantPage from "./src/pages/AssistantPage";
import {voiceAssistant} from "./src/lib/voiceAssistant";import {assistantRuntime} from "./src/lib/assistant/runtime";
window.Audio=class{volume=1;onended=null;constructor(s){this.src=s}play(){return Promise.resolve()}pause(){}removeAttribute(){}load(){}};
const q=new URLSearchParams(location.search);document.documentElement.classList.toggle("dark",q.get("theme")!=="light");try{localStorage.setItem("theme",q.get("theme")==="light"?"light":"dark");}catch{}
voiceAssistant.setContext({userId:"admin",role:"admin",companyId:"dc",simulatorId:"gto",route:"/admin"});voiceAssistant.updateSettings({enabled:true,voice:"male",volume:.65});
assistantRuntime.configure({accountId:"admin",role:"admin",companyId:"dc",simulatorKey:"gto"},{online:()=>true,pendingSync:()=>0});assistantRuntime.setDirectory([["d0","Lucas Almeida"],["d1","Mariana Souza"]]);
const job=o=>({companyId:"dc",simulatorId:"gto",status:"active",totalDeliveries:12,progress:7,startedAt:${NOW - 80 * H},...o});
assistantRuntime.ingest("jobs",{loaded:true,synchronized:true,rows:[job({id:"a",driverId:"d0",contractName:"Sider · Carreta",dueAt:${NOW - 27 * H}}),job({id:"b",driverId:"d1",contractName:"Baú · Truck",progress:12,status:"awaiting_completion",dueAt:${NOW + 40 * H}})]});
assistantRuntime.ingest("members",{loaded:true,rows:[]});assistantRuntime.ingest("candidates",{loaded:true,rows:[{id:"k",companyId:"dc",status:"pending",fullName:"Fulano",createdAt:${NOW - 30 * H}}]});assistantRuntime.ingest("partnerships",{loaded:true,rows:[]});assistantRuntime.ingest("payments",{loaded:true,rows:[]});
const Go=()=>{window.__go=useNavigate();return null;};
createRoot(document.getElementById("root")).render(<MemoryRouter initialEntries={[q.get("at")==="fleet"?{pathname:"/admin/fleet",state:{activeTab:"fleet",activeFleetTab:"vehicles"}}:q.get("role")==="driver"?"/driver/assistente":"/admin/assistente"]}><DesktopFrame pathname="/admin"/><Toaster position="top-right" richColors/><Go/><Routes><Route path="/driver" element={<DriverLayout/>}><Route path="assistente" element={<AssistantPage/>}/></Route><Route path="/admin" element={<AdminLayout/>}><Route path="fleet" element={<Fleet/>}/><Route path="assistente" element={<AssistantPage/>}/><Route path="*" element={<div>Destino</div>}/></Route></Routes></MemoryRouter>);` },
  bundle: true, write: false, outfile: "x.js", format: "iife", platform: "browser", jsx: "automatic", loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"test"', "import.meta.env.BASE_URL": '"/"', "import.meta.env.PROD": "false", "import.meta.env.DEV": "false", "import.meta.env": "{}" },
  plugins: [viteWorker, { name: "adapters", setup(b) {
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

const pages = new Map();
async function open({ width, height, theme = "dark", scene = "rich", at = "", role = "", me = "", touch = true }) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: shots ? 2 : 1, isMobile: touch, hasTouch: touch });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(6000); pages.set(`${width}`, page);
  page.on("pageerror", (e) => { errors.push(e.message); page.lastError = e.message; });
  page.on("dialog", (d) => d.accept());
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") return route.abort();
    if (/\.woff2$/.test(url.pathname)) for (const base of ["dist", "public"]) try { return await route.fulfill({ contentType: "font/woff2", body: await fs.readFile(path.join(base, url.pathname)) }); } catch { /* tenta a próxima pasta */ }
    if (/^\/assets\/(intelligence|entry\/mar|traffic)\/[\w-]+\.(webp|bin)$/.test(url.pathname)) return route.fulfill({ contentType: url.pathname.endsWith("bin") ? "application/octet-stream" : "image/webp", body: await fs.readFile(path.join("public", url.pathname)) });
    return route.request().resourceType() === "document" ? route.fulfill({ contentType: "text/html", body: html }) : route.fulfill({ status: 404, body: "" });
  });
  await page.goto(`http://127.0.0.1:43829/?theme=${theme}&scene=${scene}&at=${at}&role=${role}&me=${me}`);
  const tag = `${width}x${height}-${theme}`;
  const click = (name, i = 0) => page.getByRole("button", { name }).nth(i).click();
  /** Um fundo só (nenhum contêiner da página pinta por cima do piso) e nada passando da largura. */
  const look = async (name) => {
    await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(260);
    const r = await page.evaluate(() => {
      const el = document.querySelector(".nvu-central-page"), clear = (n) => { const s = getComputedStyle(n); return s.backgroundColor === "rgba(0, 0, 0, 0)" && s.backgroundImage === "none"; };
      const over = [...document.querySelectorAll(".nvu-central-page *, [role=dialog] *")].filter((x) => !x.closest(".nvu-star") /* faixa de quadros, recortada pela própria estrela */).filter((n) => { const b = n.getBoundingClientRect(); return b.width > 1 && (b.right > innerWidth + 1 || b.left < -1) && !n.closest(".ni-drivers, .ni-busy, .sr-only, .iw-scene, .iw-star, .iw-pin, .iw-deck") && getComputedStyle(n).position !== "absolute"; });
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
  await page.getByRole("heading", { name: "NVU Intelligence" }).waitFor(); await page.getByTestId("hub-team").waitFor(); assert.deepEqual(await page.getByRole("navigation", { name: "Áreas do NVU Intelligence" }).getByRole("button").allInnerTexts(), ["Intelligence", "Missões", "Atividade"]); assert.equal(await page.locator(".iw-event").count(), 0, "atividade só na área dela"); await look("00-intelligence"); await page.getByRole("navigation", { name: "Áreas do NVU Intelligence" }).getByRole("button", { name: "Missões" }).click();
  // Missões: todas as da empresa com o mesmo peso; tocar abre a missão, e Voltar devolve a lista.
  const open_ = async (name) => { await click(`Abrir ${name}`); await page.locator(".iw-head").getByRole("heading", { name, exact: true }).waitFor(); }, cards = () => page.locator(".iw-mcard .nk-h").allInnerTexts(), route = async () => { const tab = page.getByRole("group", { name: "Andamento da missão" }).getByRole("button", { name: "Operações" }); if (await tab.count()) await tab.click(); };
  await page.locator(".iw-mcard").first().waitFor(); assert.deepEqual((await cards()).map((t) => t.toLowerCase()), ["missão 01", "rota norte", "missão 02"]); await look("01-missoes"); if (options.height > options.width) await full("01-missoes");
  const count0 = await page.evaluate(() => (window.__actions || []).length); await click("Mudar ordem"); await dragRow(page, "Ordem das missões", 0, 1, { touch: options.touch !== false }); await page.getByText("Ordem salva").waitFor();
  assert.deepEqual(await page.evaluate(() => window.__actions.at(-1).queueIds), ["f2", "f1", "f3"], "a nova ordem das missões é gravada"); await look("01-missoes-ordem");
  await dragRow(page, "Ordem das missões", 1, 0, { touch: options.touch !== false }); await page.waitForFunction((n) => window.__actions.length === n + 2, count0); await click("Concluir"); await page.evaluate(() => { window.__actions = []; });
  await open_("Missão 01"); assert(await page.locator(".iw-list-tools").evaluate((n) => [...n.children].every((b) => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().right <= n.getBoundingClientRect().right + 1)), "botões dentro da margem"); assert(await page.locator(".iw-members .iw-person").count() >= 4, "quem faz a missão"); await look("01-inicio"); if (options.height > options.width) await full("01-inicio");
  const names = () => page.evaluate(() => (window.__actions || []).map((a) => a.action)), touch = options.touch !== false;
  assert.deepEqual(await page.locator(".iw-head .iw-nums dd").allInnerTexts(), ["6", "54", "4"]);
  // Mudar ordem: só muda ao salvar; cancelar não grava nada.
  const first3 = () => page.getByRole("list", { name: "Ordem das operações" }).locator(":scope > li .nk-grow > b").allTextContents();
  await click("Mudar a ordem das operações"); await page.getByRole("heading", { name: /^Nova ordem/ }).waitFor(); assert(await page.getByRole("button", { name: "Salvar ordem" }).isDisabled()); const before = await first3();
  await dragRow(page, "Ordem das operações", 0, 1, { touch }); assert.deepEqual(await first3(), [before[1], before[0], ...before.slice(2)], "a tela muda na hora"); await look("01-ajustar"); await click("Cancelar"); assert.deepEqual(await names(), [], "cancelar não grava");
  await click("Mudar a ordem das operações"); await dragRow(page, "Ordem das operações", 0, 1, { touch }); await click("Salvar ordem"); await page.getByText("Ordem salva").waitFor();
  assert.deepEqual(await page.evaluate(() => window.__actions.at(-1).queue.orderIds), ["c1", "c0", "c2", "c3", "c4", "c5"]);
  await click("Mudar a ordem das operações"); await dragRow(page, "Ordem das operações", 0, 1, { touch }); await click("Salvar ordem"); await page.waitForFunction(() => window.__actions.length === 2);
  // Empresa: a página da missão mostra o que a equipe faz e o que já fez; a próxima de cada um não é assunto daqui.
  await route(); await page.getByText("Nenhuma operação iniciada ainda.").waitFor(); assert.equal(await page.getByRole("heading", { name: /Próxima operação|Programadas/ }).count(), 0); await look("01-operacoes");
  // Outra missão: tocar mostra a rota dela.
  await click("Voltar"); await open_("Missão 02"); await look("01-outra-missao"); await click("Editar Missão 02"); await page.getByRole("heading", { name: /^Operações/ }).waitFor(); await click("Planejamento"); await page.getByRole("heading", { name: "Veículos" }).waitFor();
  // Nome: edita no cartão da missão.
  await click("Editar nome de Missão 02"); await page.getByLabel("Nome da missão").fill("Rota do Sul"); await look("01-renomear"); await click("Salvar nome");
  await page.getByRole("heading", { name: "Rota do Sul", exact: true }).waitFor(); assert.deepEqual(await page.evaluate(() => window.__renames), [{ id: "f2", name: "Rota do Sul" }]);
  await page.getByText("Nome atualizado.").waitFor({ state: "detached", timeout: 9000 }).catch(() => {});
  await click("Voltar"); await page.getByRole("button", { name: "Editar Rota do Sul" }).waitFor(); await click("Voltar"); await page.getByRole("button", { name: "Abrir Rota do Sul" }).waitFor(); await open_("Missão 01"); await click("Editar Missão 01"); await page.getByRole("heading", { name: /^Operações/ }).waitFor(); await look("02-operacoes"); await full("02-operacoes"); await click("Planejamento"); await page.getByRole("heading", { name: "Veículos" }).waitFor(); await look("02-missao"); await full("02-missao");
  // Um cartão por tipo; tocar mostra só os veículos dele.
  const garage = page.locator(".ni-garage-card"); assert.equal(await garage.count(), 2); assert.equal(await page.locator(".ni-garage-list").count(), 0, "as listas começam fechadas");
  await garage.nth(1).getByRole("button").first().click(); await page.getByRole("group", { name: "Veículos: Carreta" }).waitFor(); await look("02-missao-veiculos"); await full("02-missao-veiculos");
  // Operações: dois arrastes seguidos viram a ordem final; recusa do servidor devolve a ordem confirmada.
  const ops = page.getByRole("group", { name: "Editar" }).getByRole("button", { name: "Operações" }); if (await ops.count()) await ops.click();
  const first = () => page.getByRole("list", { name: "Operações da missão" }).locator(":scope > li").first().locator(".nk-grow b").textContent();
  await dragRow(page, "Operações da missão", 0, 1, { touch }); assert.equal(await first(), "Sider", "a tela muda na hora");
  await dragRow(page, "Operações da missão", 1, 3, { touch }); await page.getByText("Ordem salva").waitFor();
  assert.deepEqual(await page.evaluate(() => window.__actions.at(-1).queue.orderIds), ["c1", "c2", "c3", "c0", "c4", "c5"]);
  assert.equal((await names()).filter((a) => a === "saveQueue").length <= 4, true); await look("02-missao-ordem");
  await page.evaluate(() => { window.__refuse = true; }); await dragRow(page, "Operações da missão", 0, 1, { touch }); assert.equal(await first(), "Aberta", "a carroceria gravada como Carga aberta aparece como Aberta");
  await page.waitForFunction(() => document.querySelector('[aria-label="Operações da missão"] .nk-grow b').textContent === "Sider");
  await click("Planejamento"); await garage.nth(1).getByRole("button").first().click();
  // A DAF está na missão sem tipo: não dá para salvar os veículos enquanto isso não for resolvido.
  assert(await page.getByRole("button", { name: "Salvar veículos" }).isDisabled(), "missão com veículo sem tipo não salva");
  await click("Voltar"); await page.getByRole("button", { name: "Editar Missão 01" }).waitFor(); await click("Voltar"); await click(/veículos sem tipo/); await look("03-tipos");
  assert(await page.getByRole("button", { name: "Escolha os tipos" }).isDisabled());
  await page.getByRole("radiogroup", { name: "Tipo de Iveco Tector" }).getByRole("radio", { name: "Truck" }).click(); await look("03-tipos-1");
  await click("Salvar 1 veículo"); await page.getByText("2 veículos sem tipo").waitFor();
  assert.deepEqual(await page.evaluate(() => window.__saved), [{ id: "v4", vehicleCategory: "truck" }], "o tipo fica salvo na frota");
  await page.getByRole("navigation", { name: "Áreas do NVU Intelligence" }).getByRole("button", { name: "Intelligence" }).click(); await page.locator(".iw-person").filter({ hasText: "Lucas Almeida" }).click();
  await page.getByRole("heading", { name: "Lucas Almeida" }).waitFor(); await page.getByText("Missão 01, ciclo 1, 2 de 6 operações concluídas").waitFor(); await page.getByRole("region", { name: "Histórico de operações" }).waitFor(); await look("04-progresso"); await full("04-progresso");
  await click("Voltar"); await page.getByTestId("hub-team").waitFor(); await page.getByRole("navigation", { name: "Áreas do NVU Intelligence" }).getByRole("button", { name: "Missões" }).click(); await click("Nova missão"); await look("05-etapa1-vazia");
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
  await click("Ajustes do NVU Intelligence"); await page.getByRole("dialog", { name: "Ajustes" }).waitFor(); await page.waitForTimeout(300); await look("11-ajustes"); await click(/Consultas e dicas/); await page.getByRole("switch", { name: "Ativar assistente de voz" }).waitFor(); await look("11-voz"); await full("11-voz");
  assert.equal(await page.locator(".iw-name h1").textContent(), "Assistente de voz");
  await click("Preferências do assistente"); await page.getByRole("dialog", { name: "Preferências de voz" }).waitFor(); await page.waitForTimeout(250); await look("12-preferencias");
  if (shots) { await page.locator(".nvu-voice-sheet-body").evaluate((n) => n.scrollTo(0, 700)); await page.waitForTimeout(100); await page.screenshot({ path: path.join(shots, `12-preferencias-b-${tag}.png`) }); }
  await click("Fechar"); await page.getByRole("tab", { name: "Como está a empresa?" }).click(); await look("11-voz-empresa");
  await click("Situação detalhada e mensagens"); await page.waitForTimeout(250); await look("13-situacao"); await click("Fechar");
  await click("Voltar"); await page.getByRole("navigation", { name: "Áreas do NVU Intelligence" }).waitFor();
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
  await page.getByRole("heading", { name: "Continue sua missão" }).waitFor(); await look("31-rascunho-inicio"); await page.getByRole("navigation", { name: "Áreas do NVU Intelligence" }).getByRole("button", { name: "Missões" }).click(); await page.getByText("Rascunho · Etapa 1 de 5").waitFor(); await look("31-rascunho"); await click("Descartar rascunho");
  // O planejamento é de quem monta a missão: o app não propõe plano nenhum, mesmo com a frota completa.
  await page.getByRole("button", { name: "Criar com o Intelligence" }).waitFor(); assert.equal(await page.getByText(/Aprovar plano|plano está pronto|O que o plano prevê/).count(), 0);
  await close(); console.log(`PASS primeira missão ${tag}`);
}
/** Uma equipe com atrasados, parados, perto do prazo, quem terminou e quem está sem missão. */
async function team(options) {
  const { page, click, look, full, close, tag } = await open({ scene: "team", ...options }), tab = (name) => page.getByRole("navigation", { name: "Áreas do NVU Intelligence" }).getByRole("button", { name }).click();
  const ops = page.getByTestId("hub-team"); await ops.waitFor(); await page.waitForTimeout(900); await look("40-equipe"); if (options.height > options.width) await full("40-equipe");
  { const card = page.getByTestId("hub-team"); await card.getByRole("button", { name: "Toque para ver os detalhes" }).click(); assert.deepEqual(await page.locator(".iw-follow-list > section").evaluateAll((n) => n.map((x) => x.getAttribute("aria-label"))), ["Atrasados"]); await page.waitForTimeout(500); await look("41-toque"); await card.getByRole("button", { name: "Ver toda a equipe" }).click(); await page.waitForTimeout(300); }
  assert.deepEqual((await ops.locator("[aria-pressed]").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()), ["2 Atrasados", "1 Perto do prazo", "1 Parado", "7 Em andamento", "4 Em espera"]);
  assert.deepEqual(await page.locator("[data-decision]").evaluateAll((n) => n.map((x) => x.dataset.decision)), ["late", "finished", "free"], "uma decisão por assunto");
  await page.getByText("1 de 3").waitFor(); await click("Próxima decisão"); await page.getByText("2 de 3").waitFor(); await click("Próxima decisão"); await page.getByText("3 de 3").waitFor(); await page.waitForTimeout(350); await look("41-decisao-3");
  assert(!/cancela|outro motorista|reatribuir/i.test(await page.locator(".nvu-iw").innerText()), "sem prometer cancelamento nem trocar o motorista");
  // Incluir na missão usa a gravação real da fila, sem mexer na ordem das operações.
  await click("Escolher missão"); const which = page.getByRole("dialog", { name: "Incluir em qual missão?" }); await which.waitFor(); assert.equal(await which.locator(".nk-row").count(), 2, "todas as missões ativas com motoristas escolhidos"); await page.waitForTimeout(300); await look("41-escolher-missao"); await which.getByRole("button", { name: /Missão 01/ }).click(); await page.waitForFunction(() => window.__actions?.some((a) => a.action === "saveQueue")); const saved = await page.evaluate(() => window.__actions.find((a) => a.action === "saveQueue"));
  assert.deepEqual(saved.queue.driverIds.slice(-2), ["d12", "d13"]); assert.equal(saved.queue.orderIds.length, 6); assert.equal(saved.folderToken, "t"); await page.locator("[data-decision=free]").waitFor({ state: "detached" });
  // Tocar em um grupo mostra só ele na mesma página; tocar de novo volta para todos.
  assert.equal(await page.locator(".iw-event").count(), 0, "atividade só na área dela");
  await ops.getByRole("button", { name: /Atrasados/ }).click(); await page.waitForTimeout(250); assert.deepEqual(await page.locator(".iw-follow-list > section").evaluateAll((n) => n.map((x) => x.getAttribute("aria-label"))), ["Atrasados"]); await look("42-atrasados"); await page.getByRole("region", { name: "Atrasados" }).getByRole("button", { name: "Cobrar todos" }).click(); await page.getByRole("dialog").getByText(/Mariana/).first().waitFor(); await page.waitForTimeout(250); await look("43-cobrar"); await page.keyboard.press("Escape"); await page.getByRole("dialog").getByRole("button", { name: /Fechar|Cancelar/ }).first().click({ timeout: 800 }).catch(() => {}); await page.getByRole("dialog").waitFor({ state: "detached" });
  await ops.getByRole("button", { name: /Atrasados/ }).click(); await page.getByRole("region", { name: /Parados?/ }).waitFor(); await page.locator(".iw-follow").evaluate((n) => n.scrollIntoView()); await look("44-equipe-lista"); await full("44-equipe-lista");
  await page.getByLabel("Buscar motorista").fill("larissa"); assert.equal(await page.locator(".iw-person").count(), 1); await page.locator(".iw-person").click(); await page.getByRole("heading", { name: /Larissa/ }).waitFor(); await click("Voltar");
  await page.locator(".iw-person").filter({ hasText: "Mariana" }).click(); await page.getByRole("heading", { name: "Mariana Souza" }).waitFor(); await page.getByRole("list", { name: "Prazo da operação" }).waitFor(); await page.getByRole("button", { name: "Cobrar", exact: true }).waitFor(); await page.getByRole("button", { name: "Conversar" }).waitFor(); await page.waitForTimeout(300); await look("45-motorista"); await full("45-motorista");
  // Folha da operação: as duas faces, as quatro opções da gestão e o que cada uma abre.
  await click("Opções"); const sheet = page.getByTestId("operation-info-sheet"); await sheet.waitFor(); await page.waitForTimeout(350); await look("45-opcoes");
  assert.equal(await sheet.locator(".nvu-opx-go, .nvu-opx-hero").count(), 0, "as informações já estão na página: a folha traz só as opções");
  assert.deepEqual(await sheet.locator("[data-action] b").allInnerTexts().then((l) => l.map((t) => t.trim())), ["Visualizar perfil", "Viagens da operação", "Trocar veículo", "Cancelar trabalho"]); for (const part of [/Scania R 500/, /9 de 12 feitas/, /Pix por viagem/, /Editar operação e pagamento/]) assert.match((await sheet.innerText()).replace(/\s+/g, " "), part);
  await sheet.getByRole("button", { name: "Resultados" }).click(); await page.getByTestId("operation-results").waitFor(); assert.match(await sheet.innerText(), /Ganhos no jogo\s+R\$/); assert.match(await page.getByTestId("operation-verdict").innerText(), /Prazo vencido/); await page.waitForTimeout(900); await look("45-resultados"); await sheet.getByRole("button", { name: "Opções" }).click();
  for (const [name, title] of [["Trocar veículo", /veículo/i], ["Cancelar trabalho", "Cancelar trabalho"], ["Viagens da operação", /viagens/i]]) { await sheet.getByRole("button", { name }).click(); const over = page.getByRole("dialog", { name: title }).last(); await over.waitFor(); await page.waitForTimeout(300); assert(await over.evaluate((n) => { const b = n.getBoundingClientRect(); return n.contains(document.elementFromPoint(b.x + b.width / 2, b.y + 30)); }), `${name} abre por cima`); await look(`45-opcao-${name.split(" ")[0]}`); await over.getByRole("button", { name: /^(Fechar|Voltar)/ }).first().click(); await over.waitFor({ state: "detached" }).catch(() => {}); }
  await page.keyboard.press("Escape"); await sheet.waitFor({ state: "detached" });
  // Histórico: missões, filas e avulsas; cada linha abre os resultados daquele trabalho.
  const past = page.getByRole("region", { name: "Histórico de operações" }); await past.scrollIntoViewIfNeeded(); assert.match(await past.locator(".iw-result").first().innerText(), /(No|Fora do) prazo\s+Ver conclusão/); await past.locator(".iw-result").first().click(); const end = page.getByTestId("operation-conclusion"); await end.waitFor(); await page.waitForTimeout(1000); assert.match(await end.innerText(), /Concluída (no|fora do) prazo[\s\S]*Levou[\s\S]*Início[\s\S]*Conclusão/i); await look("45-conclusao"); await sheet.getByRole("button", { name: "Resultados" }).click(); await page.getByTestId("operation-results").waitFor(); assert.match(await page.getByTestId("operation-verdict").innerText(), /Concluída (no|fora do) prazo/); await page.waitForTimeout(900); await look("45-historico"); await page.keyboard.press("Escape"); await sheet.waitFor({ state: "detached" });
  await click("Voltar"); await ops.waitFor();
  // Cada cartão diz missão, operação, quantas faltam, tempos e veículo; a fila criada só na Central conta igual.
  const card = async (name) => { const t = page.locator(".iw-person").filter({ hasText: name }); if (!(await t.count())) await page.getByLabel("Buscar motorista").fill(name); return (await t.innerText()).replace(/\s+/g, " "); };
  const mariana = await card("Mariana"); for (const part of [/Missão 01, operação 2 de 6/, /Sider/, /Scania R 500/, /9 de 12 viagens/, /Faltam 3/, /Última viagem há \d/, /Passou do prazo há 20 h/, /Depois desta 4 operações/]) assert.match(mariana, part);
  const nilton = await card("Nilton"); for (const part of [/Rota Norte, operação 1 de 2/, /Coleta Norte/, /Mercedes Atego 2430/, /Resta de prazo 1 dia|Resta de prazo \d/, /Depois desta 1 operação/]) assert.match(nilton, part); assert.equal(await page.locator(".iw-person .iw-shot.has-photo img[alt='Foto de Mercedes Atego 2430']").count(), 1, "a foto do veículo do motorista aparece"); await look("45-busca"); await page.getByLabel("Buscar motorista").fill("");
  assert.equal(await page.locator(".iw-week, .iw-steps").count(), 0);
  await tab("Atividade");
  const week = page.locator(".iw-page > .iw-company-week:first-child");
  await week.waitFor();
  const count = Number.parseInt(await week.locator("h3 span").innerText());
  assert(count > 0 && count === await page.evaluate(() => window.__companyWeek), "total semanal da empresa com a sessão do gestor");
  await page.getByText("Por quê?").first().click(); { const groups = await page.locator(".iw-activity > section").evaluateAll((l) => l.map((n) => [n.dataset.category, n.querySelectorAll(".iw-event").length])); assert(groups.length > 1 && groups.every(([, n]) => n > 0 && n <= 4), "categorias: " + groups); const order = ["off", "due", "done", "started", "sent"].filter((id) => groups.some(([g]) => g === id)); assert.deepEqual(groups.map(([g]) => g), order); } await look("46-atividade"); await full("46-atividade"); await tab("Missões"); await page.waitForTimeout(500); await look("47-missoes"); await full("47-missoes"); await click("Abrir Missão 01"); await page.locator(".iw-members").waitFor(); await look("47-missao"); await full("47-missao");
  { const row = (await page.locator(".iw-members .iw-person").filter({ hasText: "Mariana" }).innerText()).replace(/\s+/g, " "); for (const part of [/Operação 2: Sider/, /9 de 12 viagens/, /Venceu há 20 h/, /1\/6/]) assert.match(row, part); }
  // O motorista aberto pela missão volta para a missão, na mesma visão.
  await page.locator(".iw-members .iw-person").filter({ hasText: "Mariana" }).click(); await page.getByRole("heading", { name: "Mariana Souza" }).waitFor(); await click("Voltar"); await page.getByRole("button", { name: "Editar Missão 01" }).waitFor();
  { const route = page.getByRole("group", { name: "Andamento da missão" }).getByRole("button", { name: "Operações" }); if (await route.count()) await route.click(); await look("47-missao-operacoes"); await full("47-missao-operacoes"); }
  assert((await page.locator(".iw-who-row").count()) <= 2 * (await page.locator(".iw-op.is-run").count()), "no máximo duas pessoas por operação"); await click("Resultados"); const results = page.getByTestId("operation-info-sheet"); await results.getByText("Por motorista").waitFor(); assert.match(await results.innerText(), /Ganhos no jogo\s+R\$/); await page.waitForTimeout(300); await look("47-resultados");
  await results.getByRole("button", { name: "Informações" }).click(); await results.getByText("Motoristas nesta operação").waitFor(); await look("47-informacoes"); await results.locator(".nvu-opx-people button").first().click(); await page.locator("[data-action=cancel]").waitFor(); await page.keyboard.press("Escape"); await page.getByText("Motoristas nesta operação").waitFor(); await page.keyboard.press("Escape"); await results.waitFor({ state: "detached" });
  // Voz: a do próprio app; a estrela fala enquanto o áudio toca e para no segundo toque.
  await tab("Intelligence"); const stop = page.getByRole("button", { name: "Parar áudio" }); if (await stop.count()) await stop.first().click(); /* o resumo de abertura pode estar tocando */ await click("Ouvir o resumo"); await page.locator(".iw-voice[data-speaking=true]").waitFor(); assert.equal(await page.locator(".iw-name p > span").innerText(), "Falando"); await page.waitForTimeout(500); await look("48-falando"); await click("Parar áudio"); await page.locator(".iw-voice").waitFor({ state: "detached" });
  await close(); console.log(`PASS equipe ${tag}`);
}
/** Missão já criada: incluir e remover operações, marcar e desmarcar motoristas, repetição. */
async function editing(options) {
  const { page, click, look, full, close, tag } = await open({ scene: "edit", ...options }), complete = options.scene !== "team";
  const section = (name) => page.getByRole("group", { name: "Editar" }).getByRole("button", { name }).click(), last = (action) => page.evaluate((a) => window.__actions?.filter((x) => x.action === a).at(-1), action), list = page.getByRole("list", { name: "Operações da missão" }).locator(":scope > li");
  await page.getByRole("navigation", { name: "Áreas do NVU Intelligence" }).getByRole("button", { name: "Missões" }).click(); await click("Abrir Missão 01"); await click("Editar Missão 01"); await list.first().waitFor(); assert.equal(await list.count(), 6); await look("70-editar");
  await click("Adicionar operação"); const add = page.getByRole("dialog", { name: "Adicionar operação" }); await add.waitFor(); await page.waitForTimeout(300); await look("71-adicionar"); assert(await add.getByRole("button", { name: /^Adicionar 1 operação/ }).isDisabled(), "sem carroceria não adiciona");
  await add.getByRole("button", { name: "Carreta" }).click(); await add.getByRole("button", { name: "Rodotrem" }).click(); await add.getByRole("button", { name: "Aumentar quantidade de operações" }).click(); await look("71-adicionar-carreta"); await add.getByRole("button", { name: "Adicionar 2 operações" }).click(); await page.getByText("2 operações adicionadas.").waitFor(); assert.equal(await list.count(), 8);
  const made = await page.evaluate(() => window.__contracts.filter((c) => c[0] === "create").map((c) => c[1])); assert.deepEqual(made.map((c) => [c.name, c.sequenceId, c.sequenceOrder, c.intelligenceKind, c.trailerId, c.totalDeliveries > 0, c.deadlineDays > 0]), [["Carreta · Rodotrem", "f1", 7, "carreta", "r", true, true], ["Carreta · Rodotrem", "f1", 8, "carreta", "r", true, true]]);
  assert.deepEqual((await last("saveQueue")).queue.orderIds, ["c0", "c1", "c2", "c3", "c4", "c5", "n1", "n2"], "as novas entram no fim");
  await click("Remover operação 02, Sider"); await page.getByText("Operação removida.").waitFor(); assert.equal(await list.count(), 7); assert.deepEqual((await last("saveQueue")).queue.orderIds, ["c0", "c2", "c3", "c4", "c5", "n1", "n2"]);
  await section("Motoristas"); const people = page.getByRole("group", { name: "Motoristas da missão" }); await people.waitFor(); await look("72-motoristas"); await full("72-motoristas"); await people.getByRole("button", { name: /Lucas Almeida/ }).click(); await look("72-desmarcado"); await click("Desfazer"); assert.equal(await people.getByRole("button", { name: /Lucas Almeida/ }).getAttribute("aria-pressed"), "true");
  await people.getByRole("button", { name: /Lucas Almeida/ }).click(); await page.getByLabel("Buscar motorista").fill("marcos"); await people.getByRole("button", { name: /Marcos Alves/ }).click(); await click("Salvar motoristas"); await page.getByRole("button", { name: "Salvar motoristas" }).waitFor({ state: "detached" });
  const ids = complete ? (await last("missionEdit")).driverIds : (await last("saveQueue")).queue.driverIds; assert(!ids.includes("d0") && ids.includes("d13") && ids.includes("d1"), "marca e desmarca de verdade");
  // Ninguém na missão: com o servidor novo dá para desativar todos; com o anterior, o aviso continua.
  await click("Desativar todos"); if (complete) { await page.getByText(/^Ninguém recebe esta missão agora/).waitFor(); await look("72-ninguem"); await click("Salvar motoristas"); await page.getByRole("button", { name: "Salvar motoristas" }).waitFor({ state: "detached" }); assert.deepEqual((await last("missionEdit")).driverIds, []); await page.locator(".iw-head .nk-tag", { hasText: "Sem motoristas" }).waitFor(); await click("Ativar todos"); await click("Salvar motoristas"); await page.getByRole("button", { name: "Salvar motoristas" }).waitFor({ state: "detached" }); assert((await last("missionEdit")).driverIds.length > 10); }
  else { await page.getByText("Marque pelo menos um motorista.").waitFor(); await click("Desfazer"); }
  await section("Planejamento"); await page.getByRole("heading", { name: "Veículos" }).waitFor(); await look("73-planejamento"); await full("73-planejamento"); const repeat = page.getByRole("switch", { name: /Repetir ao terminar/ });
  if (complete) { await repeat.click(); await page.waitForFunction(() => window.__actions.some((a) => a.repeat === true)); } else assert.equal(await repeat.count(), 0, "sem o servidor novo, a repetição não aparece");
  // Fila criada só na Central: mesmas edições, sem apagar o que é da empresa.
  await click("Voltar"); await click("Voltar"); await click("Abrir Rota Norte"); await page.getByRole("heading", { name: "Rota Norte", exact: true }).waitFor(); await look("74-fila-central"); await click("Editar Rota Norte"); await list.first().waitFor(); assert.equal(await list.count(), 2); await look("74-fila-central-editar");
  // Pix por viagem também na fila da Central, mesmo com motorista já trabalhando nela.
  if (complete) {
    await page.getByRole("button", { name: /^Pagamento por viagem/ }).click(); const pay = page.getByRole("region", { name: "Pagamentos" }); await pay.waitFor(); await look("75-pagamentos"); if (options.width < 1000) await section("Operações");
    await click("Editar operação 01, Coleta Norte"); const sheet = page.getByRole("dialog", { name: "Editar operação 01" }); await sheet.getByRole("switch", { name: /Pagar por viagem/ }).click(); await sheet.locator(".cashblock input").first().fill("250"); await page.waitForTimeout(250); await look("75-fila-pagamento");
    await sheet.getByRole("button", { name: "Salvar" }).click(); await sheet.waitFor({ state: "detached" }); const sent = await last("missionReward"); assert.deepEqual([sent.queueId, sent.contractId, sent.pay.on, sent.pay.cents], ["f3", "c7", true, 250]);
    await page.getByText("1 de 2 operações com Pix").waitFor(); await look("75-fila-paga");
  } else assert.equal(await page.getByRole("button", { name: /^Pagamento por viagem/ }).count(), 0, "sem o servidor novo, a fila não oferece pagamento");
  await click("Remover operação 02, Entrega Norte"); await page.waitForFunction(() => window.__contracts.at(-1)[0] === "update"); assert.deepEqual(await page.evaluate(() => window.__contracts.at(-1)[1]), { id: "c8", sequenceId: null, sequenceOrder: null }, "a operação da empresa não é excluída"); await page.waitForFunction(() => document.querySelectorAll('[aria-label="Operações da missão"] > li').length === 1); assert.equal(await page.getByRole("button", { name: /^Remover operação/ }).count(), 0, "a última operação não sai");
  await click("Encerrar"); await page.getByText("Missão encerrada.").waitFor(); assert.equal((await last("setState")).state, "archived"); assert(!(await page.evaluate(() => window.__contracts.some((c) => c[0] === "deleteSequence"))));
  // Trabalho avulso em andamento: o valor é definido nas informações dele.
  if (complete) {
    await page.getByRole("navigation", { name: "Áreas do NVU Intelligence" }).getByRole("button", { name: "Intelligence" }).click(); await page.getByTestId("hub-team").waitFor(); const larissa = page.locator(".iw-track, .iw-person").filter({ hasText: "Larissa" }); if (!(await larissa.count())) await page.getByLabel("Buscar motorista").fill("Larissa");
    await larissa.first().getByRole("button", { name: /Ver detalhes/ }).or(larissa.first()).first().click(); await page.getByRole("heading", { name: /^Larissa/ }).waitFor(); await page.locator(".iw-head").getByRole("button", { name: "Opções" }).click(); const info = page.getByTestId("operation-info-sheet"); await info.getByRole("button", { name: "Pagar por viagem" }).waitFor(); await look("76-avulsa");
    await info.getByRole("button", { name: "Pagar por viagem" }).click(); const sheet = page.getByRole("dialog", { name: /^Pagamentos de/ }); await sheet.getByRole("switch", { name: /Pagar por viagem/ }).click(); await sheet.locator(".cashblock input").first().fill("300"); await page.waitForTimeout(250); await look("76-avulsa-valor"); await sheet.getByRole("button", { name: "Salvar" }).click(); await sheet.waitFor({ state: "detached" });
    const sent = await last("jobReward"); assert.deepEqual([sent.jobId, sent.pay.on, sent.pay.cents], ["t12", true, 300]); await info.getByText(/R\$\s3,00/).first().waitFor(); await look("76-avulsa-paga");
  }
  if (complete) await sequence({ page, click, look, last, options });
  await close(); console.log(`PASS edição ${tag}`);
}
/** Sequência de um motorista só: arrastar, salvar, ver a marca de própria e voltar à da missão. */
async function sequence({ page, click, look, last }) {
  const nav = page.getByRole("navigation", { name: "Áreas do NVU Intelligence" }); await page.keyboard.press("Escape"); await page.getByTestId("operation-info-sheet").waitFor({ state: "detached" });
  const open = async (name) => { await nav.getByRole("button", { name: "Intelligence" }).click(); await page.getByTestId("hub-team").waitFor(); const row = page.locator(".iw-track, .iw-person").filter({ hasText: name }); if (!(await row.count())) await page.getByLabel("Buscar motorista").fill(name); await row.first().getByRole("button", { name: /Ver detalhes/ }).or(row.first()).first().click(); await page.getByRole("heading", { name: new RegExp("^" + name) }).waitFor(); };
  await open("Beatriz"); await click(/^Sequência das operações/); await page.getByRole("heading", { name: "Sequência de Beatriz Lima" }).waitFor(); await look("77-sequencia");
  const list = page.getByRole("list", { name: "Sequência em Missão 01" }).locator(":scope > li"), names = () => list.locator(".nk-grow > b").allInnerTexts(), before = await names(); assert(before.length >= 2); assert(await page.getByRole("button", { name: "Salvar sequência" }).isDisabled(), "sem mudança não salva");
  await dragRow(page, "Sequência em Missão 01", 0, before.length - 1); const after = await names(); assert.deepEqual(after, [...before.slice(1), before[0]], "a operação foi para o fim"); await look("77-sequencia-mudada");
  const queues = await page.evaluate(() => window.__actions.length); await click("Salvar sequência"); await page.locator(".iw-page[data-page=progress]").waitFor(); const sent = await last("driverOrder"); assert.equal(sent.driverId, "d3"); assert.equal(new Set(sent.orderIds).size, sent.orderIds.length); assert.equal(await page.evaluate(() => window.__actions.length), queues + 1, "só a sequência deste motorista é gravada");
  await page.getByText("Própria deste motorista").waitFor(); await look("77-motorista"); await click(/^Sequência das operações/); await page.locator(".iw-head .nk-tag", { hasText: "Própria" }).waitFor(); assert.deepEqual(await names(), after, "abre como foi salva");
  await click("Voltar à ordem da missão"); await page.getByText("Segue a ordem da missão").waitFor(); assert.equal((await last("driverOrder")).useDefault, true);
}
/** Nenhum cartão do assistente termina cortado na borda: no fim da rolagem sobra respiro, e na tela larga só entram os que cabem. */
async function activityFit(options) {
  const { page, look, close, tag } = await open({ scene: "team", ...options }); await page.getByTestId("hub-team").waitFor(); if (options.area) await page.getByRole("navigation", { name: "Áreas do NVU Intelligence" }).getByRole("button", { name: options.area }).click(); await page.locator(options.area ? ".iw-event" : ".iw-track").first().waitFor(); await page.waitForTimeout(700);
  const measure = () => page.evaluate(() => { const last = [...document.querySelectorAll(".iw-event,.iw-track")].at(-1), side = document.querySelector(".iw-side,.iw-page:not([data-page=home])"), own = /auto|scroll/.test(getComputedStyle(side).overflowY), box = own ? side : document.scrollingElement; box.scrollTop = 1e6; for (let n = last; (n = n.parentElement);) if (/auto|scroll/.test(getComputedStyle(n).overflowY)) n.scrollTop = 1e6; const r = last.getBoundingClientRect(), edge = own ? side.getBoundingClientRect().bottom : innerHeight; return { gap: Math.round(Math.min(edge, innerHeight) - r.bottom), end: own ? Math.round(innerHeight - side.getBoundingClientRect().bottom) : 0, own }; });
  const m = await measure(); await page.waitForTimeout(150); await look(options.area ? "80-atividade" : "80-equipe"); assert(m.gap >= 24, `${tag}: o último cartão precisa de respiro (${m.gap}px)`); assert(m.end <= 1, `${tag}: a lista termina ${m.end}px antes da borda`);
  await close(); console.log(`PASS cartões ${tag} (respiro ${m.gap}px)`);
}
/** Segunda abertura: mostra na hora o último catálogo confirmado; um toque antes da conferência não grava sobre dados que mudaram. */
async function reopen(options) {
  const { page, click, look, close, tag } = await open({ scene: "team", ...options }), ops = page.getByTestId("hub-team"); await ops.waitFor(); await page.waitForTimeout(500);
  await click("Fechar aviso de prazo");
  assert.equal(await page.locator("[data-decision=late]").count(), 0);
  assert.match(await ops.innerText(), /Atrasados/);
  await page.addInitScript(() => { window.__catalogDelay = 6000; window.__newRevision = 1; }); await page.reload(); await ops.waitFor({ timeout: 2500 }); await look("60-reabertura");
  assert.equal(await page.locator("[data-decision=late]").count(), 0, "ciência preservada na reabertura");
  await page.locator("[data-decision=free]").scrollIntoViewIfNeeded(); await click("Escolher missão"); await page.getByRole("dialog", { name: "Incluir em qual missão?" }).getByRole("button", { name: /Missão 01/ }).click(); await page.getByText("A empresa acabou de ser atualizada. Confira e toque de novo.").waitFor({ timeout: 12000 });
  assert(!(await page.evaluate(() => window.__actions?.some((a) => a.action === "saveQueue"))), "não grava com a revisão antiga"); await page.waitForTimeout(200); await click("Escolher missão"); await page.getByRole("dialog", { name: "Incluir em qual missão?" }).getByRole("button", { name: /Missão 01/ }).click(); await page.waitForFunction(() => window.__actions?.some((a) => a.action === "saveQueue"));
  assert.equal(await page.evaluate(() => window.__actions.find((a) => a.action === "saveQueue").expectedRevision), 4); await close(); console.log(`PASS reabertura ${tag}`);
}
/**
 * O fundo não pode ser repintado enquanto a página está parada, nem cada cartão virar uma camada: no celular a memória de
 * desenho acabava e faixas inteiras de cartões e textos sumiam durante a navegação.
 */
async function layers(options) {
  const { page, close, tag } = await open({ scene: "team", ...options }); await page.getByTestId("hub-team").waitFor(); await page.waitForTimeout(900);
  const cdp = await page.context().newCDPSession(page); let tree = [], painted = 0; cdp.on("LayerTree.layerTreeDidChange", (e) => { if (e.layers) tree = e.layers; });
  await cdp.send("DOM.enable"); await cdp.send("LayerTree.enable"); await page.waitForTimeout(700);
  const big = new Set(tree.filter((l) => l.width * l.height >= options.width * options.height * .9).map((l) => l.layerId)); const counts = () => tree.filter((l) => big.has(l.layerId)).reduce((n, l) => n + l.paintCount, 0), before = counts();
  await page.waitForTimeout(2000); painted = counts() - before; const drawn = tree.filter((l) => l.drawsContent).length;
  assert(drawn > 0 && drawn <= 45, `${tag}: ${drawn} camadas desenhadas`); assert(painted <= 6, `${tag}: fundo repintado ${painted} vezes em 2 s`);
  await close(); console.log(`PASS camadas ${tag} (${drawn} camadas, ${painted} repinturas)`);
}
async function motorista(options) {
  const { page, look, full, close, tag } = await open({ scene: "team", role: "driver", ...options }), tab = (name) => page.getByRole("navigation", { name: "Áreas do NVU Intelligence" }).getByRole("button", { name }).click(), n = options.me || "ok";
  await page.getByRole("heading", { name: { ok: "Faltam 8 viagens", late: "O prazo venceu", idle: "Hora de voltar à estrada", soon: "Seu prazo está acabando" }[n] }).waitFor(); await page.waitForTimeout(900); await look("50-motorista-" + n); if (options.height > options.width) await full("50-motorista-" + n);
  assert.equal(await page.locator(".iw-week span").count(), 7); assert(Number.parseInt(await page.getByRole("heading", { name: /^Sua semana/ }).locator("span").innerText()) > 0, "a semana conta as viagens confirmadas");
  assert.equal(Number.parseInt(await page.getByRole("heading", { name: /^Sua semana/ }).locator("span").innerText()), await page.evaluate(() => window.__ownWeek), "a semana conta só as viagens do próprio motorista");
  const list = page.getByRole("region", { name: "Suas missões e filas" }), lines = async () => (await list.locator(".iw-mission").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
  assert.equal(await list.count(), 0);
  assert.equal(await page.locator(".iw-steps,.iw-after").count(), 0);
  await tab("Minha rota");
  await page.locator(".iw-page[data-page=route]").waitFor();
  assert.deepEqual(await lines(), ["Missão 01 1 de 6", "Operação padrão 1 de 2"]);
  assert.equal(await page.getByRole("heading", { name: /Programadas/ }).count(), 0);
  for (const name of [/^Em execução/, /^Próxima operação/, /^Histórico de operações/]) await page.getByRole("heading", { name }).waitFor();
  await page.waitForTimeout(270);
  const at = async name => page.getByRole("heading", { name }).boundingBox();
  const run = await at(/^Em execução/), next = await at(/^Próxima operação/), past = await at(/^Histórico de operações/);
  assert(next.y > run.y && past.y > next.y && Math.abs(next.x - run.x) < 4, "em execução, próxima e histórico na mesma coluna");
  await tab("Intelligence"); await page.locator(".iw-mine").waitFor();
  assert.equal(await page.locator(".iw-event").count(), 0, "atividade só na área dela"); { const card = page.locator(".iw-mine"); assert.match(await card.innerText(), /Ver detalhes e histórico/); await card.click(); await page.locator(".iw-page[data-page=progress]").waitFor(); assert.equal(await page.getByTestId("secondary-page").count(), 0, "o cartão não sai do Intelligence"); await page.getByRole("region", { name: "Histórico de operações" }).waitFor(); await page.waitForTimeout(500); await look("54-detalhes-" + n); await full("54-detalhes-" + n); await page.locator(".iw-driver").getByRole("button", { name: "Resultados" }).click(); await page.getByTestId("operation-results").waitFor(); assert.equal(await page.locator("[data-action=cancel],[data-action=vehicle]").count(), 0, "sem as opções da empresa"); await page.waitForTimeout(900); await look("54-resultados-" + n); await page.keyboard.press("Escape"); await page.getByTestId("operation-results").waitFor({ state: "detached" }); await page.getByRole("button", { name: "Voltar", exact: true }).first().click(); await card.waitFor(); }
  { const mine = (await page.locator(".iw-mine").innerText()).replace(/\s+/g, " "); for (const part of [/Missão 01, operação 2 de 6/, /4 de 12 viagens/, /Última viagem/, /Depois desta 4 operações/]) assert.match(mine, part); } await tab("Atividade"); await page.locator(".iw-event").first().waitFor(); await look("53-atividade-" + n); await tab("Minha rota"); await page.getByRole("heading", { name: /^Próxima operação/ }).waitFor(); await look("51-rota-" + n); await full("51-rota-" + n); await tab("Resultados"); await page.getByRole("heading", { name: /^Operações concluídas/ }).waitFor(); assert.match(await page.locator(".iw-nums").innerText(), /R\$/); await look("52-resultados-" + n);
  await close(); console.log(`PASS motorista ${n} ${tag}`);
}
/** Missão com um só incluído e duas pessoas fazendo as operações dela por envio direto: o histórico conta para todas. */
async function direct(options) {
  const { page, click, look, full, close, tag } = await open({ ...options, scene: "direct" }), route = async () => { const b = page.getByRole("group", { name: "Andamento da missão" }).getByRole("button", { name: "Operações" }); if (await b.count()) await b.click(); };
  await page.getByRole("heading", { name: "NVU Intelligence" }).waitFor(); await page.getByRole("navigation", { name: "Áreas do NVU Intelligence" }).getByRole("button", { name: "Missões" }).click();
  await click("Abrir Missão 01"); await page.locator(".iw-members").waitFor(); await look("80-missao");
  assert.deepEqual(await page.locator(".iw-head .iw-nums dd").allInnerTexts(), ["6", "54", "3"]);
  const made = Object.fromEntries((await page.locator(".iw-members .iw-person").evaluateAll((l) => l.map((n) => [n.querySelector(".nk-grow > b").textContent.split(" ")[0], n.querySelector(".iw-members-n b").textContent]))));
  assert.deepEqual(made, { Lucas: "4/6", Mariana: "2/6", Rafael: "1/6" }, "concluídas no histórico");
  await route(); assert.equal(await page.getByRole("heading", { name: /Próxima operação|Programadas/ }).count(), 0, "sem próxima nem programadas na empresa");
  assert.deepEqual((await page.locator(".iw-op.is-run").evaluateAll((l) => l.map((n) => n.dataset.operation))), ["2", "3", "5"]); await click(/^2 operações concluídas/); await page.getByText("3 de 3 concluíram").waitFor(); await look("80-operacoes");
  // Informações: o veículo em 3D e os números combinados; o prazo é do cliente, então só se lê.
  await page.locator(".iw-op.is-done").first().getByRole("button", { name: "Informações" }).click(); const info = page.getByTestId("operation-info-sheet"); await info.getByText("Motoristas nesta operação").waitFor(); assert.match(await info.innerText(), /Baú/i); await info.locator('img[src*="v-truck"]').waitFor(); await page.waitForTimeout(300); await look("01-informacoes");
  await info.getByRole("button", { name: /Editar operação 01/ }).click(); await page.getByText("Definido pelo cliente").waitFor(); assert.equal(await page.getByRole("button", { name: /dias da operação/ }).count(), 0, "o prazo não é editável"); await look("01-editar"); await page.keyboard.press("Escape"); await page.getByText("Definido pelo cliente").waitFor({ state: "detached" });
  if (await info.count()) { await click(/^Fechar/); await info.waitFor({ state: "detached" }); }
  await full("80-operacoes"); await route(); { const b = page.getByRole("group", { name: "Andamento da missão" }).getByRole("button", { name: "Motoristas" }); if (await b.count()) await b.click(); }
  await page.locator(".iw-members .iw-person").filter({ hasText: "Mariana" }).click(); await page.getByRole("heading", { name: "Mariana Souza" }).waitFor(); await page.getByText("Missão 01, 2 de 6 operações concluídas", { exact: true }).waitFor(); await look("80-motorista"); await full("80-motorista");
  await close(); console.log(`PASS envio direto ${tag}`);
}
// Celular deitado: index.html dá à página 1024 px de largura e ela usa as telas do computador.
const lying = { width: 1024, height: 473 };
const phone = { width: 390, height: 844 }, small = { width: 360, height: 740 }, light = { width: 412, height: 915, theme: "light" }, side = { width: 844, height: 390 }, desk = { width: 1366, height: 860, touch: false };
const runs = [["layers", phone], ["layers", light], ["direct", phone], ["direct", { width: 320, height: 640 }], ["direct", light], ["direct", lying], ["direct", { width: 1920, height: 1080, touch: false }], ["reopen", phone], ["tour", phone], ["tour", light], ["tour", side], ["tour", desk], ["fleet", phone], ["fleet", { ...light }], ["fleet", side], ["fleet", desk], ["first", { width: 320, height: 640 }], ["first", small], ["first", { width: 393, height: 852, scene: "empty" }], ["first", desk], ["tour", { width: 320, height: 640 }], ["edit", phone], ["edit", { ...light, scene: "team" }], ["edit", { width: 320, height: 640 }], ["edit", lying], ["edit", desk], ["cards", phone], ["cards", small], ["cards", light], ["cards", side], ["cards", lying], ["cards", desk], ["cards", { ...phone, area: "Atividade" }], ["cards", { ...desk, area: "Atividade" }], ["cards", { width: 1920, height: 1080, touch: false }], ["team", phone], ["team", small], ["team", light], ["team", side], ["team", lying], ["team", desk], ["motorista", phone], ["motorista", { ...small, me: "late" }], ["motorista", { ...light, me: "idle" }], ["motorista", { ...side, me: "soon" }], ["motorista", lying], ["motorista", desk], ["team", { width: 320, height: 640 }], ["motorista", light], ["motorista", { width: 320, height: 640 }]];
const failures = [];
try {
  const queue = runs.filter(([kind, o]) => !only || only.split(",").includes(`${kind}:${o.width}`));
  await Promise.all(Array.from({ length: 3 }, async () => { for (let r; (r = queue.shift());) try { await { tour, direct, fleet, team, edit: editing, cards: activityFit, layers, motorista, reopen, first: firstMission }[r[0]](r[1]); } catch (e) { if (shots) await pages.get(`${r[1].width}`)?.screenshot({ path: path.join(shots, `falha-${r[0]}-${r[1].width}.png`) }).catch(() => {}); failures.push(e); console.error(`FAIL ${r[0]} ${r[1].width}: ${String(e.message).slice(0, 700)} ${pages.get(`${r[1].width}`)?.lastError || ""}`); } }));
} finally { await browser.close(); }
if (failures.length) process.exit(1);
console.log("INTELLIGENCE_PAGE_PASS");
