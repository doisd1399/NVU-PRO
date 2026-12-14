import fs from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
const phase=process.argv[2];
if(!['before','after'].includes(phase))throw Error('phase');
const out='verification/r5/'+phase;
await fs.mkdir(out,{recursive:true});
const specs=[
 ['central','scripts/test-rota-675-central-ui.mjs','try {\n  await fresh();', 'await fresh(); await setTheme("dark");', ''],
 ['driver','scripts/test-rota-675-driver-ui.mjs',"try{\n await page.goto(origin+'/driver/profile');", "await page.goto(origin+'/driver/profile'); await openDashboard(); await setTheme('dark');", 'await new Promise(resolve=>server.close(resolve));'],
 ['ranking','scripts/test-ranking-approved-visual.mjs','try {\n  await page.goto("http://127.0.0.1:43821/");', 'await page.goto("http://127.0.0.1:43821/"); await page.locator(".nvu-gamer-board").waitFor(); await page.evaluate(()=>document.documentElement.classList.add("dark"));', '']
];
const capture=String.raw`
const dest=process.env.NVU_R5_CORE_OUT, mode=process.env.NVU_R5_CORE_MODE, suite=process.env.NVU_R5_CORE_SUITE;
const sizes=mode==='touch'?[[393,873],[915,412],[1280,800],[393,873]]:[[1280,720],[1536,864],[1920,1080],[2560,1440],[800,900]];
const records=[];
async function snap(name,w,h,cycle){
 await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(850);
 const filename=name+'-'+mode+'-'+w+'x'+h+'-'+cycle+'.png';
 const geo=await page.evaluate(()=>{
  const box=s=>{const e=[...document.querySelectorAll(s)].find(n=>n.getClientRects().length);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight};};
  return {viewport:[innerWidth,innerHeight],documentWidth:document.documentElement.scrollWidth,header:box('.nvu-admin-header,.nvu-native-header,.nvu-ranking-app-header'),dock:box('.nvu-workspace-dock-region nav,.nvu-driver-dock'),main:box('.nvu-central-stack,.nvu-profile-cover-stack,.nvu-gamer-content'),podium:box('.nvu-gamer-top'),board:box('.nvu-gamer-board'),work:box('.nvu-current-op-side'),start:box('.nvu-driver-start-work'),earningsAnimated:!!document.querySelector('.nvu-central-earnings .nvu-animated-metric'),tripsAnimated:!!document.querySelector('.nvu-central-trip-count .nvu-animated-metric'),goalAnimated:!!document.querySelector('.nvu-central-goal .nvu-animated-metric'),goalProgress:!!document.querySelector('.nvu-central-goal .nvu-premium-progress')};
 });
 await page.screenshot({path:dest+'/'+filename});
 records.push({filename,geo});
}
async function attempt(name,fn){try{await fn();}catch(e){records.push({name,error:String(e)});console.error(name,String(e));}}
try{
 INIT
 for(let i=0;i<sizes.length;i++){
  const [w,h]=sizes[i];await page.setViewportSize({width:w,height:h});await page.waitForTimeout(300);
  if(suite==='driver'){
   await openDashboard();
   await attempt('dashboard',async()=>{if(w>h)await page.locator('.a3-job').waitFor();await snap('driver-dashboard',w,h,i);});
   if(w>h){
    await attempt('work',async()=>{await page.locator('.a3-job').click();await page.locator('.nvu-current-op-page .nvu-driver-start-work').waitFor();await snap('driver-work',w,h,i);await page.locator('.nvu-current-op-page .nvu-driver-start-work').click();await page.locator('.nvu-inline-work-modes').waitFor();await snap('driver-mode',w,h,i);await page.locator('.nvu-inline-work-modes').getByRole('button',{name:'Voltar ao trabalho atual'}).click();await page.locator('.nvu-current-back button').click();await page.locator('.a3-job').waitFor();});
    await attempt('drawer',async()=>{await openDashboard();await page.locator('.nvu-native-menu-button').click();const d=page.locator('#nvu-profile-floating-menu');await d.locator('.a3-close').waitFor();await snap('driver-menu',w,h,i);await d.locator('.a3-close').click();});
   }
   await attempt('profile',async()=>{await go('/driver/profile',{profileTab:'profile'});await hero().waitFor();await snap('driver-profile',w,h,i);});
   if(i===1||i===2){
    for(const [route,name,sel] of [['/admin/parcerias','partnerships','.nvu-b2p'],['/admin/recompensas','wallet','.nvu-b2p'],['/driver/arena-review','arena-shell','.arena-main']]){
     await attempt(name,async()=>{await go(route);await page.locator(sel).waitFor();await snap(name,w,h,i);});
    }
   }
  }else{
   await attempt(suite,async()=>{await page.locator(suite==='central'?'[data-testid="management-dashboard"]':'.nvu-gamer-board').waitFor();await snap(suite,w,h,i);});
   if(suite==='ranking'&&w>h){
    await attempt('ranking-scroll',async()=>{await page.locator('.nvu-gamer-board').evaluate(n=>n.scrollTop=n.scrollHeight);await snap('ranking-scroll',w,h,i);await page.locator('.nvu-gamer-board').evaluate(n=>n.scrollTop=0);});
   }
  }
 }
} catch(e){records.push({error:String(e)});console.error(String(e));}
finally{
 await fs.writeFile(dest+'/'+suite+'-'+mode+'.json',JSON.stringify({suite,mode,records,errors,blockedExternalCount:typeof outbound!=='undefined'?outbound.length:typeof external!=='undefined'?external.length:0},null,2));
 await browser.close(); CLOSE
}
const expected=suite==='central'?sizes.length:suite==='ranking'?sizes.length+sizes.filter(([w,h])=>w>h).length:sizes.reduce((n,[w,h],i)=>n+(w>h?5:2)+(i===1||i===2?3:0),0);
const count=records.filter(r=>r.filename).length;
console.log('R5_CORE_CAPTURE',suite,mode,count,'/',expected);
if(count!==expected||records.some(r=>r.error)||errors.length)process.exitCode=1;
`;
let failed=false;
for(const [suite,source,marker,init,close] of specs){
 let s=await fs.readFile(source,'utf8');
 const idx=s.indexOf(marker);if(idx<0)throw Error('marker '+suite);
 s=s.slice(0,idx)+capture.replace('INIT',init).replace('CLOSE',close);
 // Reuse the real fixtures and their external request blocking. Switch input profile only.
 s=s.replace(/deviceScaleFactor:\s*2/g,'deviceScaleFactor:1');
 s=s.replace(/isMobile:\s*true,\s*hasTouch:\s*true/g,"isMobile:process.env.NVU_R5_CORE_MODE==='touch',hasTouch:process.env.NVU_R5_CORE_MODE==='touch'");
 if(suite==='ranking')s=s.replace('viewport: { width: 390, height: 867 }, deviceScaleFactor: 2','viewport: { width: 390, height: 867 }, deviceScaleFactor: 1, isMobile:process.env.NVU_R5_CORE_MODE==="touch",hasTouch:process.env.NVU_R5_CORE_MODE==="touch"');
 const tmp='scripts/.r5-core-'+suite+'.mjs';await fs.writeFile(tmp,s);
 for(const mode of ['desktop','touch']){
  const r=spawnSync(process.execPath,[tmp],{stdio:'inherit',timeout:240000,env:{...process.env,NVU_R5_CORE_OUT:out,NVU_R5_CORE_MODE:mode,NVU_R5_CORE_SUITE:suite}});
  if(r.status!==0){failed=true;console.error('CAPTURE_INCOMPLETE',phase,suite,mode,r.status,r.error?.message);}
 }
 await fs.unlink(tmp);
}
if(failed)process.exitCode=1;
