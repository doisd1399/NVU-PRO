// Menu flutuante no visual Rota (1.0.673): GlobalMenu real (motorista e empresa) no shell Android, nos temas claro e escuro.
// Confere painel grafite/claro neutro sem o tom azulado, títulos em Saira, rótulos com marcador teal, itens em placas, seleção teal,
// Sair em vermelho e o interruptor do tema, sem rolagem lateral. Usa o CSS de dist (rode `npx vite build` antes).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
const root=process.cwd(), output=path.resolve(process.env.NVU_MENU_ROTA_QA_DIR||'verification/menu-rota');
await fs.mkdir(output,{recursive:true});
let playwright;try{playwright=await import('playwright');}catch{playwright=await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES,'playwright/index.mjs')).href);}
const avatar='data:image/png;base64,'+(await fs.readFile('scripts/fixtures/central-management/avatar.png')).toString('base64');
const assets=await fs.readdir('dist/assets');
const sheets=await Promise.all(assets.filter(name=>name.endsWith('.css')).map(async name=>({name,text:await fs.readFile('dist/assets/'+name,'utf8')})));
// CSS do app (index/vendor) + os chunks com o menu (atalhos e o visual Rota do menu).
const css=sheets.filter(({name,text})=>/^(vendor|index)-/.test(name)||/nvu-menu-shortcut|nvu-profile-floating-menu/.test(text)).map(({text})=>text).join('\n');
assert(css.includes('data-nvu-unified-profile-menu'));
const fixtures=`
const noop=()=>{};
const voice={settings:{enabled:true}},run={active:true};
export const voiceAssistant={subscribe:()=>noop,getSnapshot:()=>voice,updateSettings:noop};
export const assistantRuntime={subscribe:()=>noop,getSnapshot:()=>run,situation:()=>({cards:[{severity:2},{severity:3}]})};
export function useChatInbox(){return {unread:0,threads:[]};}
export const auth={currentUser:{uid:'menu-qa'}},db={},functions={},storage={};
export function StableImage({src,alt,wrapperClassName,className}){return <span className={wrapperClassName} style={{display:'inline-block',overflow:'hidden'}}><img src={src} alt={alt||''} className={className} style={{width:'100%',height:'100%'}}/></span>;}
export const preloadRoute=async()=>{};
export const preloadWorkspacePage=async()=>{};
`;
const adapters=new Set(['voiceAssistant.ts','runtime.ts','useChatInbox.ts','firebase.ts','StableImage.tsx','routePreload.ts']);
const bundle=await build({stdin:{resolveDir:root,sourcefile:'menu-ui-qa.tsx',loader:'tsx',contents:`
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {BrowserRouter} from 'react-router-dom';
import {Building2,ClipboardList,Gauge,Route as RouteIcon,BookOpen,Trophy,Truck} from 'lucide-react';
import {GlobalMenu} from './src/components/GlobalMenu';
const avatar=${JSON.stringify(avatar)};
function Shell(){
 const params=new URLSearchParams(location.search),profile=params.get('profile')||'driver';
 const [open,setOpen]=useState(true),[account,setAccount]=useState(params.get('account')==='1'),[sw,setSw]=useState(false);
 const [theme,setTheme]=useState(document.documentElement.classList.contains('dark')?'dark':'light');
 window.__setOpen=setOpen;window.__setTheme=t=>{document.documentElement.classList.toggle('dark',t==='dark');setTheme(t);};
 const driverItems=[{label:'Painel',path:'/driver',exact:true,icon:Gauge},{label:'Minhas viagens',path:'/driver/trips',icon:RouteIcon},{label:'Arena NVU',path:'/driver/arena',icon:Trophy},{label:'Manual',path:'/driver/manual',icon:BookOpen}];
 const companyGroups=[{items:[{label:'Estrutura da Frota',path:'/admin/fleet',icon:Truck},{label:'Manual',path:'/admin/manual',icon:BookOpen}]}];
 return <div className='nvu-native-android nvu-native-driver-shell' style={{minHeight:'100vh','--nvu-native-header-height':'64px'}}>
  <header style={{height:64,display:'flex',alignItems:'center',padding:'0 18px',fontWeight:800,background:'var(--nvu-page)',color:'var(--nvu-text)'}}>NVU</header>
  <main style={{padding:18,color:'var(--nvu-text)',background:'var(--nvu-page)',minHeight:'calc(100vh - 64px)'}}><h1 style={{fontSize:40,fontWeight:800}}>Página</h1><p>Conteúdo por trás do menu.</p></main>
  <GlobalMenu profile={profile} open={open} onClose={()=>setOpen(false)} nativeAndroid currentUserName='David Canto' profilePhotoUrl={avatar}
   roleLabel={profile==='company'?'Administrador':'Motorista'} activeRole={profile==='company'?'admin':'driver'} canSwitchRole onSwitchRole={noop=>{}}
   isProfileMenuOpen={account} onToggleProfile={()=>setAccount(v=>!v)} showCompanySwitch={sw} onShowCompanySwitch={setSw}
   availableCompanies={[{companyId:'dc',companyName:'DC Turismo',roles:['admin']},{companyId:'mt',companyName:'MATECOM',roles:['driver']}]} activeCompanyId='dc' onCompanySwitch={()=>{}}
   onProfileEdit={()=>{}} theme={theme} onToggleTheme={()=>window.__setTheme(theme==='dark'?'light':'dark')} onLogout={()=>{}}
   driverItems={profile==='driver'?driverItems:[]} companyGroups={profile==='company'?companyGroups:[]} hasSeniorPanelAccess={profile==='company'} onSeniorPanel={()=>{}}/>
 </div>;
}
document.documentElement.classList.toggle('dark',new URLSearchParams(location.search).get('theme')==='dark');
createRoot(document.getElementById('root')).render(<BrowserRouter><Shell/></BrowserRouter>);
`},bundle:true,write:false,outfile:path.join(output,'fixture.js'),format:'iife',platform:'browser',jsx:'automatic',loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"test"','import.meta.env.BASE_URL':'"/"','import.meta.env.PROD':'false','import.meta.env.DEV':'false'},plugins:[{name:'menu-adapters',setup(plugin){
plugin.onResolve({filter:/^menu-fixtures$/},()=>({path:'fixtures',namespace:'menu-fixture'}));
plugin.onLoad({filter:/.*/,namespace:'menu-fixture'},()=>({contents:fixtures,resolveDir:root,loader:'tsx'}));
plugin.onLoad({filter:/src\/.*\.tsx?$/},args=>adapters.has(path.basename(args.path))?{contents:'export * from "menu-fixtures";',resolveDir:root,loader:'tsx'}:undefined);
}}]});
const js=bundle.outputFiles.find(file=>file.path.endsWith('.js')).text;
const html=`<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>${css}</style></head><body><div id='root'></div><script>${js.replace(/<\/script/gi,'<\\/script')}</script></body></html>`;
const server=http.createServer(async(req,res)=>{if(req.url.split('?')[0].endsWith('.woff2')){const file=new URL(req.url,'http://localhost').pathname;res.setHeader('content-type','font/woff2');try{res.end(await fs.readFile(path.join(root,'public',file)));}catch{try{res.end(await fs.readFile(path.join(root,'dist',file)));}catch{res.statusCode=404;res.end();}}return;}res.setHeader('content-type','text/html');res.end(html);});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port+'/driver';
const browser=await playwright.chromium.launch({headless:true,...(process.env.NVU_CHROMIUM_EXECUTABLE?{executablePath:process.env.NVU_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
/** Largura do celular (NVU_MENU_ROTA_WIDTH muda: 320, 360, 412…). */
const VIEW_W=Number(process.env.NVU_MENU_ROTA_WIDTH)||390;
const errors=[],outbound=[],results=[];
const check=async(name,fn)=>{await fn();results.push(name);console.log('PASS',name);};
const rgb=value=>(value.match(/[\d.]+/g)||[]).slice(0,3).map(Number);
/** Azulado = canal azul bem acima do vermelho (a paleta antiga era #24343f / #1a252d). */
const bluish=value=>{const [r,g,b]=rgb(value);return b-r>14;};
async function open(profile,theme,{account=false}={}){
 const context=await browser.newContext({viewport:{width:VIEW_W,height:867},deviceScaleFactor:2,isMobile:true,hasTouch:true});
 await context.route('**/*',route=>{if(new URL(route.request().url()).hostname!=='127.0.0.1'){outbound.push(route.request().url());return route.abort();}return route.continue();});
 const page=await context.newPage();page.on('pageerror',error=>errors.push(String(error)));
 await page.goto(`${base}?profile=${profile}&theme=${theme}${account?'&account=1':''}`);
 await page.locator('[data-nvu-unified-profile-menu][data-nvu-menu-open="true"]').waitFor();
 await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(250);
 return {page,context};
}
const probe=page=>page.evaluate(()=>{
 const menu=document.querySelector('[data-nvu-unified-profile-menu]'),cs=(el,pseudo)=>el?getComputedStyle(el,pseudo):null;
 const q=sel=>menu.querySelector(sel),label=q('.nvu-profile-menu-section-label'),item=q('.nvu-profile-menu-item,.nvu-profile-menu-action'),selected=q('.nvu-profile-menu-action.is-selected');
 const logout=q('.nvu-profile-logout-button'),shortcut=q('.nvu-menu-shortcut'),title=q('.nvu-profile-menu-title'),desc=q('.nvu-profile-menu-description'),intro=q('.nvu-profile-menu-intro-icon'),sw=q('.nvu-profile-menu-theme-switch'),account=q('.nvu-profile-menu-account-trigger');
 const lines=el=>{const r=document.createRange();r.selectNodeContents(el);return new Set([...r.getClientRects()].map(b=>Math.round(b.top))).size;};
 const shape=el=>{const s=cs(el);return s.getPropertyValue('corner-top-left-shape')||s.getPropertyValue('corner-shape');};
 return {
  menuBg:cs(menu).backgroundColor,menuImage:cs(menu).backgroundImage,menuFont:cs(menu).fontFamily,menuShape:shape(menu),overflowX:document.documentElement.scrollWidth,
  titleFont:cs(title).fontFamily,titleStyle:cs(title).fontStyle,titleTransform:cs(title).textTransform,titleColor:cs(title).color,
  eyebrows:menu.querySelectorAll('.nvu-profile-menu-eyebrow,.nvu-admin-menu-eyebrow').length,introTexts:[...q('.nvu-profile-menu-intro-copy').children].map(n=>n.tagName),
  titleLines:lines(title),descLines:lines(desc),titleFits:title.scrollWidth<=title.clientWidth+1,descFits:desc.scrollWidth<=desc.clientWidth+1,titleSize:parseFloat(cs(title).fontSize),descSize:parseFloat(cs(desc).fontSize),
  introBg:cs(intro).backgroundColor,introColor:cs(intro).color,introShape:shape(intro),
  accountBg:cs(account).backgroundColor,accountImage:cs(account).backgroundImage,accountShape:shape(account),
  labelMarker:cs(label,'::before').backgroundColor,labelMarkerW:cs(label,'::before').width,labelLane:cs(label,'::after').backgroundImage,labelFont:cs(label).fontFamily,
  itemBg:item&&cs(item).backgroundColor,itemBorder:item&&cs(item).borderTopColor,itemShape:item&&shape(item),itemColor:item&&cs(item).color,
  selectedBorder:selected&&cs(selected).borderTopColor,selectedColor:selected&&cs(selected).color,
  logoutColor:cs(logout).color,logoutBorder:cs(logout).borderTopColor,logoutShape:shape(logout),
  shortcutBg:shortcut&&cs(shortcut).backgroundColor,shortcutShape:shortcut&&shape(shortcut),shortcutIconColor:shortcut&&cs(shortcut.querySelector('.nvu-menu-shortcut-icon')).color,
  switchBg:cs(sw).backgroundColor,overlayBg:cs(document.querySelector('[data-nvu-menu-overlay]')).backgroundColor,
 };
});
const ACC={dark:[23,196,183],light:[15,118,128]},BAD={dark:[255,122,115],light:[192,57,43]};
const same=(value,target)=>{const c=rgb(value);return c.length===3&&c.every((v,i)=>Math.abs(v-target[i])<=2);};
const bevel=/^(bevel|superellipse\(0\))$/;
try{
 for(const theme of ['dark','light']){
  for(const [profile,account] of [['driver',false],['driver',true],['company',false]]){
   const name=`${profile}${account?'-conta':''}-${theme}`;
   await check(`Menu ${name}: cores e elementos do tema Rota`,async()=>{
    const {page,context}=await open(profile,theme,{account});
    const s=await probe(page);
    await page.screenshot({path:path.join(output,`menu-${name}.png`)});
    if(process.env.NVU_MENU_ROTA_BASELINE){console.log(JSON.stringify(s));await context.close();return;}
    assert.equal(s.overflowX,VIEW_W,'sem rolagem lateral');
    const panel=theme==='dark'?[23,36,37]:[255,255,255],strip=theme==='dark'?[32,48,49]:[232,240,239];
    assert(same(s.menuBg,theme==='dark'?[27,43,44]:[251,253,253]),`painel ${s.menuBg}`);
    assert.match(s.menuImage,/linear-gradient/);assert.match(s.accountImage,/linear-gradient/);
    assert(same(s.accountBg,panel),`conta ${s.accountBg}`);
    assert.match(s.menuFont,/Urbanist/);assert.match(s.titleFont,/Saira NVU/);assert.equal(s.titleStyle,'italic');assert.equal(s.titleTransform,'uppercase');
    assert.equal(s.eyebrows,0,'sem o rótulo azul acima do título');assert.deepEqual(s.introTexts,['H2','P'],'só o título e a descrição');assert(!same(s.titleColor,ACC[theme]),`título não é azul ${s.titleColor}`);
    assert.equal(s.titleLines,1,'título em uma linha');assert.equal(s.descLines,1,'descrição em uma linha');assert(s.titleFits,'título sem corte');assert(s.descFits||VIEW_W<340,'descrição sem corte (só abaixo de 340 px, onde o painel inteiro já abrevia, ela termina em reticências)');assert(s.descSize>=9&&s.titleSize>=11,`tamanhos legíveis ${s.titleSize} / ${s.descSize}`);
    assert(same(s.introColor,ACC[theme]),`ícone teal ${s.introColor}`);
    assert(same(s.labelMarker,ACC[theme]),`marcador da seção ${s.labelMarker}`);assert.equal(s.labelMarkerW,'3px');assert.match(s.labelLane,/repeating-linear-gradient/);
    if(s.itemBg){assert(same(s.itemBg,strip)||same(s.itemBg,panel),`item fora do tema ${s.itemBg}`);assert.match(s.itemShape,bevel);}
    if(s.selectedBorder){assert(same(s.selectedBorder,ACC[theme]),`seleção teal ${s.selectedBorder}`);assert(same(s.selectedColor,ACC[theme]));}
    if(s.shortcutBg){assert(same(s.shortcutBg,panel),`atalho fora do tema ${s.shortcutBg}`);assert.match(s.shortcutShape,bevel);assert(same(s.shortcutIconColor,ACC[theme]));}
    assert(same(s.logoutColor,BAD[theme]),`Sair em vermelho ${s.logoutColor}`);assert.match(s.logoutShape,bevel);assert.match(s.menuShape,bevel);assert.match(s.introShape,bevel);
    if(theme==='dark')assert(same(s.switchBg,ACC.dark),`interruptor ligado em teal ${s.switchBg}`);
    assert(!bluish(s.overlayBg),`fundo do menu sem azul ${s.overlayBg}`);
    await context.close();
   });
  }
 }
 if(process.env.NVU_MENU_ROTA_MEASURE){const {page,context}=await open('driver','dark');console.log(JSON.stringify(await page.evaluate(()=>{const m=document.querySelector('[data-nvu-unified-profile-menu]'),r=el=>{const b=el.getBoundingClientRect();return [Math.round(b.left),Math.round(b.right),Math.round(b.top),Math.round(b.height)];};return {menu:r(m),item:r(m.querySelector('.nvu-profile-menu-item')),shortcut:r(m.querySelector('.nvu-menu-shortcut')),theme:r(m.querySelector('.nvu-profile-menu-theme')),logout:r(m.querySelector('.nvu-profile-logout-button')),label:r(m.querySelector('.nvu-profile-menu-section-label')),account:r(m.querySelector('.nvu-profile-menu-account-trigger')),footerPad:getComputedStyle(m.querySelector('.nvu-profile-menu-footer')).padding,navPad:getComputedStyle(m.querySelector('.nvu-profile-menu-nav')).padding,menuPad:getComputedStyle(m).padding,scrollH:m.scrollHeight,clientH:m.clientHeight};})));await context.close();}
 await check('Trocar o tema pelo menu troca as cores na hora',async()=>{
  const {page,context}=await open('driver','dark');
  await page.getByRole('switch',{name:'Alternar modo escuro'}).click();await page.waitForTimeout(120);
  const s=await probe(page);
  if(!process.env.NVU_MENU_ROTA_BASELINE){assert(same(s.menuBg,[251,253,253]),s.menuBg);assert(same(s.introColor,ACC.light));}
  await context.close();
 });
 assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
 console.log('MENU_ROTA_UI_PASS',results.length,'checks');
}catch(error){console.error('PAGE_ERRORS',errors,'OUTBOUND',outbound);throw error;}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
