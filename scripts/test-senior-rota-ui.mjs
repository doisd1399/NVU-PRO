// Painel Sênior no visual Rota (1.0.672): página real (AdminLayout + SeniorPanel) com Firebase e serviços substituídos por registros locais.
// Confere cabeçalho, resumo, busca, lista de solicitações, empresas ativas e a análise de cadastro nos temas claro e escuro, sem rolagem lateral.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
const root=process.cwd(), output=path.resolve(process.env.NVU_SENIOR_ROTA_QA_DIR||'verification/senior-rota');
await fs.mkdir(output,{recursive:true});
let playwright;try{playwright=await import('playwright');}catch{playwright=await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES,'playwright/index.mjs')).href);}
const avatar='data:image/png;base64,'+(await fs.readFile('scripts/fixtures/central-management/avatar.png')).toString('base64');
const assets=await fs.readdir('dist/assets');
const css=(await Promise.all(assets.filter(name=>/^(vendor|index|SeniorPanel)-.*\.css$/.test(name)).map(name=>fs.readFile('dist/assets/'+name,'utf8')))).join('\n');
assert(css.includes('.nvu-senior-review'));
const fixtures=`
import React from 'react';
const noop=()=>{},load=async()=>{},empty=[];
const avatar=${JSON.stringify(avatar)};
const simulators=[{id:'gto',name:'GTO'},{id:'wtds',name:'WTDS'},{id:'wbds',name:'WBDS'},{id:'toe3',name:'TOE 3'}];
const companies=[{id:'cocal',companyName:'COCAL TRANSPORTE',simulatorId:'wtds'},{id:'dc',companyName:'DC Transportes',simulatorId:'toe3'},{id:'matecom',companyName:'MATECOM',simulatorId:'gto'}].map(c=>({...c,status:'active',ownerId:c.id+'-owner',userId:c.id+'-owner',ownerName:'Responsável QA',logoUrl:avatar,logoURL:avatar,companyLogoURL:avatar,cnpj:'00.000.000/0001-00',email:c.id+'@example.test'}));
const users=companies.map(c=>({id:c.ownerId,name:'Responsável QA',email:c.email,status:'active',photoURL:avatar,profilePhotoURL:avatar}));
const members=companies.map(c=>({id:c.id+'-member',userId:c.ownerId,companyId:c.id,name:'Responsável QA',roles:['admin','driver'],status:'active'}));
const registrations=[{id:'reg1',companyName:'Doce Coroa Transportes',ownerName:'Gabriel Moreira',simulatorId:'gto',simulatorName:'GTO',createdAt:'2026-10-21T23:48:00Z'},{id:'reg2',companyName:'Tr império',ownerName:'Guilherme Espedito',simulatorId:'wtds',simulatorName:'WTDS',createdAt:{seconds:1792615980}},{id:'reg3',companyName:'Super Útil',ownerName:'Luís Carlos Costa',simulatorId:'wbds',simulatorName:'WBDS',createdAt:'2026-10-12T18:29:54Z'},{id:'reg4',companyName:'Weslley Fabiano',ownerName:'Weslley Fabiano',simulatorId:'gto',simulatorName:'GTO',createdAt:'2026-10-11T18:00:00Z'}].map(r=>({...r,status:'pending',type:'company_registration',companyLogoURL:avatar,ownerPhotoUrl:avatar,email:'qa@example.test',whatsapp:'00000000000',cnpj:'00.000.000/0001-00'}));
const currentUser={id:'senior-qa',name:'Senior QA',photoURL:avatar,profilePhotoURL:avatar,companyId:'own'};
window.__metricsCalls=Number(sessionStorage.getItem('__metricsCalls')||0);window.__tripCount=Number(sessionStorage.getItem('__tripCount')||228);window.__primed=[];window.__roles=[];
export function useSessionStore(){return {currentUser,setIsSeniorAuthenticated:noop,switchRole:async(...args)=>window.__roles.push(args),setSeniorCompanyId:id=>window.__seniorCompanyId=id,activeRole:'admin',logOutApp:load};}
export function useCompanyStore(){return {companies,allCompanies:companies,memberships:[],activeCompanyId:'own',setActiveCompanyId:id=>window.__companyId=id,primeCompanyProfile:company=>window.__primed.push(company.id),removeDriverFromFleet:load};}
export function useOperationalStore(){return {simulators,users,contracts:empty,jobs:empty,vehicles:empty,trailers:empty};}
export function useActivityStore(){return {jobDemands:empty};}
export function useNotificationStore(){return {notifications:empty,markNotificationAsRead:load};}
export const getFunctions=()=>({}),getDocsFromServer=async ref=>getDocs(ref),deleteCompanyCanonical=load,listSeniorSuspendedMembersFixture=null;
export const auth={currentUser:{uid:'senior-qa',getIdTokenResult:async()=>({claims:{senior:true}}),getIdToken:async()=>'fixture-token'}},db={},functions={},storage={};
export function httpsCallable(_functions,name){return async()=>{
 if(name==='getSeniorMonthlyMetrics'){
 window.__metricsCalls++;sessionStorage.setItem('__metricsCalls',String(window.__metricsCalls));
 if(window.__metricsFail)throw Error('Fixture network unavailable');
 if(window.__metricsHold)await new Promise(resolve=>window.__metricsRelease=resolve);
 return {data:{success:true,periodKey:'mes_2026-10',periodTimeZone:'America/Sao_Paulo',periodPolicy:'SAO_PAULO_CALENDAR',companies:companies.map(c=>({companyId:c.id,tripCount:c.id==='matecom'?window.__tripCount:c.id==='cocal'?1:0,earnings:c.id==='matecom'?5442683:0}))}};
 }return {data:{activeCompanies:13,success:true}};
};}
export function collection(_db,name){return {name};}export function doc(_db,name,id){return {name,id};}export function query(ref,...constraints){return {...ref,constraints};}
export const where=(...args)=>args,orderBy=(...args)=>args,limit=(...args)=>args,startAfter=(...args)=>args,documentId=()=>'id';
const snapshot=values=>({metadata:{fromCache:!navigator.onLine},docs:values.map(value=>({id:value.id,data:()=>value,exists:()=>true}))});
export async function getDocs(ref){if(ref.name==='frotas'&&window.__catalogEmptyCache)return {metadata:{fromCache:true},docs:[]};return snapshot(ref.name==='frotas'?companies:ref.name==='companyMembers'?members:ref.name==='users'?users:[]);}
export async function getDoc(ref){return {id:ref.id,exists:()=>false,data:()=>null};}export const getDocFromServer=getDoc;
export async function getCountFromServer(){return {data:()=>({count:13})};}
export function onSnapshot(ref,...args){const next=typeof args[0]==='function'?args[0]:args[1];let active=true;queueMicrotask(()=>{if(active)next(ref.name==='recruitment_applications'?snapshot(registrations):{exists:()=>true,data:()=>({})});});return()=>active=false;}
export const updateDoc=load,deleteDoc=load,setDoc=load,serverTimestamp=noop,deleteField=noop;
export const writeBatch=()=>({set:noop,update:noop,delete:noop,commit:load}),runTransaction=load;
export class Timestamp{static fromDate(d){return {toDate:()=>d,seconds:d.getTime()/1000};}}
export const syncSingleSimulatorMember=load,removeSimulatorMember=load,createNotification=load,authenticateSeniorAccess=load,listSeniorSuspendedMembers=async()=>[];
export const preloadRoute=load,preloadWorkspacePage=load,preloadFleetPanel=load,warmRegisteredRankingPhotos=load,waitForRankingWarmup=load,beginRankingWarmupSession=noop;
export function useProfileCover(){return {src:"",pending:false,failed:false,retry:()=>{}};}
export function usePersistentRankingImage(src){return {src,onLoad:noop,onError:noop};}
export function onCanonicalTripUpdated(handler){const listener=event=>handler(event.detail);window.addEventListener('nvu:canonical-trip-updated',listener);return()=>window.removeEventListener('nvu:canonical-trip-updated',listener);}
export function StableImage({src,alt,...props}){return <img src={src||avatar} alt={alt||''} className={props.className}/>;}
export function CompactProfileEditorModal(){return null;}export function GlobalMenu(){return null;}export function NotificationCenter(){return null;}
export function SimulatorManagerModal(){return null;}export function SimpleCityManagerModal(){return null;}export function CreateNewsModal(){return null;}export function SeniorMemberActions(){return null;}export function SuspendedMembersModal(){return null;}export function WorkModeAvailabilityModal(){return null;}
export default function Secondary(){return null;}
`;
const adapters=new Set(['AppContext.tsx','CompanyContext.tsx','NotificationsContext.tsx','firebase.ts','syncSimulatorMembers.ts','notificationService.ts','seniorAccessService.ts','seniorAccountAdministrationService.ts','SimulatorManagerModal.tsx','SimpleCityManagerModal.tsx','CreateNewsModal.tsx','SeniorMemberActions.tsx','SuspendedMembersModal.tsx','WorkModeAvailabilityModal.tsx','CompactProfileEditorModal.tsx','GlobalMenu.tsx','NotificationCenter.tsx','StableImage.tsx','routePreload.ts','rankingPhotoWarmup.ts','usePersistentRankingImage.ts','useProfileCover.ts','CanonicalTripUpdateEvent.ts']);
const bundle=await build({stdin:{resolveDir:root,sourcefile:'senior-ui-qa.tsx',loader:'tsx',contents:`
import React from 'react';import {createRoot} from 'react-dom/client';import {BrowserRouter,Routes,Route,useLocation,useNavigate} from 'react-router-dom';
import AdminLayout from './src/layouts/AdminLayout';import SeniorPanel from './src/pages/admin/SeniorPanel';import {handleSafeAppBack} from './src/lib/safeBackNavigation';import {beginAuthTeardown} from './src/lib/authLifecycle';
if(!history.state?.usr)history.replaceState({idx:0,usr:{activeTab:'requests'}},'','/admin/senior');
function Probe(){const location=useLocation(),navigate=useNavigate();window.__route={pathname:location.pathname,state:location.state};window.__go=navigate;window.__nativeBack=()=>handleSafeAppBack({exitApp:()=>window.__exited=true});window.__authTeardown=beginAuthTeardown;return null;}
createRoot(document.getElementById('root')).render(<BrowserRouter><Probe/><Routes><Route path='/admin' element={<AdminLayout/>}><Route path='senior' element={<SeniorPanel/>}/><Route path='fleet' element={<div data-testid='central-destination'>Central de gestão</div>}/></Route></Routes></BrowserRouter>);
`},bundle:true,write:false,outfile:path.join(output,'fixture.js'),format:'iife',platform:'browser',jsx:'automatic',loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"test"','import.meta.env.BASE_URL':'"/"','import.meta.env.PROD':'false'},plugins:[{name:'senior-remote-adapters',setup(plugin){
plugin.onResolve({filter:/^senior-fixtures$/},()=>({path:'fixtures',namespace:'senior-fixture'}));
plugin.onLoad({filter:/.*/,namespace:'senior-fixture'},()=>({contents:fixtures,resolveDir:root,loader:'tsx'}));
plugin.onResolve({filter:/^firebase\/(firestore|functions)$/},()=>({path:'fixtures',namespace:'senior-fixture'}));
plugin.onLoad({filter:/src\/.*\.tsx?$/},args=>adapters.has(path.basename(args.path))?{contents:'export * from "senior-fixtures";export {default} from "senior-fixtures";',resolveDir:root,loader:'tsx'}:undefined);
}}]});
const js=bundle.outputFiles.find(file=>file.path.endsWith('.js')).text;
const html=`<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>${css}</style></head><body><div id='root'></div><script>${js.replace(/<\/script/gi,'<\\/script')}</script></body></html>`;
const server=http.createServer(async(req,res)=>{if(req.url.endsWith('.woff2')){const file=new URL(req.url,'http://localhost').pathname;res.setHeader('content-type','font/woff2');try{res.end(await fs.readFile(path.join(root,'public',file)));}catch{try{res.end(await fs.readFile(path.join(root,'dist',file)));}catch{res.statusCode=404;res.end();}}return;}res.setHeader('content-type','text/html');res.end(html);});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/admin/senior';
const browser=await playwright.chromium.launch({headless:true,...(process.env.NVU_CHROMIUM_EXECUTABLE?{executablePath:process.env.NVU_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
const context=await browser.newContext({viewport:{width:390,height:867},deviceScaleFactor:1,isMobile:true,hasTouch:true,timezoneId:'America/Sao_Paulo'});
const errors=[],outbound=[],results=[];
await context.addInitScript(()=>{
 const RealDate=Date;window.__now=new RealDate('2026-10-22T00:00:00Z').getTime();
 window.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[window.__now]));}static now(){return window.__now;}};
 Object.defineProperty(navigator,'onLine',{get:()=>sessionStorage.getItem('__offline')!=='true',configurable:true});
});
await context.route('**/*',route=>{if(new URL(route.request().url()).hostname!=='127.0.0.1'){outbound.push(route.request().url());return route.abort();}return route.continue();});
const page=await context.newPage();page.on('pageerror',error=>errors.push(String(error)));
const check=async(name,fn)=>{await fn();results.push(name);console.log('PASS',name);};
const requests=()=>page.getByRole('button',{name:/Pendentes/});
const approved=()=>page.getByRole('button',{name:/Empresas ativas/});
const openFirst=()=>page.getByRole('button',{name:'Analisar cadastro de Doce Coroa Transportes'}).click();
const review=()=>page.getByRole('dialog',{name:'Análise de cadastro'});
const matecom=()=>page.locator('article').filter({has:page.getByText('MATECOM',{exact:true})});
const waitForCount=async count=>{await page.waitForFunction(n=>{const row=[...document.querySelectorAll('article')].find(row=>row.textContent.includes('MATECOM'));return row?.textContent.includes(String(n));},count);};
try{
 await page.goto(url);await page.locator('.nvu-senior-registration-row').first().waitFor();
 await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(300);
 const setTheme=async theme=>{await page.evaluate(theme=>{document.documentElement.classList.toggle('dark',theme==='dark');document.documentElement.style.setProperty('--nvu-safe-top','24px');},theme);await page.waitForTimeout(150);};
 const plain=locator=>locator.evaluate(root=>{const tag=document.createElement('style');tag.textContent='*{text-transform:none!important}';document.head.append(tag);const text=root.innerText;tag.remove();return text.replace(/\s+/g,' ').trim();});
 for(const theme of ['dark','light']){
  await check('Página principal no visual Rota ('+theme+'): cabeçalho, resumo, busca e solicitações',async()=>{
   await setTheme(theme);await page.evaluate(()=>scrollTo(0,0));
   const hero=page.locator('.nvu-senior-hero');
   assert.equal(await plain(hero.locator('.nvu-senior-kicker > span')),'Administração');
   assert.equal(await hero.locator('h1').textContent(),'Painel Sênior');assert.equal(await hero.locator('p').textContent(),'Empresas parceiras, moderação e Arena NVU.');
   assert.equal(await page.getByText('Gestão suprema de empresas parceiras').count(),0,'subtítulo antigo saiu');
   const look=await page.evaluate(()=>{const css=(el,pseudo)=>getComputedStyle(el,pseudo),h1=document.querySelector('.nvu-senior-hero h1'),page=document.querySelector('.nvu-senior-page'),sel=document.querySelector('.nvu-senior-summary > button[aria-pressed="true"]'),other=document.querySelector('.nvu-senior-summary > button[aria-pressed="false"]'),row=document.querySelector('.nvu-senior-registration-row'),head=document.querySelector('.nvu-senior-list-heading'),pill=document.querySelector('.nvu-senior-registration-status'),foot=document.querySelector('.nvu-senior-registration-footer');
    return {pageVar:css(document.documentElement).getPropertyValue('--nvu-page').trim(),font:css(page).fontFamily,h1:[css(h1).fontFamily,css(h1).fontStyle,css(h1).textTransform,css(h1).backgroundClip||css(h1).webkitBackgroundClip],kicker:css(document.querySelector('.nvu-senior-kicker > span')).color,
     sel:[css(sel).backgroundImage,css(sel).borderTopColor],other:css(other).backgroundImage,num:css(sel.querySelector('strong')).fontFamily,row:[css(row).backgroundColor,css(row).getPropertyValue('corner-top-left-shape')],marker:css(head,'::before').backgroundColor,lane:css(head,'::after').backgroundImage,
     pill:[css(pill).clipPath,css(pill).textTransform,css(pill.querySelector('i')).backgroundColor],foot:css(foot).borderTopStyle,wide:document.documentElement.scrollWidth<=innerWidth+1};});
   assert.equal(look.pageVar,theme==='dark'?'#11191a':'#f3f7f6','paleta Rota aplicada ao app enquanto o painel está aberto');
   assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--nvu-page')),'','A página não deve sobrescrever a paleta global');
   assert.match(look.font,/Urbanist/);assert.match(look.h1[0],/Saira NVU/);assert.equal(look.h1[1],'italic');assert.equal(look.h1[2],'uppercase');assert.equal(look.h1[3],'text');
   assert.equal(look.kicker,theme==='dark'?'rgb(23, 196, 183)':'rgb(15, 118, 128)','ADMINISTRAÇÃO em verde-água');
   assert.match(look.sel[0],/linear-gradient/,'resumo selecionado com sublinhado verde-água');assert.match(look.other,/linear-gradient/,'cartão não selecionado também usa a superfície compartilhada');assert.match(look.num,/Saira NVU/);
   assert.equal(look.row[0],theme==='dark'?'rgb(23, 36, 37)':'rgb(255, 255, 255)');assert.match(look.row[1],/^(bevel|superellipse\(0\))$/,'solicitação em placa chanfrada');
   assert.equal(look.marker,theme==='dark'?'rgb(23, 196, 183)':'rgb(15, 118, 128)');assert.match(look.lane,/repeating-linear-gradient/,'faixa tracejada');
   assert.match(look.pill[0],/polygon/,'etiqueta em paralelogramo');assert.equal(look.pill[1],'uppercase');assert.equal(look.pill[2],theme==='dark'?'rgb(201, 206, 209)':'rgb(91, 97, 102)','pendente em prata');
   assert.equal(look.foot,'dashed');assert(look.wide,'sem rolagem lateral');
   assert.equal(await plain(page.locator('.nvu-senior-list-heading h2')),'Solicitações');assert.equal(await page.locator('.nvu-senior-list-heading em').textContent(),'4');
   assert.equal(await plain(page.locator('.nvu-senior-registration-status').first()),'Pendente');
   assert.equal(await plain(page.locator('.nvu-senior-registration-info small').first()),'Gabriel Moreira · GTO');
   await page.screenshot({path:path.join(output,'main-'+theme+'.png'),fullPage:true});
  });
  await check('Análise de cadastro no visual Rota ('+theme+')',async()=>{
   await page.getByRole('button',{name:'Analisar cadastro de Doce Coroa Transportes'}).click();const review=page.getByRole('dialog',{name:'Análise de cadastro'});await review.waitFor();await page.waitForTimeout(150);
   const look=await review.evaluate(root=>{const css=el=>getComputedStyle(el),h1=root.querySelector('.nvu-senior-review-intro h1'),ok=root.querySelector('.nvu-senior-review-approve');return {rota:root.classList.contains('nvu-rota'),bg:css(root).backgroundColor,h1:[h1.textContent,css(h1).fontFamily,css(h1).textTransform],ok:[css(ok).backgroundImage,css(ok).textTransform],wide:root.scrollWidth<=root.clientWidth+1};});
   assert.equal(look.rota,true);assert.equal(look.bg,theme==='dark'?'rgb(17, 25, 26)':'rgb(243, 247, 246)');assert.equal(look.h1[0],'Doce Coroa Transportes','título é o nome da empresa');assert.match(look.h1[1],/Saira NVU/);assert.equal(look.h1[2],'uppercase');
   assert.match(look.ok[0],/linear-gradient/,'Aprovar no botão principal');assert.equal(look.ok[1],'uppercase');assert(look.wide);
   await page.screenshot({path:path.join(output,'review-'+theme+'.png')});
   await page.getByRole('button',{name:'Voltar ao Painel Sênior'}).click();await review.waitFor({state:'detached'});
  });
  await check('Empresas ativas no visual Rota ('+theme+')',async()=>{
   await page.getByRole('button',{name:/Empresas ativas/}).click();await page.locator('.nvu-senior-company').first().waitFor();await page.waitForTimeout(200);
   const look=await page.evaluate(()=>{const css=el=>getComputedStyle(el),card=document.querySelector('.nvu-senior-company'),go=card.querySelector('.nvu-senior-company-go'),num=card.querySelector('.nvu-senior-company-num');return {card:[css(card).backgroundColor,css(card).getPropertyValue('corner-top-left-shape'),css(card).boxShadow],go:[css(go).backgroundImage,css(go).textTransform],num:css(num).fontFamily,wide:document.documentElement.scrollWidth<=innerWidth+1};});
   assert(theme==='dark'?/23,\s*36,\s*37/.test(look.card[0]):/255,\s*255,\s*255/.test(look.card[0]),'superfície da empresa segue a paleta: '+look.card[0]);assert.match(look.card[1],/^(bevel|superellipse\(0\))$/);assert.equal(look.card[2],'none');
   assert.match(look.go[0],/linear-gradient/);assert.equal(look.go[1],'uppercase');assert.match(look.num,/Saira NVU/);assert(look.wide);
   await page.screenshot({path:path.join(output,'companies-'+theme+'.png'),fullPage:true});
   await page.getByRole('button',{name:/Pendentes/}).click();await page.locator('.nvu-senior-registration-row').first().waitFor();
  });
 }
 await check('Ao sair do Painel Sênior a paleta do app volta ao normal',async()=>{
  await page.evaluate(()=>window.__go('/admin/fleet'));
  // O outlet mantém cópias inativas da rota para a navegação lateral.
  const central=page.locator('[data-testid="central-destination"]:visible');
  await central.waitFor();
  assert.equal(await central.count(),1,'Somente uma Central de gestão visível');
  assert.equal(await page.locator('.nvu-senior-page:visible').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--nvu-page')),'');await page.goBack();await page.locator('.nvu-senior-registration-row').first().waitFor();
 });
 assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
 console.log('SENIOR_ROTA_UI_PASS',results.length,'checks');
}catch(error){await page.screenshot({path:path.join(output,'failure.png'),fullPage:true}).catch(()=>{});console.error('PAGE_ERRORS',errors,'OUTBOUND',outbound);throw error;}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
