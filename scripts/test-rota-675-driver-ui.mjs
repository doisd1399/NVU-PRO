import { checkHorizontal } from "./check-horizontal-a3.mjs";
import assert from 'node:assert/strict';
// 1.0.675 — tema Rota (claro e escuro) em todo o app, visto pelo motorista: o Painel (menu e telas internas) e as outras
// páginas. Rotas reais (DriverLayout -> Profile -> Dashboard -> DriverIdlePanel) com o CSS de produção; só sessão, Firebase e
// páginas secundárias são substituídos. Veio de test-home-rota-674-driver-ui.mjs (1.0.674, tema só no Painel).
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
const approved499=false;
const approved502=true;
const approved500=true;
const approvedProfile=approved499||approved500;
const root=process.cwd(),output=path.resolve('verification/rota-675/motorista');
await fs.mkdir(output,{recursive:true});
let playwright;try{playwright=await import('playwright');}catch{playwright=await import(pathToFileURL(path.join((process.env.NVU_QA_NODE_MODULES || process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES),'playwright/index.mjs')).href);}
const avatar='data:image/png;base64,'+(await fs.readFile('scripts/fixtures/central-management/avatar.png')).toString('base64');
const vehicle=await fs.readFile('scripts/fixtures/central-management/vehicle.jpg');
const vehicleData='data:image/jpeg;base64,'+vehicle.toString('base64');
const css=(await Promise.all((await fs.readdir('dist/assets')).filter(name=>name.endsWith('.css')).sort((a,b)=>Number(!a.startsWith('index-'))-Number(!b.startsWith('index-'))).map(name=>fs.readFile('dist/assets/'+name,'utf8')))).join('\n');
const fontPath=async url=>{const p=new URL(url,'http://qa').pathname;for(const base of ['dist','public']){const file=path.join(root,base,p);try{await fs.access(file);return file;}catch{}}return path.join(root,'public',p);};
const ROTA674_FIRESTORE="const empty={docs:[],empty:true,size:0,forEach(){},docChanges:()=>[],metadata:{fromCache:false,hasPendingWrites:false}};\nconst noop=()=>{};\nconst missing=ref=>({id:ref?.id,ref,exists:()=>false,data:()=>undefined,get:()=>undefined,metadata:{fromCache:false,hasPendingWrites:false}});\nexport const getFirestore=()=>({}),initializeFirestore=()=>({}),persistentLocalCache=()=>({}),persistentMultipleTabManager=()=>({}),persistentSingleTabManager=()=>({}),memoryLocalCache=()=>({}),connectFirestoreEmulator=noop,enableNetwork=async()=>{},disableNetwork=async()=>{};\nexport function collection(parent,...p){return {type:'collection',path:[parent?.path,...p].filter(Boolean).join('/')};}\nexport function collectionGroup(db,id){return {type:'collection',path:id};}\nexport function doc(parent,...p){const path=[parent?.type==='collection'||parent?.type==='doc'?parent.path:'',...p].filter(Boolean).join('/')||'qa/auto';return {type:'doc',path,id:path.split('/').at(-1)};}\nexport function query(ref){return {...ref,type:ref?.type==='doc'?'doc':'collection'};}\nexport const where=()=>({}),orderBy=()=>({}),limit=()=>({}),limitToLast=()=>({}),startAfter=()=>({}),startAt=()=>({}),endBefore=()=>({}),endAt=()=>({}),documentId=()=>'__name__',and=()=>({}),or=()=>({});\nexport async function getDocs(){return empty;}\nexport const getDocsFromCache=getDocs,getDocsFromServer=getDocs;\nexport async function getDoc(ref){return missing(ref);}\nexport const getDocFromCache=getDoc,getDocFromServer=getDoc;\nexport async function getCountFromServer(){return {data:()=>({count:0})};}\nexport const getAggregateFromServer=async()=>({data:()=>({})}),sum=()=>({}),count=()=>({}),average=()=>({});\nexport function onSnapshot(ref,options,next,error){if(typeof options==='function'){error=next;next=options;}else if(options&&typeof options.next==='function'){next=options.next.bind(options);}else if(next&&typeof next==='object'&&typeof next.next==='function'){next=next.next.bind(next);}queueMicrotask(()=>next?.(ref?.type==='collection'?empty:missing(ref)));return noop;}\nexport async function setDoc(){} export async function updateDoc(){} export async function deleteDoc(){} export async function addDoc(){return {id:'qa'};}\nexport function writeBatch(){return {set:noop,update:noop,delete:noop,commit:async()=>{}};}\nexport async function runTransaction(db,fn){return fn({get:getDoc,set:noop,update:noop,delete:noop});}\nexport const serverTimestamp=()=>'SERVER_TIMESTAMP',increment=n=>n,arrayUnion=(...v)=>v,arrayRemove=()=>[],deleteField=()=>null;\nexport class Timestamp{constructor(s,n){this.seconds=s;this.nanoseconds=n;}toMillis(){return this.seconds*1000;}toDate(){return new Date(this.toMillis());}static now(){return Timestamp.fromMillis(Date.now());}static fromMillis(ms){return new Timestamp(Math.floor(ms/1000),0);}static fromDate(d){return Timestamp.fromMillis(d.getTime());}}\nexport class FieldValue{} export class FirestoreError extends Error{} export class DocumentReference{} export class Query{} export class DocumentSnapshot{} export class QuerySnapshot{} export class CollectionReference{}\nexport const waitForPendingWrites=async()=>{},onSnapshotsInSync=()=>noop,clearIndexedDbPersistence=async()=>{},terminate=async()=>{},loadBundle=async()=>{},namedQuery=async()=>null,setLogLevel=noop,refEqual=(a,b)=>a?.path===b?.path,queryEqual=()=>false,snapshotEqual=()=>false;\n";
const fixtures=`
import React,{useSyncExternalStore} from 'react';import {useLocation} from 'react-router-dom';
const noop=()=>{},load=async()=>{},empty=[];let version=0;const listeners=new Set();
const avatar=${JSON.stringify(avatar)},company={id:'dc',companyName:'DC Transportes',ownerId:'driver',userId:'driver',simulatorId:'gto',simulatorName:'GTO',status:'active',logoUrl:avatar,companyLogoURL:avatar};
const user={id:'driver',name:'David Canto',email:'driver@example.test',profilePhotoURL:localStorage.getItem("qa-driver-photo")||avatar,photoURL:localStorage.getItem("qa-driver-photo")||avatar,isOnline:true,status:'active',role:'driver',roles:['driver','admin']};
const companies=[company,{...company,id:'second',companyName:'Outra Empresa',simulatorName:'WBDS',simulatorId:'wbds'}];
const loadCatalog=async()=>companies,loadById=async id=>companies.find(c=>c.id===id);
const memberships=companies.map(c=>({id:'driver_'+c.id,companyId:c.id,userId:'driver',status:'active',roles:['admin','driver']}));
const state={activeCompanyId:'dc',empty:false,rankingUnavailable:false,manager:true};window.__scenario=next=>{if('noPhoto' in next)state.noPhoto=next.noPhoto;if('manager' in next){state.manager=next.manager;company.ownerId=next.manager?'driver':'owner';company.userId=next.manager?'driver':'owner';memberships.forEach(m=>m.roles=next.manager?['admin','driver']:['driver']);}if(next.name)user.name=next.name;if(next.companyName)company.companyName=next.companyName;if(next.activeCompanyId)state.activeCompanyId=next.activeCompanyId;if('empty' in next)state.empty=next.empty;if('rankingUnavailable' in next)state.rankingUnavailable=next.rankingUnavailable;if('jobState' in next)operational.jobs=next.jobState==='none'?[]:[{...currentJob,vehicleId:next.jobState==='other'?'scania':'iveco',vehicleName:next.jobState==='other'?'Scania G':'Iveco S Way'}];version++;listeners.forEach(fn=>fn());};
function useFixture(){useSyncExternalStore(fn=>{listeners.add(fn);return()=>listeners.delete(fn);},()=>version);}
export function useSessionStore(){useFixture();const location=useLocation();return {currentUser:user,authInitialized:true,sessionUiReady:true,setCurrentUser:noop,activeRole:location.pathname.startsWith('/driver')?'driver':'admin',switchRole:load,logOutApp:load,setSeniorCompanyId:noop};}
export function useCompanyStore(){useFixture();return {companies,allCompanies:companies,activeCompanyId:state.activeCompanyId,setActiveCompanyId:id=>window.__scenario({activeCompanyId:id}),memberships,allCompanyMembers:memberships,driverRequests:empty,requestJoinCompany:load,cancelRequestJoinCompany:load,allCompanyMembersReady:true,companiesLoading:false,companyCatalogLoaded:true,companyCatalogAttempted:true,loadCompanyCatalog:loadCatalog,loadCompanyById:loadById,updateCompany:load,createCompany:load,deleteCompany:load,recruitmentApplications:empty};}
const currentJob={id:'job-current',driverId:'driver',companyId:'dc',contractId:'bls',vehicleId:'iveco',status:'active',requiredTrips:10,totalTrips:10,startedAt:'2026-10-22T10:00:00Z'};
const profileTrips=Array.from({length:31},(_,i)=>({id:'summary-trip-'+i,companyId:'dc',driverId:'driver',jobId:i>=27?'job-current':'past-job',contractId:'bls',simulatorId:'gto',simulator:'GTO',status:'completed',recordStatus:'completed',serverValidatedAt:'2026-10-22T12:00:00Z',completedAt:i<26?'2026-10-10T12:00:00Z':'2026-10-22T12:00:00Z',valorCents:i===30?7302600:2000000,currency:'BRL',currencyStatus:'known'}));profileTrips.push({...profileTrips[0],id:'previous-month',completedAt:'2026-09-30T12:00:00Z'},{...profileTrips[0],id:'cancelled',status:'cancelled',cancelado:true},{...profileTrips[0],id:'another-driver',driverId:'another-driver'},{...profileTrips[0],id:'another-company',companyId:'second',simulatorId:'wbds',simulator:'WBDS'});
const operational={simulators:[{id:'gto',name:'GTO'},{id:'wbds',name:'WBDS'}],users:[user],jobs:${approved500?'[currentJob]':'empty'},contracts:${approved500?"[{id:'bls',name:'BLS - 140',companyId:'dc',simulatorId:'gto',totalDeliveries:10,status:'active',deliveries:[]}]":'empty'},vehicles:${approved500?"[{id:'iveco',name:'Iveco S Way',companyId:'dc'},{id:'scania',name:'Scania G',companyId:'dc'}]":'empty'},trailers:empty,sequences:empty,jobsReady:true,contractsReady:true,updateUserOnlineStatus:load,requestNewJobDemand:load};
export function useAutomaticOperations(){return null;}export function useOperationRecovery(){return {};}export function useOptionalAutomaticOperations(){return null;}export function useLocalOperationPending(){return 0;}
export function useOperationalStore(){return operational;}export function useActivityStore(){return {jobDemands:empty};}export function useRankingFilterStore(){return {setGlobalPeriodPreset:noop};}
export function useNotificationStore(){return {notifications:empty,markNotificationAsRead:load};}
export function useTripHistory(){useFixture();return {historicoTrips:${approved502?'state.empty?empty:profileTrips':'empty'},loading:false,error:null,coverage:'complete',historyReady:true};}export const removeTripHistoryOptimistically=noop,updateTripHistoryOptimistically=noop;
export function useDriverTrips(){useFixture();return {trips:${approved500?'state.empty?empty:profileTrips':'empty'},loading:false,historyReady:true,coverage:'complete'};}export const publishDriverTripOptimistically=noop,removeDriverTripOptimistically=noop;
export const OperationRecoveryContext=React.createContext(null);export function useMissingOperationTrip(){return {};}export function SimpleAutomationCompletionBridge(){return null;}
export const authPersistenceReady=Promise.resolve();
export const auth={currentUser:{uid:location.pathname==='/view-driver'?'viewer':'driver',getIdToken:async()=>'fixture-token'},authStateReady:load},db={},storage={},functions={};
window.__systemBars=[];export const SystemBarsStyle={Dark:'DARK',Light:'LIGHT'},SystemBarType={StatusBar:'StatusBar',NavigationBar:'NavigationBar'};export const SystemBars={setStyle:async value=>{window.__systemBars.push(value);}};export const isNativeAndroid=()=>true;
export function onAuthStateChanged(auth,next){queueMicrotask(()=>next(auth.currentUser));return noop;}
export const preloadRoute=load,preloadFleetPanel=load,preloadRoleRoutes=load,preloadWorkspacePage=load,warmRegisteredRankingPhotos=load,waitForRankingWarmup=load,beginRankingWarmupSession=noop;
export function usePersistentRankingImage(src){return {src,onLoad:noop,onError:noop};}
export function CompactProfileEditorModal({open,onClose}){return open?<section role='dialog' aria-label='Editar perfil'><button onClick={onClose}>Fechar perfil</button></section>:null;}export function GlobalMenu(){return null;}export function NotificationCenter(){return null;}
export function useVehiclePhoto(identity){useFixture();return {
 identityKey:identity?'nvu-vehicle-photo:v2:'+ [identity.userId,identity.simulatorId,identity.vehicleId].map(encodeURIComponent).join(':'):'',
 remoteStatus:state.noPhoto?'missing':'ready',busy:false,imageStatus:state.noPhoto?'loading':'ready',
 src:state.noPhoto?null:${approved500?JSON.stringify(vehicleData):"''"}&&identity?${approved500?JSON.stringify(vehicleData):"''"}:null,pending:false,onImageLoad:noop,onImageError:noop};}
export function useTripsRealtime(){return {trips:empty,loading:false,serverConfirmed:true,refreshing:false,error:null};}
export const getCachedSimpleAutomationCities=()=>[],loadSimpleAutomationCities=async()=>[],prefetchWorkModeAvailability=noop,assertWorkModeEntryAllowed=load,assertServerNewOperationAllowed=load,ensureOperationIntegrity=load;
export function DriverResults(){return <section><h2>Resultados do motorista</h2><p>Ganhos e relatórios</p></section>;}export function DriverPerformanceCard(){return <section style={{minHeight:500}}><h2>Desempenho no ranking</h2><p>31 viagens no período</p></section>;}
export function useProfileRanking(query){window.__rankingQueries=window.__rankingQueries||[];window.__rankingQueries.push({scope:query.scope,periodType:query.periodType,enabled:query.enabled,start:query.start.toISOString()});return {status:state.rankingUnavailable?'unavailable':'ready',simulatorId:'gto',summary:{position:query.scope==='internal'?2:6,total:query.scope==='internal'?4:19,hasActivity:true,isLeader:false,comparableCurrency:true,activeParticipants:4,current:{id:'driver',name:'David Canto',val:query.periodType==='semana'?153026:673026,currency:'BRL',trips:query.periodType==='semana'?5:31},next:null,leader:null,leaderRatio:null}};}
export default function Secondary(){return <section style={{padding:18,minHeight:350}}><p>Conteúdo preservado da página</p></section>;}
const initial={'users/driver':{profileCoverURL:'https://cover-qa.test/initial-driver',profileCoverRevision:'initial-driver'},'frotas/dc':{profileCoverURL:'https://cover-qa.test/initial-company',profileCoverRevision:'initial-company'},'frotas/second':{profileCoverURL:'',profileCoverRevision:'empty'}};
const canonical=()=>JSON.parse(localStorage.getItem('qa-canonical')||JSON.stringify(initial));
window.__published=[];window.__uploads=[];const snapshots=new Set();
export async function getDoc(reference){return {exists:()=>true,data:()=>canonical()[reference.path]||{}};}
export function doc(db,collection,id){return {path:collection+'/'+id};}export function serverTimestamp(){return 'SERVER_TIMESTAMP';}
export function onSnapshot(reference,options,next,error){if(typeof options==='function'){error=next;next=options;}let active=true;const emit=()=>{if(active&&navigator.onLine)next({metadata:{fromCache:false,hasPendingWrites:false},exists:()=>true,data:()=>canonical()[reference.path]||{}});};snapshots.add(emit);queueMicrotask(emit);return()=>{active=false;snapshots.delete(emit);};}
window.addEventListener('storage',event=>{if(event.key==='qa-canonical')snapshots.forEach(fn=>fn());});window.addEventListener('online',()=>snapshots.forEach(fn=>fn()));
export async function updateDoc(reference,data){if(!navigator.onLine)throw new Error('offline');const records=canonical();records[reference.path]={...records[reference.path],...data};localStorage.setItem('qa-canonical',JSON.stringify(records));window.__published.push({path:reference.path,data});snapshots.forEach(fn=>fn());}
window.__remoteCover=(path,data)=>{const records=canonical();records[path]=data;localStorage.setItem('qa-canonical',JSON.stringify(records));snapshots.forEach(fn=>fn());};
export const uploadService={uploadImage:async({file,coverTarget})=>{if(!navigator.onLine)throw new Error('offline');const url='https://cover-qa.test/'+file.name;const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});localStorage.setItem('qa-upload:'+url,data);window.__uploads.push({url,scope:coverTarget.scope,profileId:coverTarget.profileId});return url;}};
export const readNativeVoiceStatus=load;export function useChatInbox(){return {unread:0}};const vState={settings:{enabled:true}};export const voiceAssistant={subscribe:()=>noop,getSnapshot:()=>vState},assistantRuntime=voiceAssistant;
`;
const adapters=new Set(['AppContext.tsx','CompanyContext.tsx','NotificationsContext.tsx','firebase.ts','routePreload.ts','rankingPhotoWarmup.ts','usePersistentRankingImage.ts','useTripHistory.ts','useDriverTrips.ts','useMissingOperationTrip.ts','SimpleAutomationCompletionBridge.tsx','CompactProfileEditorModal.tsx','useChatInbox.ts','voiceAssistant.ts','runtime.ts','ProfileModal.tsx','useVehiclePhoto.ts','workModeAvailabilityService.ts','simpleAutomationCityService.ts','operationIntegrityGuard.ts','uploadService.ts','useProfileRanking.ts','useTripsRealtime.ts']);
const secondary=new Set(['Dashboard.tsx','OperationsTab.tsx','CompanyTab.tsx','VehiclesTab.tsx','TrailersTab.tsx','DriversTab.tsx','ContractsTab.tsx','RecruitmentTab.tsx','TripHistory.tsx','DriverResults.tsx','DriverPerformanceCard.tsx']);
if(approvedProfile)secondary.delete('DriverPerformanceCard.tsx');
if(approved502){secondary.delete('CompanyTab.tsx');secondary.delete('Dashboard.tsx');adapters.add('AutomaticOperationsProvider.tsx');adapters.add('useLocalOperationPending.ts');secondary.add('GtoObserverSetup.tsx');}
const bundle=await build({stdin:{resolveDir:root,sourcefile:'cover-ui-qa.tsx',loader:'tsx',contents:`
import React from 'react';import {createRoot} from 'react-dom/client';import {BrowserRouter,Routes,Route,useLocation,useNavigate} from 'react-router-dom';
import Partnerships from './src/pages/admin/Partnerships';import Rewards from './src/pages/admin/Rewards';import {ArenaShell,Tile} from './src/components/competitions/ArenaParts';import NvuStatusBarController from './src/components/common/NvuStatusBarController';import AdminLayout from './src/layouts/AdminLayout';import DriverLayout from './src/layouts/DriverLayout';import Fleet from './src/pages/admin/Fleet';import Profile from './src/pages/driver/Profile';import Reports from './src/pages/admin/Reports';import {ProfileCoverHero} from './src/components/common/ProfileCoverHero';import {WorkspaceScrollMemory} from './src/components/common/WorkspaceScrollMemory';import {startProfileCoverSync} from './src/services/profileCoverService';import {startCompanyDescriptionSync} from './src/services/companyDescriptionService';import {getProfileCover,profileCoverKey} from './src/services/profileCoverStore';
window.__getCover=getProfileCover;window.__coverKey=profileCoverKey;const stop=startProfileCoverSync();${approved502?'startCompanyDescriptionSync();':''}
import {WorkspaceSwipeNavigation} from './src/components/WorkspaceSwipeNavigation';
function Probe(){const location=useLocation(),navigate=useNavigate();window.__go=navigate;window.__route={pathname:location.pathname,state:location.state};return null;}
function Page(){return <section style={{minHeight:300}}><h1>Conteúdo da página</h1></section>;}
function Viewer(){return <main style={{padding:16}}><ProfileCoverHero scope='driver' profileId='driver' profile={{}} name='David Canto' description='Motorista Parceiro' avatar='' viewerId='viewer' simulator='GTO' simulatorOpen={false} onSimulator={()=>{}}/></main>;}
createRoot(document.getElementById('root')).render(<BrowserRouter><NvuStatusBarController/><Probe/><WorkspaceSwipeNavigation/><WorkspaceScrollMemory scope='cover-qa'/><Routes><Route path='/admin' element={<AdminLayout/>}><Route path='parcerias' element={<Partnerships/>}/><Route path='recompensas' element={<Rewards/>}/><Route path='fleet' element={<Fleet/>}/><Route path='reports' element={<Reports/>}/><Route path='history' element={<Page/>}/><Route path='news' element={<Page/>}/><Route path='senior' element={<Page/>}/></Route><Route path='/driver' element={<DriverLayout/>}><Route path='arena-review' element={<ArenaShell title='Arena NVU' nav={{value:'inicio',onChange:()=>{}}}><Tile label='Viagens' value={29}/></ArenaShell>}/><Route path='profile' element={<Profile/>}/><Route path='reports' element={<Reports/>}/><Route path='history' element={<Page/>}/><Route path='news' element={<Page/>}/></Route><Route path='/view-driver' element={<Viewer/>}/></Routes></BrowserRouter>);
`},bundle:true,write:false,outfile:path.join(output,'fixture.js'),format:'iife',platform:'browser',jsx:'automatic',loader:{'.css':'empty','.jpg':'dataurl','.webp':'dataurl','.png':'dataurl','.svg':'dataurl'},define:{'process.env.NODE_ENV':'"test"','import.meta.env.BASE_URL':'"/"','import.meta.env.PROD':'false','import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID':'""'},plugins:[{name:'rota674-firestore-stub',setup(plugin){plugin.onResolve({filter:/^firebase\/firestore$/},args=>/\/src\//.test(args.importer.split(path.sep).join("/"))&&!/\/(profileCoverService|companyDescriptionService|useCompanyDescription|CompanyTab)\.tsx?$/.test(args.importer.split(path.sep).join("/"))?{path:'firestore',namespace:'rota674-firestore'}:undefined);plugin.onLoad({filter:/.*/,namespace:'rota674-firestore'},()=>({contents:ROTA674_FIRESTORE,loader:'js'}));}},{name:'cover-remote-adapters',setup(plugin){
plugin.onResolve({filter:/^cover-fixtures$/},()=>({path:'fixtures',namespace:'cover-fixture'}));plugin.onLoad({filter:/.*/,namespace:'cover-fixture'},()=>({contents:fixtures,resolveDir:root,loader:'tsx'}));
plugin.onResolve({filter:/(@capacitor\/core|gtoObserver)$/},args=>args.importer.split(path.sep).join("/").endsWith('/NvuStatusBarController.tsx')?{path:'fixtures',namespace:'cover-fixture'}:undefined);
plugin.onResolve({filter:/^firebase\/(auth|firestore)$/},args=>['/profileCoverService.ts','/companyDescriptionService.ts','/useCompanyDescription.ts','/CompanyTab.tsx'].some(file=>args.importer.split(path.sep).join("/").endsWith(file))?{path:'fixtures',namespace:'cover-fixture'}:undefined);
plugin.onLoad({filter:/src[\\/].*\.tsx?$/},args=>adapters.has(path.basename(args.path))||secondary.has(path.basename(args.path))?{contents:'export * from "cover-fixtures";export {default} from "cover-fixtures";',resolveDir:root,loader:'tsx'}:undefined);
}}]});
const js=bundle.outputFiles.find(file=>file.path.endsWith('.js')).text;
const html=`<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1,viewport-fit=cover'><style>${css}</style></head><body><div id='root'></div><script>${js.replace(/<\/script/gi,'<\\/script')}</script></body></html>`;
const server=http.createServer(async(req,res)=>{if(req.url.startsWith('/vendor/')){try{res.setHeader('content-type','text/javascript');res.end(await fs.readFile(path.join(root,'public',req.url)));}catch{res.statusCode=404;res.end();}return;}if(req.url.endsWith('.woff2')){try{res.setHeader('content-type','font/woff2');res.end(await fs.readFile(await fontPath(req.url)));}catch{res.statusCode=404;res.end();}return;}res.setHeader('content-type','text/html');res.end(html);});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
const browser=await playwright.chromium.launch({headless:true,...(process.env.NVU_CHROMIUM_EXECUTABLE?{executablePath:process.env.NVU_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage',...(process.env.NVU_QA_SINGLE_PROCESS==='true'?['--no-zygote','--single-process']:[])]});
const context=await browser.newContext({viewport:{width:412,height:916},isMobile:true,hasTouch:true,deviceScaleFactor:2});
await context.addInitScript(({freeze})=>{if(freeze){const RealDate=Date,fixed=new RealDate('2026-10-22T12:00:00Z').getTime();window.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[fixed]));}static now(){return fixed;}};}Object.defineProperty(navigator,'onLine',{get:()=>localStorage.getItem('qa-offline')!=='true',configurable:true});addEventListener('DOMContentLoaded',()=>document.documentElement.classList.add('dark'),{once:true});},{freeze:approved500});
let blockRemote=false;const outbound=[],errors=[],results=[];
await context.route('**/*',async route=>{const url=route.request().url();if(new URL(url).origin===origin)return route.continue();if(url.startsWith('https://cover-qa.test/')){if(blockRemote)return route.abort();const data=await route.request().frame().evaluate(url=>localStorage.getItem('qa-upload:'+url),url);if(data){const [,type,bytes]=data.match(/^data:([^;]+);base64,(.+)$/);return route.fulfill({body:Buffer.from(bytes,'base64'),contentType:type,headers:{'access-control-allow-origin':'*'}});}return route.fulfill({body:vehicle,contentType:'image/jpeg',headers:{'access-control-allow-origin':'*'}});}outbound.push(url);return route.abort();});
const page=await context.newPage();page.on('pageerror',error=>errors.push(String(error)));page.setDefaultTimeout(12000);
const tick=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const waitOperationalEntrance=()=>page.evaluate(()=>Promise.all(document.getAnimations().filter(animation=>animation.animationName==="nvu-opg-enter").map(animation=>animation.finished.catch(()=>{}))));
const check=async(name,run)=>{await run();results.push(name);console.log('PASS',name);};
const hero=()=>page.locator('.nvu-cover-hero:visible');
async function openCoverEditor(){if(!await hero().getByRole('button',{name:'Editar capa do perfil'}).count())await hero().getByRole('button',{name:'Mostrar opções da capa do perfil'}).click();await hero().getByRole('button',{name:'Editar capa do perfil'}).click();}
async function poll(run){const end=Date.now()+12000;while(Date.now()<end){if(await run())return;await page.waitForTimeout(50);}throw new Error('Timed out waiting for durable cover state');}
async function go(path,state){await page.evaluate(({path,state})=>window.__go(path,{state}),{path,state});await page.waitForFunction(({path,state})=>window.__route.pathname===path && Object.entries(state||{}).every(([key,value])=>window.__route.state?.[key]===value),{path,state});await tick();}
async function assertGeometry(){
 const m=await page.evaluate(()=>{const hero=[...document.querySelectorAll('.nvu-cover-hero')].find(n=>n.getClientRects().length),cover=hero.querySelector('.nvu-cover-image').getBoundingClientRect(),avatar=hero.querySelector('.nvu-cover-avatar').getBoundingClientRect(),name=hero.querySelector('h2').getBoundingClientRect(),sim=hero.querySelector('.nvu-cover-simulator').getBoundingClientRect(),header=document.querySelector('.nvu-admin-header,.nvu-native-header')?.getBoundingClientRect();return {cover:{x:cover.x,y:cover.y,right:cover.right,bottom:cover.bottom,width:cover.width,height:cover.height},avatar:{x:avatar.x,y:avatar.y,bottom:avatar.bottom,right:avatar.right},name:{x:name.x,y:name.y,right:name.right},sim:{x:sim.x,right:sim.right},headerBottom:header?.bottom||0,overflow:document.documentElement.scrollWidth>innerWidth+1,bg:getComputedStyle(hero).color};});
 assert(!m.overflow,JSON.stringify(m));assert(m.cover.y>=m.headerBottom+5,JSON.stringify(m));assert(m.cover.y<=m.headerBottom+35,JSON.stringify(m));assert(m.avatar.y<m.cover.bottom&&m.avatar.bottom>m.cover.bottom,JSON.stringify(m));assert(m.name.y>=m.cover.bottom+8,JSON.stringify(m));assert(m.name.x>=m.avatar.right+7,JSON.stringify(m));assert(m.sim.x>=m.name.right+5,JSON.stringify(m));assert(m.sim.right<=m.cover.right+1,JSON.stringify(m));return m;
}
const setTheme=async theme=>{await page.evaluate(theme=>{document.documentElement.classList.toggle('dark',theme==='dark');window.dispatchEvent(new CustomEvent('nvu:theme-change',{detail:theme}));},theme);await page.waitForFunction(theme=>document.documentElement.classList.contains('dark')===(theme==='dark'),theme);await tick();await page.waitForTimeout(450);await tick();};
const idle=()=>page.getByTestId('driver-idle-panel');
// O tema não depende mais de uma classe por página (a nvu-rota-home da 1.0.674 saiu): o fundo do app já é o do tema.
const rota=()=>page.evaluate(()=>{const html=document.documentElement,bg=getComputedStyle(document.body).backgroundColor;return !html.classList.contains('nvu-rota-home')&&bg===(html.classList.contains('dark')?(document.querySelector('[data-nvu-panel][data-nvu-active-route]')?'rgb(17, 19, 19)':'rgb(14, 16, 17)'):'rgb(244, 244, 244)');});
// Título de página no lugar e com o texto de sempre, em Saira itálica maiúscula; descrição logo abaixo, sem moldura.
async function pageHeading(){return page.evaluate(()=>{const h=[...document.querySelectorAll('.nvu-driver-page-heading')].find(n=>n.checkVisibility?n.checkVisibility():n.getClientRects().length);if(!h)return null;const h1=h.querySelector('h1'),p=h.querySelector('p'),hs=getComputedStyle(h1),ps=p&&getComputedStyle(p);
 return {text:h1.textContent,font:hs.fontFamily,style:hs.fontStyle,transform:hs.textTransform,desc:p?.textContent||'',pBorder:ps?.borderTopWidth,pBg:ps?.backgroundColor,pPad:ps?.paddingTop,gap:p?p.getBoundingClientRect().top-h1.getBoundingClientRect().bottom:0};});}
async function openDashboard(){await go('/driver/profile',{profileTab:'dashboard'});await idle().waitFor();await page.evaluate(()=>document.fonts.ready);await tick();await page.waitForTimeout(120);await tick();}
// Título no mesmo lugar (centralizado), descrição logo abaixo sem moldura, e nenhum texto novo no cabeçalho do painel.
async function heading(){
 return page.evaluate(()=>{const h=document.querySelector('.nvu-idle-heading'),h1=h.querySelector('h1'),p=h.querySelector('p'),a=h1.getBoundingClientRect(),b=p.getBoundingClientRect(),hs=getComputedStyle(h1),ps=getComputedStyle(p);
  const range=document.createRange();range.selectNodeContents(h1);const text=range.getBoundingClientRect();range.selectNodeContents(p);const desc=range.getBoundingClientRect();
  return {texts:[...h.children].map(n=>n.textContent),h1Font:hs.fontFamily,h1Size:parseFloat(hs.fontSize),h1Align:hs.textAlign,h1Center:(text.left+text.right)/2,descCenter:(desc.left+desc.right)/2,mid:innerWidth/2,gap:b.top-a.bottom,pBorder:ps.borderTopWidth,pBg:ps.backgroundColor,pPad:ps.paddingTop,pColor:ps.color};});
}
// Painel operacional em pé (2026-12): composição aprovada 1 + 2 + 4, sem rolagem interna.
async function gridState(){
 return page.evaluate(()=>{
  const sec=document.querySelector('.nvu-opg'),dock=document.querySelector('.nvu-workspace-dock-region > nav').getBoundingClientRect();
  const heading=sec.querySelector('.nvu-opg-heading').getBoundingClientRect(),current=sec.querySelector('.nvu-opg-current').getBoundingClientRect();
  const feature=sec.querySelector('.nvu-opg-feature-row').getBoundingClientRect(),shortcuts=sec.querySelector('.nvu-opg-shortcuts').getBoundingClientRect();
  const read=n=>{const b=n.getBoundingClientRect();return {item:n.dataset.item,top:Math.round(b.top),bottom:b.bottom,left:b.left,right:b.right,height:b.height};};
  const items=[...sec.querySelectorAll('[data-item]')].map(read);
  const inner=[sec,...sec.querySelectorAll('*')].filter(n=>{const o=getComputedStyle(n).overflowY;return (o==='auto'||o==='scroll')&&n.scrollHeight>n.clientHeight+1;}).length;
  const st=document.querySelector('.nvu-driver-idle-workspace > .nvu-driver-status-row').getBoundingClientRect();
  return {vw:innerWidth,vh:innerHeight,titles:sec.querySelectorAll('.nvu-opg-heading').length,headingText:sec.querySelector('.nvu-opg-heading').textContent.trim(),label:sec.getAttribute('aria-label'),statusBottom:st.bottom,statusHeight:st.height,heading:{top:heading.top,bottom:heading.bottom},current:{top:current.top,bottom:current.bottom,left:current.left,right:current.right,height:current.height},feature:{top:feature.top,bottom:feature.bottom,left:feature.left,right:feature.right,height:feature.height},shortcuts:{top:shortcuts.top,bottom:shortcuts.bottom,height:shortcuts.height},featureItems:sec.querySelectorAll('.nvu-opg-feature-row > button').length,shortcutItems:sec.querySelectorAll('.nvu-opg-shortcuts > button').length,dockTop:dock.top,page:document.scrollingElement.scrollHeight-innerHeight,inner,items,scrollbar:document.querySelectorAll('[data-testid="list-scrollbar"]:not([hidden])').length,overflowX:document.documentElement.scrollWidth-innerWidth};
 });
}
function gridShape(g){
 assert.deepEqual(g.items.map(i=>i.item),['current','works','history','wallet','competitions','profile','achievements'],JSON.stringify(g));
 const [current,works,history,wallet,arena,profile,achievements]=g.items;
 assert.equal(g.titles,1,'título PAINEL OPERACIONAL visível: '+JSON.stringify(g));
 assert.equal(g.headingText.toLowerCase(),'painel operacional');
 assert.equal(g.label,'Painel operacional');
 assert.equal(g.featureItems,2,'primeira linha com Trabalhos e Histórico');
 assert.equal(g.shortcutItems,4,'segunda linha com quatro atalhos');
 assert(works.top===history.top&&Math.abs(works.height-history.height)<=1,'Trabalhos e Histórico alinhados: '+JSON.stringify(g));
 assert([wallet,arena,profile,achievements].every(c=>c.top===wallet.top&&Math.abs(c.height-wallet.height)<=1),'quatro atalhos alinhados: '+JSON.stringify(g));
 assert(current.bottom<=works.top&&Math.abs(current.left-works.left)<=1&&Math.abs(current.right-history.right)<=1,'Trabalho atual em largura integral: '+JSON.stringify(g));
 const u=Math.min(1,g.vw/412);
 assert(g.statusHeight>=Math.max(36,38*u)-1&&g.statusHeight<=Math.max(36,38*u)+1,'Status compacto');
 assert(g.current.height>=76*u-1&&g.current.height<=114*u+1,'altura Trabalho atual controlada');
 assert(g.feature.height>=78*u-1&&g.feature.height<=116*u+1,'altura dos cartões horizontais controlada');
 assert(g.shortcuts.height>=82*u-1&&g.shortcuts.height<=120*u+1,'altura dos quatro atalhos controlada');
 const lead=g.heading.top-g.statusBottom,gap1=g.current.top-g.heading.bottom,gap2=g.feature.top-g.current.bottom,gap3=g.shortcuts.top-g.feature.bottom,tail=g.dockTop-g.shortcuts.bottom;
 const space=JSON.stringify({u,lead,gap1,gap2,gap3,tail,page:g.page});
 assert(lead>=14*u-1.5&&lead<=22*u+2,'respiro Status → título: '+space);
 for(const [name,value] of [['título → Trabalho atual',gap1],['Trabalho atual → linha horizontal',gap2],['linha horizontal → atalhos',gap3]]) assert(value>=12*u-1.5&&value<=20*u+2,name+': '+space);
  if(g.vh>650){assert(tail>=26*u-1.5&&tail<=48*u+2,'respiro final até a dock: '+space);assert(g.page<=2&&g.shortcuts.bottom<=g.dockTop-8,'telas úteis cabem acima da dock: '+space);}
  else assert(g.page>0,'tela baixa permite rolagem natural: '+space);
 assert.equal(g.inner,0,'sem rolagem interna');assert.equal(g.scrollbar,0,'sem barra decorativa');assert(g.overflowX<=1,JSON.stringify(g));
}

try{
 await page.goto(origin+'/driver/profile',{waitUntil:'domcontentloaded',timeout:30000});await openDashboard();
 await check('Tema Rota no menu do Painel do motorista (escuro)',async()=>{
  await setTheme('dark');assert.equal(await rota(),true);
  const s=await page.evaluate(()=>({body:getComputedStyle(document.body).backgroundColor,surface:getComputedStyle(document.querySelector('.nvu-driver-surface')).backgroundColor,surfaceImage:getComputedStyle(document.querySelector('.nvu-driver-surface')).backgroundImage,dock:getComputedStyle(document.querySelector('.nvu-driver-dock')).backgroundColor,dockClip:getComputedStyle(document.querySelector('.nvu-driver-dock')).clipPath,dockActive:getComputedStyle(document.querySelector('.nvu-driver-dock-item[aria-current="page"]'),'::before').clipPath,card:getComputedStyle(document.querySelector('.nvu-opg-shortcut'),'::before').backgroundImage,status:getComputedStyle(document.querySelector('.nvu-driver-idle-workspace > .nvu-driver-status-row')).backgroundColor,plate:getComputedStyle(document.querySelector('.nvu-operation-identity')).clipPath,wordmark:getComputedStyle(document.querySelector('.nvu-wordmark')).fontFamily}));
  const photo=await page.locator('img[data-driver-cover="original"]:visible').first().evaluate(async img=>{
    await img.decode();
    const frame=img.closest('[data-nvu-profile-banner]').getBoundingClientRect();
    const r=img.getBoundingClientRect();
    return {width:img.naturalWidth,height:img.naturalHeight,dpr:devicePixelRatio,cssWidth:r.width,cssHeight:r.height,
      edges:[r.left-frame.left,r.right-frame.right,r.bottom-frame.bottom,r.top-frame.top],fit:getComputedStyle(img).objectFit};
  });
  assert.equal(photo.fit,'cover');assert(photo.width>0 && photo.height>0 && photo.edges.every(x=>Math.abs(x)<=1),JSON.stringify(photo));
  await fs.writeFile(path.join(output,'cover-metrics.json'),JSON.stringify(photo));
  assert.equal(s.body,'rgb(17, 19, 19)',JSON.stringify(s));assert.equal(s.surface,'rgb(17, 19, 19)',JSON.stringify(s));assert.match(s.surfaceImage,/radial-gradient/,'O fundo grafite recebe a iluminação neutra do novo painel');assert.equal(s.dock,'rgb(25, 28, 29)',JSON.stringify(s));assert.match(s.dockClip,/^polygon\(/,'Barra de navegação chanfrada (1.0.676): '+JSON.stringify(s));assert.match(s.dockActive,/^polygon\(/,'Aba ativa em placa inclinada: '+JSON.stringify(s));
  assert.match(s.card,/rgb\(30, 34, 35\)/,JSON.stringify(s));assert.equal(s.status,'rgb(25, 28, 29)',JSON.stringify(s));assert.match(s.plate,/^polygon/,JSON.stringify(s));assert.match(s.wordmark,/Saira NVU/);
 });
 await check('Título centralizado, descrição logo abaixo sem moldura e sem textos novos',async()=>{
  const h=await heading();
  assert.deepEqual(h.texts,['Painel do motorista','Suas operações, no seu ritmo.'],JSON.stringify(h));
  assert.match(h.h1Font,/Saira NVU/);assert(h.h1Size>=22&&h.h1Size<=27.5,"título um pouco menor que os 31px antigos: "+JSON.stringify(h));assert.equal(h.h1Align,'center');assert(Math.abs(h.h1Center-h.mid)<=2,JSON.stringify(h));assert(Math.abs(h.descCenter-h.mid)<=2,JSON.stringify(h));
  assert(h.gap>=0&&h.gap<=10,JSON.stringify(h));assert.equal(h.pBorder,'0px');assert.equal(h.pBg,'rgba(0, 0, 0, 0)');assert.equal(h.pPad,'0px');
  const menu=await page.locator('.nvu-opg').innerText();assert.doesNotMatch(menu,/DC Transportes|ativos/i);
  assert.equal(await page.locator('.nvu-opg-heading').count(),1,'título PAINEL OPERACIONAL visível');assert.equal((await page.locator('.nvu-opg-heading').innerText()).toLowerCase(),'painel operacional');
 });
 await check('Painel operacional: composição 1 + 2 + 4 proporcional, completa e próxima da dock',async()=>{
  const g=await gridState();gridShape(g);
  assert(g.shortcuts.bottom<=g.dockTop-8,JSON.stringify(g));assert(g.page<=2,'A página não rola: '+JSON.stringify(g));
  await page.screenshot({path:path.join(output,'motorista-escuro.png')});
  await page.getByRole('button',{name:/Conquistas/}).click();await page.locator('.nvu-idle-subhead').waitFor();
  assert.equal(await rota(),true,'Telas internas do painel também ficam no tema');
  const sub=await page.locator('.nvu-idle-subhead h2').evaluate(n=>({font:getComputedStyle(n).fontFamily,transform:getComputedStyle(n).textTransform,text:n.textContent}));
  assert.match(sub.font,/Saira NVU/);assert.equal(sub.transform,'uppercase');assert.equal(sub.text,'Conquistas');
  await page.getByRole('button',{name:'Voltar ao painel do motorista'}).click();await page.locator('.nvu-opg').waitFor();await tick();
  assert.equal(await rota(),true);
 });
 await check('Os sete acessos levam aos mesmos destinos de antes; Status e barra de navegação continuam funcionando',async()=>{
  const back=async()=>{await page.getByRole('button',{name:'Voltar ao painel do motorista'}).first().click();await page.locator('.nvu-opg').waitFor();await tick();};
  const checkLighting=async selector=>{
   const state=await page.evaluate(selector=>{
    const surface=document.querySelector('.nvu-driver-surface[data-driver-operational-theme="true"]');
    const footer=document.querySelector('.nvu-workspace-shell[data-driver-hero="true"] > .nvu-workspace-dock-region');
    const card=surface.querySelector(selector);
    const strip=card.querySelector(':scope > .nvu-edge-light');
    return {floor:getComputedStyle(footer).backgroundImage,surface:getComputedStyle(surface).backgroundImage,
     status:getComputedStyle(surface.querySelector('.nvu-driver-status-row')).backgroundImage,
     motion:getComputedStyle(strip,'::before').animationName,events:getComputedStyle(strip).pointerEvents};
   },selector);
   assert.match(state.floor,/linear-gradient/);
   assert(state.surface.endsWith(state.floor),JSON.stringify(state));
   assert.match(state.status,/linear-gradient/);
   assert.equal(state.events,'none');
   assert.equal(state.motion,'nvu-edge-travel');
   // O espaço que sobra após uma operação curta também precisa continuar a cor da dock.
   const shot=await page.screenshot({scale:'css'});
   const seam=await page.evaluate(async png=>{
    const image=new Image();
    image.src='data:image/png;base64,'+png;
    await image.decode();
    const canvas=document.createElement('canvas');
    canvas.width=image.width;canvas.height=image.height;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(image,0,0);
    const y=Math.round(document.querySelector('.nvu-workspace-shell[data-driver-hero="true"] > .nvu-workspace-dock-region').getBoundingClientRect().top);
    const sample=(x,row)=>[...ctx.getImageData(x,row,1,1).data].slice(0,3);
    return [4,image.width-5].map(x=>{
     const floor=sample(x,y+2);
     const delta=Math.max(...Array.from({length:48},(_,i)=>Math.max(...sample(x,y-i-1).map((v,k)=>Math.abs(v-floor[k])))));
     return {x,y,floor,delta};
    });
   },shot.toString('base64'));
   assert(seam.every(side=>side.delta<=4),JSON.stringify(seam));
  };
  await checkLighting('.nvu-opg-current');
  await page.locator('.nvu-opg-current').click();await page.getByTestId('current-operation-back').waitFor();
  // Trabalho atual no visual Luz-guia: a cena vai do topo à dock, sem emenda, com a operação e as entregas por cima.
  await page.locator('.nvu-lg[data-live],.nvu-lg[data-flat]').waitFor({state:'attached'});
  const guide=await page.evaluate(()=>{const q=s=>document.querySelector(s),b=n=>n.getBoundingClientRect(),lg=q('.nvu-lg'),dock=b(q('.nvu-workspace-dock-region > nav'));
   return {format:lg.dataset.format,top:b(lg).top,bottom:b(lg).bottom,dockTop:dock.top,start:b(q('.lg-go')).bottom,foot:b(q('.lg-rod')).bottom,name:q('.lg-nome').textContent,digits:getComputedStyle(q('.lg-num strong')).color,hero:q('.nvu-driver-workspace').hasAttribute('data-nvu-guide'),scroll:q('.lg-casa').scrollHeight-q('.lg-casa').clientHeight};});
  assert(guide.format==='v'&&guide.hero&&guide.top<=0&&guide.bottom>=guide.dockTop-1,JSON.stringify(guide));
  assert(guide.start<guide.foot&&guide.foot<=guide.dockTop+1&&guide.scroll<=1&&guide.name,JSON.stringify(guide));
  assert(guide.digits.match(/\d+/g).slice(0,3).every(v=>+v>230),JSON.stringify(guide));
  // Topo do desenho aprovado: ícones sem caixa e o simulador na linha do sino, alcançável por baixo do cabeçalho transparente.
  const top=await page.evaluate(()=>{const q=s=>document.querySelector(s),b=n=>n.getBoundingClientRect(),sim=q('.nvu-work-sim'),s=b(sim),bell=b(q('.nvu-notification-trigger')),plain=[...document.querySelectorAll('.nvu-work-guide .nvu-current-back button')].map(n=>getComputedStyle(n)).every(c=>c.backgroundImage==='none'&&c.boxShadow==='none'&&c.borderTopWidth==='0px'),hit=(n,r=b(n))=>n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   return {plain,line:Math.abs((s.top+s.bottom)/2-(bell.top+bell.bottom)/2),gap:bell.left-s.right,hits:['.nvu-work-sim','.nvu-native-menu-button','.nvu-notification-trigger','.nvu-page-back'].map(x=>hit(q(x)))};});
  assert(top.plain&&top.line<=3&&top.gap>=0&&top.hits.every(Boolean),JSON.stringify(top));
  // O botão vertical de Trabalho atual usa o mesmo menu ancorado do computador.
  const trigger = page.locator('.nvu-work-sim'), picker = page.locator('.nvu-sim-pop');
  await trigger.tap();
  await picker.waitFor();
  await picker.evaluate(node => Promise.all(node.getAnimations().map(a => a.finished)));
  const chipBox = await trigger.boundingBox(), popBox = await picker.boundingBox();
  assert(Math.abs(popBox.y - chipBox.y - chipBox.height - 6) <= 1, JSON.stringify({chipBox,popBox}));
  assert(popBox.width <= 300 && popBox.x >= 0 && popBox.x + popBox.width <= page.viewportSize().width);
  assert.equal(await picker.locator('[aria-selected="true"]').count(), 1);
  await page.keyboard.press('Escape');
  await picker.waitFor({state:'detached'});
  assert(await trigger.evaluate(node => node === document.activeElement));
  console.log('WORK_SIMULATOR_ANCHOR_PASS', JSON.stringify({chipBox,popBox}));
  await page.screenshot({path:path.join(output,'trabalho-atual-escuro.png')});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await back();
  for(const [item,title] of [['works','Trabalhos'],['history','Histórico de operações'],['achievements','Conquistas']]){
   await page.locator(`.nvu-opg-card[data-item="${item}"]`).click();assert.equal(await page.locator('.nvu-idle-subhead h2').textContent(),title,item);await back();}
  for(const [item,pathname,state] of [['wallet','/driver/recompensas'],['competitions','/driver/competicoes'],['profile','/driver/profile',{profileTab:'profile'}]]){
   await page.locator(`.nvu-opg-card[data-item="${item}"]`).click();
   await page.waitForFunction(({pathname,state})=>window.__route.pathname===pathname&&Object.entries(state||{}).every(([k,v])=>window.__route.state?.[k]===v),{pathname,state});
   await openDashboard();}
  const status=page.getByRole('checkbox',{name:'Disponível para fretes'});assert(await status.isEnabled());
  // Status sem mudança de código (DriverStatusRow): continua no lugar, livre para o toque (a troca em si é coberta pelo test-driver-idle-panel-492).
  await page.locator('.nvu-driver-idle-workspace .nvu-driver-status-row label').click({trial:true});
  const dock=page.locator('.nvu-workspace-dock-region > nav .nvu-driver-dock-item'),labels=await dock.evaluateAll(n=>n.map(e=>e.getAttribute('aria-label')));
  assert(labels.length>=5,JSON.stringify(labels));const visited=new Set();
  for(const label of labels){await openDashboard();await page.locator('.nvu-workspace-dock-region > nav').getByRole('button',{name:label,exact:true}).click();await tick();await page.waitForTimeout(120);visited.add(await page.evaluate(()=>window.__route.pathname+':'+(window.__route.state?.profileTab||'')));}
  assert(visited.size>=labels.length-1,'cada botão da barra leva a uma página: '+JSON.stringify([...visited]));
  await openDashboard();assert(await page.locator('.nvu-opg').isVisible());
 });
 await check('Gesto entre Painel e Atividade mantém a altura durante o arraste e na chegada',async()=>{
  await go('/driver/profile',{profileTab:'activity'});await tick();await openDashboard();
  const rects=()=>page.evaluate(()=>Object.fromEntries(['dashboard','activity'].map(id=>{
    const root=document.querySelector('[data-nvu-swipe-page="'+id+'"]');
    const n=root.querySelector(id==='dashboard'?'.nvu-idle-heading':'.nvu-driver-page-heading');
    const {top,left,width}=n.getBoundingClientRect();
    const cards=Array.from(root.querySelectorAll('.nvu-opg-current,.nvu-opg-feature,.nvu-opg-shortcut'),el=>{
      const {top,height}=el.getBoundingClientRect();
      return [top,height];
    });
    return [id,{top,left,width,cards}];
  })));
  const touch=async(type,x)=>page.evaluate(({type,x})=>{
    const target=document.querySelector('[data-nvu-swipe-page]:not([style*="display: none"])');
    const t=new Touch({identifier:1,target,clientX:x,clientY:320});
    target.dispatchEvent(new TouchEvent(type,{touches:type==='touchend'?[]:[t],changedTouches:[t],bubbles:true,cancelable:true}));
  },{type,x});
  for(const [from,to,x0,x1] of [['dashboard','activity',360,100],['activity','dashboard',60,320]]){
    const before=await rects();
    await touch('touchstart',x0);
    const trace=[];
    for(const part of [.25,.50,.75,1]){
      await touch('touchmove',x0+(x1-x0)*part);await tick();
      const frame=await rects();trace.push({part,frame});
      assert(Math.abs(frame[from].top-before[from].top)<=1,JSON.stringify(frame));
    }
    const during=await rects();
    assert(during[to].width>0 && Math.abs(during[from].left-before[from].left)>180,JSON.stringify({before,during}));
    assert(Math.abs(during[from].top-before[from].top)<2,JSON.stringify({before,during}));
    await page.screenshot({path:path.join(output,'arraste-'+to+'.png')});
    await touch('touchend',x1);
    await page.waitForFunction(to=>window.__route.state?.profileTab===to&&!document.querySelector('[data-nvu-pager]'),to);
    await tick();const after=await rects();
    const started=Date.now();
    for(const ms of [100,300,700,1500,2000]){
      await page.waitForTimeout(Math.max(0,ms-(Date.now()-started)));
      const frame=await rects();trace.push({ms,frame});
      for(const key of ['left','top','width'])assert(Math.abs(frame[to][key]-after[to][key])<=1,JSON.stringify({ms,frame,after}));
      if(to==='dashboard')assert(frame.dashboard.cards.every((pair,i)=>pair.every((v,k)=>Math.abs(v-after.dashboard.cards[i][k])<=1)));
    }
    await fs.writeFile(path.join(output,'trace-'+to+'.json'),JSON.stringify(trace));
    const stable=to==='dashboard'?after:before;
    assert.equal(during.dashboard.cards.length,7);
    assert(during.dashboard.cards.every((pair,i)=>pair.every((v,k)=>Math.abs(v-stable.dashboard.cards[i][k])<2)),JSON.stringify({during,stable}));
    assert(Math.abs(during[to].top-after[to].top)<2 && Math.abs(during[to].width-after[to].width)<2,JSON.stringify({during,after}));
  }
 });
 await check('Outras páginas do motorista também ficam no tema: título Saira no mesmo texto e descrição sem moldura',async()=>{
  const titles={results:'Resultados',activity:'Atividade'};
  for(const theme of ['dark','light']){await setTheme(theme);
   for(const profileTab of ['profile','results','activity']){await go('/driver/profile',{profileTab});await tick();assert.equal(await rota(),true,theme+' '+profileTab);
    const h=await pageHeading();if(!titles[profileTab])continue;
    assert(await page.locator('.nvu-driver-page-heading:visible').evaluate(el=>{
      const strip=el.nextElementSibling;
      return strip?.matches('.nvu-identity-strip') && strip.getBoundingClientRect().top >= el.querySelector('p').getBoundingClientRect().bottom;
    }),profileTab+' · identificação abaixo da descrição');
    assert(h,profileTab);assert.equal(h.text,titles[profileTab],JSON.stringify(h));assert.match(h.font,/Saira NVU/);assert.equal(h.style,'italic');assert.equal(h.transform,'uppercase');
    assert.equal(h.pBorder,'0px',JSON.stringify(h));assert.equal(h.pBg,'rgba(0, 0, 0, 0)');assert.equal(h.pPad,'0px');assert(h.gap>=0&&h.gap<=12,JSON.stringify(h));
    await page.screenshot({path:path.join(output,`motorista-${theme==='dark'?'escuro':'claro'}-${profileTab}.png`)});
   }}
  await setTheme('dark');await openDashboard();assert.equal(await rota(),true);
 });
 await check('Tema Rota também no claro: papel branco sobre cinza, títulos grafite e contornos verde-água',async()=>{
  await setTheme('light');await page.waitForTimeout(80);await tick();assert.equal(await rota(),true);
  const h=await heading();
  assert.deepEqual(h.texts,['Painel do motorista','Suas operações, no seu ritmo.'],JSON.stringify(h));
  assert.match(h.h1Font,/Saira NVU/);assert(h.h1Size>=22&&h.h1Size<=27.5,"título um pouco menor que os 31px antigos: "+JSON.stringify(h));assert(Math.abs(h.h1Center-h.mid)<=2,JSON.stringify(h));assert(Math.abs(h.descCenter-h.mid)<=2,JSON.stringify(h));
  assert(h.gap>=0&&h.gap<=10,JSON.stringify(h));assert.equal(h.pBorder,'0px');assert.equal(h.pBg,'rgba(0, 0, 0, 0)');assert.equal(h.pPad,'0px');
  const s=await page.evaluate(()=>{const q=s=>document.querySelector(s),cs=(s,p)=>getComputedStyle(q(s),p);const item=q('.nvu-opg-shortcut');
   return {body:getComputedStyle(document.body).backgroundColor,surface:cs('.nvu-driver-surface').backgroundColor,surfaceImage:cs('.nvu-driver-surface').backgroundImage,dock:cs('.nvu-driver-dock').backgroundColor,dockClip:cs('.nvu-driver-dock').clipPath,dockActive:cs('.nvu-driver-dock-item[aria-current="page"]','::before').clipPath,card:getComputedStyle(item,'::before').backgroundImage,edge:getComputedStyle(q('.nvu-opg-shortcut-accent')).backgroundColor,
    go:getComputedStyle(q('.nvu-opg-current-go')).borderTopColor,status:cs('.nvu-driver-idle-workspace > .nvu-driver-status-row').backgroundColor,plate:cs('.nvu-operation-identity').clipPath,
    wordmark:cs('.nvu-wordmark').fontFamily,wordmarkFill:cs('.nvu-wordmark').webkitTextFillColor,h1Fill:cs('.nvu-idle-heading h1').backgroundImage};});
  assert.equal(s.body,'rgb(244, 244, 244)',JSON.stringify(s));assert.equal(s.surface,'rgb(242, 244, 244)',JSON.stringify(s));assert.match(s.surfaceImage,/radial-gradient/,'O fundo claro recebe iluminação suave sem alterar a moldura do app');assert.equal(s.dock,'rgb(255, 255, 255)',JSON.stringify(s));assert.match(s.dockClip,/^polygon\(/,'Barra de navegação chanfrada (1.0.676): '+JSON.stringify(s));assert.match(s.dockActive,/^polygon\(/,'Aba ativa em placa inclinada: '+JSON.stringify(s));
  assert.match(s.card,/rgb\(255, 255, 255\)/,JSON.stringify(s));assert.match(s.edge,/rgb\(15, 118, 128\)/,JSON.stringify(s));assert.equal(s.go,'rgb(15, 118, 128)');assert.equal(s.status,'rgb(255, 255, 255)');
  assert.match(s.plate,/^polygon/);assert.match(s.wordmark,/Saira NVU/);assert.notEqual(s.wordmarkFill,'rgba(0, 0, 0, 0)','No claro a marca mantém a cor do cabeçalho (branca sobre a foto)');
  assert.match(s.h1Fill,/rgb\(42, 45, 48\)/);
  const g=await gridState();gridShape(g);assert(g.shortcuts.bottom<=g.dockTop-8,JSON.stringify(g));assert(g.page<=2,JSON.stringify(g));
  await page.screenshot({path:path.join(output,'motorista-claro.png')});
 });
 await check('Telas baixas: a página volta a rolar; A3 em paisagem com duas colunas e retorno ao retrato',async()=>{
  await setTheme('dark');
  await page.setViewportSize({width:360,height:600});await page.waitForTimeout(120);await tick();await waitOperationalEntrance();
  // Tela baixa demais: os cartões ficam no tamanho mínimo e a página rola normalmente (nada rola por dentro).
  let g=await gridState();gridShape(g);assert(g.page>0,JSON.stringify(g));
  await checkHorizontal(page, true);
  await page.screenshot({path:path.join(output,'motorista-escuro-915x412.png')});
  await page.setViewportSize({width:360,height:780});await page.waitForTimeout(120);await tick();await waitOperationalEntrance();
  g=await gridState();gridShape(g);assert(g.shortcuts.bottom<=g.dockTop-8,JSON.stringify(g));assert(g.page<=2,JSON.stringify(g));
  await page.screenshot({path:path.join(output,'motorista-escuro-360.png')});
  for(const [width,height] of [[393,852],[360,800],[432,960],[360,640]]){
   await page.setViewportSize({width,height});await page.waitForTimeout(100);await tick();await waitOperationalEntrance();
   const responsive=await gridState();gridShape(responsive);
   await page.screenshot({path:path.join(output,'motorista-'+width+'x'+height+'.png')});
  }
  await page.setViewportSize({width:412,height:916});await page.waitForTimeout(120);await tick();
 });
 await check('Páginas reais B2P e Carteira, Arena e menu empresa respeitam a área útil',async()=>{
  await page.setViewportSize({width:915,height:412});
  for(const path of ['/admin/parcerias','/admin/recompensas','/driver/arena-review']){
   await go(path);await page.waitForTimeout(200);await tick();
   if(path.includes('arena'))await page.locator('.arena-main').waitFor();
   else await page.locator('.nvu-b2p').waitFor();
   for(const insets of [{top:24,bottom:24,left:28,right:0},{top:24,bottom:24,left:0,right:28}]){
    await page.evaluate(v=>{for(const k of ['top','bottom','left','right'])document.documentElement.style.setProperty('--nvu-safe-'+k,v[k]+'px');},insets);await tick();
    const geo=await page.evaluate(()=>{const b=s=>document.querySelector(s).getBoundingClientRect();const rail=[...document.querySelectorAll('.nvu-workspace-dock-region')].filter(n=>n.getClientRects().length);const main=b('.arena-main,.nvu-b2p');return {rails:rail.length,right:main.right,rail:rail[0].querySelector("nav").getBoundingClientRect().left,header:b('.nvu-admin-header,.nvu-native-header').top,overflow:document.documentElement.scrollWidth-innerWidth};});
    assert.equal(geo.rails,1,JSON.stringify({path,geo}));assert(geo.right<=geo.rail-4&&geo.header>=insets.top&&geo.overflow<=1,JSON.stringify({path,geo}));
   }
   await page.screenshot({path:output+'/review-'+path.split('/').at(-1)+'.png'});
  }
  await go('/admin/parcerias');await page.locator('.nvu-b2p').waitFor();await page.locator('.nvu-admin-menu-button').click();
  const drawer=page.locator('#nvu-admin-floating-menu');await drawer.locator('.a3-close').waitFor();
  assert(await drawer.evaluate(n=>n.scrollWidth<=n.clientWidth+1&&getComputedStyle(n).display==='flex'));
  await drawer.getByRole('button',{name:'Sair',exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:output+'/review-company-menu.png'});
  await drawer.locator('.a3-close').click();
  await page.evaluate(()=>{for(const k of ['top','bottom','left','right'])document.documentElement.style.removeProperty('--nvu-safe-'+k);});
 });
 await setTheme('dark');await page.setViewportSize({width:412,height:916});await openDashboard();
 await check('Sem trabalho atual: a opção fica desativada e sem destaque',async()=>{
  await page.evaluate(()=>window.__scenario({jobState:'none'}));await tick();await page.waitForTimeout(300);await tick();
  const s=await page.locator('.nvu-opg-current').evaluate(n=>({disabled:n.disabled,edge:getComputedStyle(n).backgroundColor,go:getComputedStyle(n.querySelector('.nvu-opg-current-go')).borderTopColor,text:n.textContent}));
  assert.equal(s.disabled,true);assert.equal(s.edge,'rgba(255, 255, 255, 0.15)',JSON.stringify(s));assert.equal(s.go,'rgba(255, 255, 255, 0.15)');assert.match(s.text,/Nenhum em andamento/);
  await page.screenshot({path:path.join(output,'motorista-escuro-sem-trabalho.png')});
 });
 await check('Sem trabalho atual no claro: desativada, borda fina e sem destaque',async()=>{
  await setTheme('light');
  const s=await page.locator('.nvu-opg-current').evaluate(n=>({disabled:n.disabled,edge:getComputedStyle(n).backgroundColor,fill:getComputedStyle(n,'::before').backgroundImage}));
  assert.equal(s.disabled,true);assert.equal(s.edge,'rgba(23, 23, 23, 0.14)',JSON.stringify(s));assert.match(s.fill,/rgb\(255, 255, 255\)/);
  await page.screenshot({path:path.join(output,'motorista-claro-sem-trabalho.png')});
 });
 await check('Capa grande em alta resolução, troca de revisão e leitura offline sem miniatura',async()=>{
  const samples=[], payloads=[];
  for(const width of [1600,1440]){
   const base64=await page.evaluate(w=>{
    const c=document.createElement('canvas');c.width=w;c.height=1200;
    const g=c.getContext('2d');g.fillStyle='#191b1c';g.fillRect(0,0,w,c.height);
    g.fillStyle='#4adfd4';for(let i=0;i<w;i+=4)g.fillRect(i,0,1,c.height);
    g.fillStyle='white';for(let y=0;y<c.height;y+=7)g.fillRect(0,y,w,1);
    return c.toDataURL('image/png').split(',')[1];
   },width);
   payloads.push(Buffer.from(base64,'base64'));
  }
  let blocked=false;
  await page.route('https://cover-qa.test/full-detail-*.png',async route=>{
   if(blocked)return route.abort();
   const id=Number(route.request().url().match(/full-detail-([01])/)[1]);
   return route.fulfill({body:payloads[id],contentType:'image/png',headers:{'access-control-allow-origin':'*','cache-control':'no-store'}});
  });
  const testLoad=async (stage,revision,offline)=>{
   blocked=offline;
   await page.evaluate(({revision,offline})=>{
    localStorage.setItem('qa-driver-photo','https://cover-qa.test/full-detail-'+revision+'.png');
    localStorage.setItem('qa-offline',String(offline));
   },{revision,offline});
   await page.goto(origin+'/driver/profile',{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>typeof window.__go==='function');
   await openDashboard();
   const selector='img[data-driver-cover="original"]';
   await page.waitForFunction(sel=>[...document.querySelectorAll(sel)].some(i=>i.getClientRects().length && i.complete && i.naturalWidth>0 && i.currentSrc.startsWith('blob:')),selector);
   const info=await page.locator(selector+':visible').first().evaluate(async i=>{
    await i.decode();
    const r=i.getBoundingClientRect(), f=i.closest('[data-nvu-profile-banner]').getBoundingClientRect();
    const bytes=await (await fetch(i.currentSrc)).arrayBuffer();
    return {width:i.naturalWidth,height:i.naturalHeight,source:new URL(i.currentSrc).protocol,bytes:bytes.byteLength,
     hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))),
     css:[r.width,r.height],dpr:devicePixelRatio,edges:[r.left-f.left,r.right-f.right,r.top-f.top,r.bottom-f.bottom],
     ratio:Math.max(r.width/i.naturalWidth,r.height/i.naturalHeight)*devicePixelRatio};
   });
   const hash=(await import('node:crypto')).createHash('sha256').update(payloads[revision]).digest();
   samples.push({stage,revision,offline,...info,hash:Buffer.from(info.hash).toString('hex')});
   await fs.writeFile(path.join(output,'cover-detail.json'),JSON.stringify(samples,null,2));
   assert.deepEqual(info.hash,[...hash],'arquivo original preservado');
   assert.equal(info.width,[1600,1440][revision]);assert.equal(info.height,1200);
   assert(info.edges.every(v=>Math.abs(v)<=1) && info.ratio<=1,JSON.stringify(info));
  };
  await page.setViewportSize({width:412,height:916});
  await testLoad('inicial',0,false);
  await testLoad('reabertura sem rede para a foto',0,true);
  await testLoad('nova imagem',1,false);
  await page.evaluate(()=>{localStorage.removeItem('qa-driver-photo');localStorage.removeItem('qa-offline');});
 });
 assert.deepEqual(errors,[],'Browser exceptions');assert.deepEqual(outbound,[],'Unexpected external access');
 await fs.mkdir('reports',{recursive:true});await fs.writeFile('reports/rota-675-driver-ui.json',JSON.stringify({suite:'rota-675-driver-ui',results},null,2));
 console.log('ROTA_675_DRIVER_UI_PASS '+results.length+' checks');
}catch(error){console.error('BROWSER_ERRORS',errors);console.error('CURRENT_ROUTE',await page.evaluate(()=>window.__route));await page.screenshot({path:path.join(output,'failure.png'),fullPage:true});throw error;}
finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
