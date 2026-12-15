import fs from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {productionCss} from "./lib/visual-production-css.mjs";
const routes=["src/layouts/DriverLayout.tsx","src/layouts/AdminLayout.tsx","src/pages/driver/Profile.tsx","src/pages/admin/Partnerships.tsx"];
const manifests=routes.map(route=>productionCss(route));
const assets=[...new Set(manifests.flatMap(m=>m.assets))];
let source=await fs.readFile("scripts/test-rota-675-driver-ui.mjs","utf8");
const marker="try{\n await page.goto(origin+'/driver/profile');";
const index=source.indexOf(marker);if(index<0)throw Error("missing driver fixture anchor");
source=source.slice(0,index);
const cssLine=source.split("\n").find(l=>l.startsWith("const css="));
if(!cssLine)throw Error("missing CSS anchor");
source=source.replace(cssLine,'const css=(await Promise.all('+JSON.stringify(assets)+'.map(name=>fs.readFile("dist/"+name,"utf8")))).join("\\n");');
source=source.replace("isMobile:true,hasTouch:true,deviceScaleFactor:2","isMobile:mode==='touch',hasTouch:mode==='touch',deviceScaleFactor:1");
source=source.replace("verification/rota-675/motorista","verification/foundation/shell-"+process.env.NVU_VISUAL_INPUT);
const emptyNotifications="export function useNotificationStore(){return {notifications:empty,markNotificationAsRead:load};}";
if(!source.includes(emptyNotifications))throw Error("missing notification fixture anchor");
source=source.replace(emptyNotifications,"const shellNotifications=Array.from({length:3},(_,i)=>({id:'shell-unread-'+i,read:false,lida:false,title:'Teste de notificação',message:'Fixture local'}));export function useNotificationStore(){return {notifications:shellNotifications,markNotificationAsRead:load};}");
source="const mode=process.env.NVU_VISUAL_INPUT;\n"+source;
source+=`
try{
 await page.goto(origin+'/driver/profile');await openDashboard();
 const sizes=[[320,568],[393,873],[800,900],[740,390],[915,412],[964,434],[1366,600],[1920,1080],[393,873]];
 const cases=[];
 const check=async(name,fn)=>{try{await fn();cases.push({name,result:"PASS"});console.log("FOUNDATION_SHELL_PASS",mode,name);}catch(e){cases.push({name,result:"FAIL",error:String(e)});console.error("FOUNDATION_SHELL_FAIL",mode,name,String(e));await page.screenshot({path:path.join(output,name+"-failure.png")}).catch(()=>{});}};
 for(const [i,[w,h]] of sizes.entries())for(const theme of ["light","dark"])for(const role of ["driver","admin"]){
  const name=w+"x"+h+"-"+i+"-"+theme+"-"+role;
  await check(name,async()=>{
   await page.setViewportSize({width:w,height:h});
   if(role==="driver")await openDashboard();else{await go("/admin/parcerias");await page.locator(".nvu-b2p").waitFor();}
   await setTheme(theme);
   const header=page.locator(role==="driver"?".nvu-native-header":".nvu-admin-header").filter({visible:true});
   const dock=page.locator(".nvu-workspace-dock-region > nav:visible");
   await header.waitFor();await dock.waitFor();await page.evaluate(()=>document.fonts.ready);
   const geo=await page.evaluate(({role,w,h})=>{
    const rect=n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};};
    const visible=n=>n.getClientRects().length&&getComputedStyle(n).visibility!=="hidden";
    const header=[...document.querySelectorAll(role==="driver"?".nvu-native-header":".nvu-admin-header")].find(visible);
    const nav=[...document.querySelectorAll(".nvu-workspace-dock-region > nav")].find(visible);
    const b=rect(header),d=rect(nav),controls=[...header.querySelectorAll("button,.nvu-wordmark")].filter(visible).map(n=>({...rect(n),label:n.getAttribute("aria-label")||n.textContent}));
    const items=[...nav.querySelectorAll("button")].map(n=>{const r=rect(n);return {...r,hit:n.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2))};});
    const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2;
    return {header:b,dock:d,controls,items,overlap:controls.some((a,i)=>controls.slice(i+1).some(b=>overlap(a,b))),dockHeader:overlap(b,d),documentWidth:document.documentElement.scrollWidth,navScroll:nav.scrollHeight-nav.clientHeight,brand:getComputedStyle(header.querySelector(".nvu-wordmark")).fontFamily};
   },{role,w,h});
   assert(geo.header.left>=-1&&geo.header.right<=w+1&&geo.header.top>=-1,JSON.stringify(geo));
   assert(!geo.overlap&&!geo.dockHeader&&geo.documentWidth<=w+2,JSON.stringify(geo));
   assert(geo.controls.every(c=>c.left>=geo.header.left-2&&c.right<=geo.header.right+2&&c.top>=geo.header.top-2&&c.bottom<=geo.header.bottom+2),JSON.stringify(geo));
   assert(geo.items.length===6&&geo.items.every(c=>c.hit&&c.left>=-1&&c.right<=w+1&&c.top>=-1&&c.bottom<=h+1),JSON.stringify(geo));
   assert.match(geo.brand,/Saira NVU/);
   if(w>h){assert(geo.dock.left>w/2&&geo.dock.top>=geo.header.bottom-2&&geo.navScroll<=2,JSON.stringify(geo));}
   else assert(geo.dock.bottom<=h+1&&geo.dock.top>h/2,JSON.stringify(geo));
   const bell=header.getByRole("button",{name:"Abrir notificações"});
   await bell.click({trial:true});
   const count=bell.locator(".nvu-notification-count");
   assert.equal(await count.innerText(),"3");
   if(w>h){
    const cb=await count.boundingBox(),bb=await bell.boundingBox();
    assert(cb&&bb&&cb.x>=bb.x-1&&cb.y>=bb.y-1&&cb.x+cb.width<=bb.x+bb.width+1&&cb.y+cb.height<=bb.y+bb.height+1,JSON.stringify({cb,bb}));
   }
   const opener=header.locator(role==="driver"?".nvu-native-menu-button":".nvu-admin-menu-button");
   await opener.waitFor({state:"visible"});
   await page.screenshot({path:path.join(output,name+"-shell.png"),animations:"disabled"});
   await opener.click();
   const menu=page.locator(role==="driver"?"#nvu-profile-floating-menu":"#nvu-admin-floating-menu");
   await menu.waitFor();await page.waitForTimeout(220);
   const mg=await menu.evaluate(n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,overflow:n.scrollWidth-n.clientWidth,title:n.querySelector(".nvu-profile-menu-title").textContent};});
   assert(mg.left>=-1&&mg.right<=w+1&&mg.top>=-1&&mg.bottom<=h+1&&mg.overflow<=2,JSON.stringify(mg));
   const themeSwitch=menu.getByRole("switch",{name:"Alternar modo escuro"}),logout=menu.getByRole("button",{name:"Sair",exact:true});
   await themeSwitch.scrollIntoViewIfNeeded();await themeSwitch.click({trial:true});
   await logout.scrollIntoViewIfNeeded();await logout.click({trial:true});
   const tg=await themeSwitch.boundingBox(),lg=await logout.boundingBox();assert(tg&&lg&&!(Math.min(tg.x+tg.width,lg.x+lg.width)-Math.max(tg.x,lg.x)>2&&Math.min(tg.y+tg.height,lg.y+lg.height)-Math.max(tg.y,lg.y)>2),JSON.stringify({tg,lg}));
   await page.screenshot({path:path.join(output,name+"-menu.png"),animations:"disabled"});
   if(w>h){
    const overlay=page.locator('[data-nvu-menu-overlay="true"]:visible');
    await overlay.waitFor();
    await menu.getByRole("button",{name:"Fechar menu lateral"}).click();
    await menu.waitFor({state:"hidden"});
    await opener.click();await menu.waitFor();
   }
   await page.keyboard.press("Escape");await menu.waitFor({state:"hidden"});
  });
  // Reset even after a failed assertion, so subsequent cases are independent.
  await page.keyboard.press("Escape").catch(()=>{});
 }
 await fs.writeFile(path.join(output,"results.json"),JSON.stringify({mode,cases,errors,outbound,manifests:${JSON.stringify(manifests)}},null,2));
 assert.equal(cases.length,36);assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
 assert(cases.every(c=>c.result==="PASS"),"Shell geometry or action gate failed");
 console.log("FOUNDATION_SHELL_MATRIX_PASS",mode,cases.length);
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
`;
const temp="scripts/.foundation-shell.mjs";await fs.writeFile(temp,source);
try{const r=spawnSync(process.execPath,[temp],{stdio:"inherit",timeout:300000,env:process.env});if(r.status!==0)process.exitCode=1;}finally{await fs.unlink(temp);}
