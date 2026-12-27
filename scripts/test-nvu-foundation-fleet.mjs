import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const out='verification/foundation';
await fs.mkdir(out,{recursive:true});
const source='scripts/test-rota-675-central-ui.mjs';
let s=await fs.readFile(source,'utf8');
const marker='try {\n  await fresh();';
const idx=s.indexOf(marker);
if(idx<0)throw Error('Missing fixture marker');
s=s.slice(0,idx);
function replace(a,b){if(!s.includes(a))throw Error('Missing fixture anchor: '+a);s=s.replace(a,b);}
replace('const audit489 = false;','const audit489 = true;');
replace('if(audit489) secondary.delete("VehiclesTab.tsx");','if(audit489) { secondary.delete("VehiclesTab.tsx"); secondary.delete("TrailersTab.tsx"); }');
replace('deviceScaleFactor: 2, isMobile: true, hasTouch: true','deviceScaleFactor: 1, isMobile: process.env.NVU_FOUNDATION_INPUT==="touch", hasTouch: process.env.NVU_FOUNDATION_INPUT==="touch"');
s+=String.raw`
const mode=process.env.NVU_FOUNDATION_INPUT;
// Deitado a partir de 1024 px, com mouse ou toque, é a página do computador (DesktopFrame liga html[data-nvu-desktop]).
// Abaixo disso só o toque tem layout deitado próprio; a janela do Windows não fica menor que 1040×620.
const cases=[[393,873,'standard'],...(mode==='mouse'?[[1040,620,'standard'],[1100,700,'standard']]:[[915,412,'ultra-compact'],[964,434,'ultra-compact']]),[1366,600,'standard'],[1280,720,'standard'],[1920,1080,'standard'],[393,873,'standard']];
const records=[];
try {
 await fresh();
 for(const [i,[w,h,density]] of cases.entries()){
  await page.setViewportSize({width:w,height:h});
  await page.evaluate(on=>document.documentElement.toggleAttribute('data-nvu-desktop',on),w>h&&w>=1024);
  for(const theme of ['dark','light']){
   await setTheme(theme);
   for(const [tab,label,edit] of [['vehicles','Veículos','Editar veículo'],['trailers','Reboques','Editar reboque']]){
    await page.evaluate(tab=>window.__go('/admin/fleet',{state:{activeTab:'fleet',activeFleetTab:tab}}),tab);
    const selected=page.getByRole('button',{name:label,exact:true});
    await selected.waitFor();
    await page.waitForFunction(label=>[...document.querySelectorAll('.nvu-fleet-assets-switch button')].some(b=>b.textContent.trim()===label&&b.getAttribute('aria-pressed')==='true'),label);
    const card=page.locator(':is(.nvu-fleet-asset-card,.nvu-fleet-asset-row):visible').first();
    await card.waitFor();
    await card.locator('button[title="'+edit+'"]').waitFor();
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForTimeout(400);
    const metrics=await page.evaluate(()=>{
     const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('[hidden],[inert]');
     const box=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom};};
     const cards=[...document.querySelectorAll('.nvu-fleet-asset-card,.nvu-fleet-asset-row')].filter(visible);
     const root=getComputedStyle(document.documentElement);
     const grid=[...document.querySelectorAll('.nvu-fleet-assets,.nvu-fleet-rows')].find(visible);
     const available=[...document.querySelectorAll('.nvu-fleet-available')].find(visible);
     const dock=[...document.querySelectorAll('.nvu-workspace-dock-region nav,.nvu-driver-dock')].find(visible);
     const header=[...document.querySelectorAll('.nvu-admin-header,.nvu-native-header')].find(visible);
     const controls=cards.flatMap(c=>[...c.querySelectorAll('button')]).filter(visible);
     const covered=[];
     for(const e of controls){
      const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      if(x<0||x>=innerWidth||y<0||y>=innerHeight)continue;
      const hit=document.elementFromPoint(x,y);
      if(hit&&!e.contains(hit)&&!hit.contains(e))covered.push({title:e.title,hit:String(hit.className)});
     }
     return {width:innerWidth,height:innerHeight,density:root.getPropertyValue('--nvu-ds-density').trim(),gap:root.getPropertyValue('--nvu-ds-gap').trim(),documentWidth:document.documentElement.scrollWidth,grid:getComputedStyle(grid).display,columns:getComputedStyle(grid).gridTemplateColumns,availableTop:available?getComputedStyle(available).top:null,cardCount:cards.length,cards:cards.map(c=>({...box(c),row:c.classList.contains('nvu-fleet-asset-row'),overflow:c.scrollWidth-c.clientWidth})),dock:dock?box(dock):null,header:header?box(header):null,covered};
    });
    const name=mode+'-'+w+'x'+h+'-'+theme+'-'+tab+'-'+i;
    await page.screenshot({path:'verification/foundation/'+name+'.png'});
    // Cartões soltos (reboques) têm largura máxima; as linhas da lista por tipo (veículos) repartem a largura em colunas de até 440 px.
    const failures=[];
    if(metrics.density!==density)failures.push('density '+metrics.density+' expected '+density);
    if(metrics.grid!=='grid'||!metrics.cardCount)failures.push('real grid missing');
    if(metrics.documentWidth>w+2)failures.push('document horizontal overflow');
    if(w>h){
     const desk=w>=1024;
     // No computador, "Veículos disponíveis" fica de propósito na linha das abas, e a frota tem três colunas com mouse e duas no celular deitado.
     if(desk&&metrics.columns.split(' ').length!==(mode==='mouse'?3:2))failures.push('columns');
     if(!desk&&metrics.availableTop&&metrics.availableTop!=='auto')failures.push('availability still offset');
     if(metrics.cards.some(c=>c.w>(desk?(mode==='mouse'?456:w/2):c.row?440:362)||c.overflow>3||c.x< -2||c.right>w+2))failures.push('card geometry');
     if(metrics.covered.length)failures.push('covered asset controls');
     if(metrics.dock&&metrics.cards.some(c=>c.x<metrics.dock.right&&c.right>metrics.dock.x&&c.y<metrics.dock.bottom&&c.bottom>metrics.dock.y))failures.push('dock intersects asset card');
    }
    records.push({name,metrics,failures});
    console.log('FOUNDATION_CASE',name,JSON.stringify(failures));
   }
  }
 }
} catch(e){records.push({error:String(e)});console.error(e);}
finally {
 await fs.writeFile('verification/foundation/'+mode+'.json',JSON.stringify({records,errors,blockedExternalCount:outbound.length},null,2));
 await browser.close();
}
if(records.length!==28||records.some(r=>r.error||r.failures?.length)||errors.length||outbound.length)process.exitCode=1;
`;
const tmp='scripts/.foundation-fleet-fixture.mjs';
await fs.writeFile(tmp,s);
let failed=false;
try{
 for(const mode of ['mouse','touch']){
  const r=spawnSync(process.execPath,[tmp],{stdio:'inherit',timeout:300000,env:{...process.env,NVU_FOUNDATION_INPUT:mode}});
  if(r.status!==0){failed=true;console.error('FOUNDATION_FIXTURE_FAILED',mode,r.status,r.error?.message);}
 }
}finally{await fs.unlink(tmp);}
if(failed)process.exitCode=1;
