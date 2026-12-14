import fs from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
const phase=process.argv[2];
if(!['before','after'].includes(phase))throw Error('phase');
const out='verification/r5/'+phase;
await fs.mkdir(out,{recursive:true});
const specs=[
 {name:'fleet',source:'scripts/test-rota-675-central-ui.mjs',marker:'try {\n  await fresh();',setup:'await fresh();',close:'await browser.close();',body:`for(const [name,tab] of [['vehicles','vehicles'],['trailers','trailers']]){
 await page.evaluate(tab=>window.__go('/admin/fleet',{state:{activeTab:'fleet',activeFleetTab:tab}}),tab);
 await page.locator('.nvu-fleet-asset-card:visible').first().waitFor();
 await snap(page,'fleet-'+name);
}`,modify:'fleet'},
 {name:'reports',source:'scripts/test-rota-675-driver-ui.mjs',marker:"try{\n await page.goto(origin+'/driver/profile');",setup:"await page.goto(origin+'/driver/profile'); await go('/admin/reports'); await page.locator('.nvu-company-reports-inner').waitFor();",close:'await browser.close(); await new Promise(resolve=>server.close(resolve));',body:"await snap(page,'reports'); await page.getByRole('button',{name:'Dos Funcionários'}).click(); await snap(page,'reports-drivers'); await page.getByRole('button',{name:'Da Empresa'}).click();"},
 {name:'assignment',source:'scripts/test-assignment-approved-493-ui.mjs',marker:'  await run("Operation search, selection preview, explicit confirm and cancel"',setup:'await reset();',close:'await browser.close(); await new Promise(resolve=>server.close(resolve));',body:"await reset({dark:theme==='dark'}); await page.locator('.nvu-assignment-panel').waitFor(); await page.waitForFunction(()=>getComputedStyle(document.querySelector('.nvu-assignment-content')).display==='grid'); await snap(page,'assignment'); await open('contract'); await page.waitForFunction(()=>{const d=document.querySelector('.nvu-assign-picker-dialog'),o=document.querySelector('.nvu-assign-picker-overlay');if(!d||!o)return false;const r=d.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+Math.min(20,r.height/2));return getComputedStyle(o).position==='fixed'&&r.height>40&&!!hit&&d.contains(hit);}); await snap(page,'assignment-picker'); await page.getByRole('button',{name:'Cancelar',exact:true}).last().click(); await page.getByRole('dialog').waitFor({state:'detached'});",insideTry:true},
 {name:'chat',source:'scripts/test-chat-ui.mjs',marker:'try {\n  const viewport = { width: 390, height: 780 };',setup:"const opened=await open('admin',{width:390,height:780}); const page=opened.page; localErrors=opened.errors;",close:'await browser.close(); await new Promise(resolve=>server.close(resolve)); fs.rmSync(tmp,{recursive:true,force:true});',body:"await page.locator('.nvu-chat-thread-row').first().waitFor(); await snap(page,'chat-list'); await page.locator('.nvu-chat-thread-row').first().click(); await page.getByRole('log',{name:'Mensagens'}).waitFor(); await page.getByText('Pode atualizar o BLS?').waitFor(); await snap(page,'chat-thread'); await page.goto(origin+'/?role=admin');",modify:'chat'},
 {name:'trips',source:'scripts/test-trip-history-neutral-493-ui.mjs',marker:" assert.equal(await page.getByRole('button',{name:'Expandir detalhes da viagem',exact:true}).count(),30);",setup:'',close:'await browser.close();',body:"await snap(page,'trips'); await page.getByRole('button',{name:'Expandir detalhes da viagem',exact:true}).first().click(); await snap(page,'trip-expanded'); await page.getByRole('button',{name:'Recolher detalhes da viagem',exact:true}).first().click();",insideTry:true,modify:'trips'},
 {name:'senior',source:'scripts/test-senior-rota-ui.mjs',marker:"try{\n await page.goto(url);",setup:"await page.goto(url); await page.locator('.nvu-senior-registration-row').first().waitFor();",close:'await browser.close(); await new Promise(resolve=>server.close(resolve));',body:"await requests().click(); await page.locator('.nvu-senior-registration-row').first().waitFor(); await snap(page,'senior'); await openFirst(); await review().waitFor(); await snap(page,'senior-review'); await page.getByRole('button',{name:'Voltar ao Painel Sênior'}).click(); await review().waitFor({state:'detached'}); await page.locator('.nvu-senior-registration-row').first().waitFor();"}
];
const helper=String.raw`
const dest=process.env.NVU_R5_OUT, mode=process.env.NVU_R5_MODE, suite=process.env.NVU_R5_SUITE;
const sizes=mode==='touch'?[[393,873],[915,412],[964,434],[1280,720],[393,873]]:[[1280,720],[1920,1080],[1366,600],[800,900]];
const records=[];
let viewport,theme,cycle,localErrors=[];
async function snap(page,name){
 await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(350);
 const filename=name+'-'+mode+'-'+viewport[0]+'x'+viewport[1]+'-'+theme+'-'+cycle+'.png';
 const geo=await page.evaluate(()=>{
  const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'&&!e.closest('[inert],[hidden]');};
  const box=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth};};
  const selectors='.nvu-fleet-asset-card,.nvu-company-report-card,.nvu-assignment-panel,.nvu-assign-picker-dialog,.nvu-chat-messages,.nvu-chat-composer,.nvu-trip-card,.nvu-senior-review-content,.nvu-senior-review-footer,.nvu-fleet-available,.nvu-fleet-assets-switch';
  const cards=[...document.querySelectorAll(selectors)].filter(visible).slice(0,60).map(e=>({class:e.className,...box(e)}));
  const viewportControls=[...document.querySelectorAll('button,input,select,textarea,[role="button"]')].filter(visible).filter(e=>{const r=e.getBoundingClientRect();return r.bottom>0&&r.top<innerHeight;});
  const outside=viewportControls.filter(e=>{const r=e.getBoundingClientRect();return r.left< -2||r.right>innerWidth+2;}).slice(0,20).map(e=>({text:(e.getAttribute('aria-label')||e.innerText||e.title||'').slice(0,100),...box(e)}));
  const overlap=[];
  for(const e of viewportControls){
    const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
    if(x<0||x>=innerWidth||y<0||y>=innerHeight||e.disabled||e.closest('[aria-hidden="true"]'))continue;
    const hit=document.elementFromPoint(x,y);
    if(hit&&!e.contains(hit)&&!hit.contains(e)&&hit.closest('.nvu-workspace-dock-region,.nvu-native-header,.nvu-admin-header,.nvu-senior-review-footer')){
      overlap.push({text:(e.getAttribute('aria-label')||e.innerText||e.title||'').slice(0,100),coveredBy:hit.className?.baseVal||String(hit.className),...box(e)});
    }
  }
  const internalOverflow=cards.filter(c=>c.scrollWidth>c.clientWidth+3);
  return {viewport:[innerWidth,innerHeight],documentWidth:document.documentElement.scrollWidth,documentHeight:document.documentElement.scrollHeight,cards,outside,overlap,internalOverflow};
 });
 await page.screenshot({path:dest+'/'+filename});
 records.push({filename,geo});
 if(geo.documentWidth>geo.viewport[0]+2)console.warn('OVERFLOW_REVIEW',filename,geo.documentWidth);
}
try {
 SETUP
 for(cycle=0;cycle<sizes.length;cycle++){
  viewport=sizes[cycle];
  await page.setViewportSize({width:viewport[0],height:viewport[1]});
  for(theme of (cycle===0?['dark','light']:['dark'])){
   await page.evaluate(t=>{document.documentElement.classList.toggle('dark',t==='dark');window.dispatchEvent(new CustomEvent('nvu:theme-change',{detail:t}));},theme);
   await page.waitForTimeout(200);
   try { BODY } catch(e){records.push({viewport,theme,error:String(e)});console.error('CAPTURE_INCOMPLETE',suite,mode,viewport,theme,String(e));}
  }
 }
} catch(e){records.push({error:String(e)});console.error('CAPTURE_INCOMPLETE',suite,String(e));}
finally{
 await import('node:fs/promises').then(fs=>fs.writeFile(dest+'/'+suite+'-'+mode+'.json',JSON.stringify({suite,mode,records,errors:typeof errors==='undefined'?localErrors:errors},null,2)));
 CLOSE
}
const expected=(mode==='touch'?6:5)*2;
const captured=records.filter(r=>r.filename).length;
console.log('R5_CAPTURE_SUMMARY',suite,mode,captured,'/',expected,'errors',JSON.stringify(typeof errors==='undefined'?localErrors:errors));
if(captured!==expected||records.some(r=>r.error)||(typeof errors==='undefined'?localErrors:errors).length)process.exitCode=1;
`;
let failed=false;
for(const spec of specs){
 let s=await fs.readFile(spec.source,'utf8');
 const idx=s.indexOf(spec.marker);if(idx<0)throw Error('Missing marker '+spec.name);
 s=s.slice(0,idx)+helper.replace('SETUP',()=>spec.setup).replace('BODY',()=>spec.body).replace('CLOSE',()=>spec.close)+(spec.insideTry?'\n} catch(e){console.error(e);process.exitCode=1;}\n':'');
 s=s.replace(/isMobile:\s*true,\s*hasTouch:\s*true/g,"isMobile:process.env.NVU_R5_MODE==='touch',hasTouch:process.env.NVU_R5_MODE==='touch'");
 s=s.replace(/deviceScaleFactor:\s*2/g,'deviceScaleFactor:1');
 if(spec.modify==='fleet'){
  s=s.replace('const audit489 = false;','const audit489 = true;');
  s=s.replace('if(audit489) secondary.delete("VehiclesTab.tsx");','if(audit489) { secondary.delete("VehiclesTab.tsx"); secondary.delete("TrailersTab.tsx"); }');
 }
 if(spec.name==='assignment'){
  // The R4 screenshots showed missing component styles despite a successful fixture.
  // Load the actual component CSS in addition to the compiled shared styles.
  s=s.replace('const css = ["vendor", "index", "AssignmentWorkspace", "AssignJob"]','const compiledCss = ["vendor", "index", "AssignmentWorkspace", "AssignJob"]');
  const anchorCss='assert(css.includes(".nvu-assignment-heading"), "Assignment production CSS exists");';
  if(!s.includes(anchorCss))throw Error('Assignment CSS anchor missing');
  s=s.replace(anchorCss,'const css = fs.readFileSync("src/components/admin/AssignmentWorkspace.css","utf8")+"\\n"+fs.readFileSync("src/components/admin/AssignmentOptionPicker.css","utf8")+"\\n"+compiledCss;\\n'+anchorCss);
  // The generated fixture needs a real line break, not a literal escape.
  s=s.replace(';\\nassert(css.includes',';\nassert(css.includes');
  const anchor='return response.end(fs.readFileSync(path.join(root, "public", pathname)));';
  if(!s.includes(anchor))throw Error('Assignment font anchor missing');
  s=s.replace(anchor,'const file=path.join(root,"dist",pathname); const fallback=path.join(root,"public",pathname); if(fs.existsSync(file))return response.end(fs.readFileSync(file)); if(fs.existsSync(fallback))return response.end(fs.readFileSync(fallback)); response.statusCode=404;return response.end();');
 }
 if(spec.name==='senior')s=s.replace("const page=await context.newPage();","const page=await context.newPage();page.setDefaultTimeout(10000);");
 if(spec.modify==='chat')s=s.replace('browser.newPage({ viewport })',"browser.newPage({ viewport,isMobile:process.env.NVU_R5_MODE==='touch',hasTouch:process.env.NVU_R5_MODE==='touch' })");
 if(spec.modify==='trips'){
  const anchor='export const db={};export const doc=()=>({});';
  if(!s.includes(anchor))throw Error('Trip fixture export anchor missing');
  s=s.replace(anchor,`export const db={},storage={},functions={},auth={currentUser:{uid:'driver',getIdToken:async()=>'fixture-token'}};
export const doc=()=>({}),serverTimestamp=()=>null;
const missing=()=>({exists:()=>false,data:()=>undefined,metadata:{fromCache:false}});
export const getDoc=async()=>missing(),getDocFromServer=getDoc;
export const onSnapshot=(ref,...args)=>{const next=args.find(a=>typeof a==='function');if(next)queueMicrotask(()=>next(missing()));return()=>{};};
export const runTransaction=async()=>{throw Error('Preview: writes blocked');};`);
  s=s.replace('browser.newPage({viewport:{width:390,height:844}})',"browser.newPage({viewport:{width:390,height:844},isMobile:process.env.NVU_R5_MODE==='touch',hasTouch:process.env.NVU_R5_MODE==='touch'})");
  s=s.replace("await page.route('**/*',route=>route.fulfill({body:html,contentType:'text/html'}));",`await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.hostname!=='127.0.0.1')return route.abort();
    if(url.pathname.startsWith('/assets/')){
      const filename=path.join(root,'dist',url.pathname);
      try{return route.fulfill({body:await fs.readFile(filename),contentType:url.pathname.endsWith('.woff2')?'font/woff2':'application/octet-stream'});}catch{return route.abort();}
    }
    return route.fulfill({body:html,contentType:'text/html'});
  });`);
 }
 const tmp='scripts/.r5-preview-'+spec.name+'.mjs';await fs.writeFile(tmp,s);
 for(const mode of ['desktop','touch']){
  const r=spawnSync(process.execPath,[tmp],{stdio:'inherit',timeout:240000,env:{...process.env,NVU_R5_OUT:out,NVU_R5_MODE:mode,NVU_R5_SUITE:spec.name}});
  if(r.status!==0){failed=true;console.error('CAPTURE_INCOMPLETE',phase,spec.name,mode,r.status,r.error?.message);}
 }
 await fs.unlink(tmp);
}
if(failed)process.exitCode=1;
