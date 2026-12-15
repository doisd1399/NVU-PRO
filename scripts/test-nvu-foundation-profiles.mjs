import fs from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {productionCss} from "./lib/visual-production-css.mjs";
const routes=["src/layouts/DriverLayout.tsx","src/layouts/AdminLayout.tsx","src/pages/driver/Profile.tsx","src/pages/admin/Fleet.tsx","src/pages/admin/fleet/CompanyTab.tsx"];
const manifests=routes.map(route=>productionCss(route));
const assets=[...new Set(manifests.flatMap(m=>m.assets))];
let source=await fs.readFile("scripts/test-rota-675-driver-ui.mjs","utf8");
const marker="try{\n await page.goto(origin+'/driver/profile');";
const index=source.indexOf(marker);if(index<0)throw Error("missing profile fixture anchor");
source=source.slice(0,index);
const cssLine=source.split("\n").find(l=>l.startsWith("const css="));if(!cssLine)throw Error("missing CSS anchor");
source=source.replace(cssLine,'const css=(await Promise.all('+JSON.stringify(assets)+'.map(name=>fs.readFile("dist/"+name,"utf8")))).join("\\n");');
source=source.replace("isMobile:true,hasTouch:true,deviceScaleFactor:2","isMobile:mode==='touch',hasTouch:mode==='touch',deviceScaleFactor:1");
source=source.replace("verification/rota-675/motorista","verification/foundation/profiles-"+process.env.NVU_VISUAL_INPUT);
source="const mode=process.env.NVU_VISUAL_INPUT;\n"+source;
source+=`
try{
 await page.goto(origin+'/driver/profile');await openDashboard();
 const sizes=[[320,568],[393,873],[800,900],[740,390],[915,412],[964,434],[1366,600],[1920,1080],[393,873]];
 const cases=[];
 const check=async(name,fn)=>{try{const geometry=await fn();cases.push({name,result:"PASS",geometry});console.log("FOUNDATION_PROFILE_PASS",mode,name);}catch(e){cases.push({name,result:"FAIL",error:String(e)});console.error("FOUNDATION_PROFILE_FAIL",mode,name,String(e));await page.screenshot({path:path.join(output,name+"-failure.png")}).catch(()=>{});}};
 for(const [i,[w,h]] of sizes.entries())for(const theme of ["light","dark"])for(const role of ["driver","admin"]){
  await page.setViewportSize({width:w,height:h});
  await go(role==="driver"?"/driver/profile":"/admin/fleet",role==="driver"?{profileTab:"profile"}:{activeTab:"company"});
  await setTheme(theme);
  const toolbar=page.locator(".nvu-driver-profile-toolbar:visible").first();
  for(const view of ["summary","statistics"]){
   const name=w+"x"+h+"-"+i+"-"+theme+"-"+role+"-"+view;
   await check(name,async()=>{
    await toolbar.waitFor();await toolbar.getByRole("button",{name:view==="summary"?"Resumo":"Estatísticas",exact:true}).click();
    const layout=page.locator('.nvu-profile-ranking-layout[data-nvu-profile-view="'+view+'"]:visible');
    await layout.waitFor();await page.evaluate(()=>document.fonts.ready);await tick();
    const cover=page.locator(".nvu-cover-hero:visible").first();
    await cover.waitFor();
    await cover.locator(".nvu-cover-image img").waitFor();
    await page.waitForFunction(()=>[...document.querySelectorAll(".nvu-cover-image img")].some(n=>n.getClientRects().length&&n.complete&&n.naturalWidth>0));
    const g=await layout.evaluate((n,{w,h,view})=>{
     const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};};
     const vis=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden";
     const surface=n.closest(".nvu-driver-surface"),stack=surface.closest(".nvu-profile-cover-stack");
     const cover=[...stack.querySelectorAll(".nvu-cover-hero")].find(vis);
     const image=cover.querySelector(".nvu-cover-image");
     const cards=[...n.children].filter(vis).map(e=>({...rect(e),name:e.className,border:parseFloat(getComputedStyle(e).borderTopWidth),radius:parseFloat(getComputedStyle(e).borderTopLeftRadius),overflow:e.scrollWidth-e.clientWidth}));
     const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>3&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>3;
     const toolbar=surface.querySelector(".nvu-driver-profile-toolbar");
     const calendar=n.querySelector(".nvu-stats-calendar-grid");
     return {surface:rect(surface),stack:rect(stack),cover:rect(cover),image:rect(image),toolbar:rect(toolbar),layout:rect(n),cards,overlap:cards.some((a,i)=>cards.slice(i+1).some(b=>overlap(a,b))),documentWidth:document.documentElement.scrollWidth,bodyOverflow:surface.scrollWidth-surface.clientWidth,layoutOverflow:n.scrollWidth-n.clientWidth,layoutDisplay:getComputedStyle(n).display,surfaceOverflow:getComputedStyle(surface).overflowY,calendarColumns:calendar?getComputedStyle(calendar).gridTemplateColumns.split(" ").length:null,calendarOverflow:calendar?calendar.scrollWidth-calendar.clientWidth:0};
    },{w,h,view});
    assert(g.documentWidth<=w+2&&!g.overlap&&g.layoutOverflow<=3&&g.bodyOverflow<=3,JSON.stringify(g));
    assert(g.cards.length>=(view==="summary"?3:3)&&g.cards.every(c=>c.width>0&&c.height>=28&&c.border>=1&&c.radius>=8&&c.overflow<=3&&c.left>=g.surface.left-2&&c.right<=g.surface.right+2),JSON.stringify(g));
    if(view==="statistics")assert(g.calendarColumns===7&&g.calendarOverflow<=2,JSON.stringify(g));
    if(w>h&&w>=640&&h>300){
     assert(g.cover.right<=g.surface.left+2&&g.image.height<=Math.max(104,Math.min(250,h*.33))+2&&g.surfaceOverflow==="auto"&&g.layoutDisplay==="grid",JSON.stringify(g));
     assert(g.surface.bottom<=h+2,JSON.stringify(g));
    }
    if(view==="summary"){
     const summary=layout.locator("[data-nvu-profile-summary]");await summary.waitFor();
     await summary.locator(".nvu-profile-period button").first().click({trial:true});
     const history=layout.locator(".nvu-profile-history-toggle").first();await history.scrollIntoViewIfNeeded();await history.click({trial:true});
    }else{
     const calendar=layout.locator(".nvu-stats-calendar");await calendar.scrollIntoViewIfNeeded();
    }
    await toolbar.scrollIntoViewIfNeeded();
    await page.screenshot({path:path.join(output,name+".png"),animations:"disabled"});
    return g;
   });
  }
 }
 await fs.writeFile(path.join(output,"results.json"),JSON.stringify({mode,cases,errors,outbound,manifests:${JSON.stringify(manifests)}},null,2));
 assert.equal(cases.length,72);assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
 assert(cases.every(c=>c.result==="PASS"),"Profile visual gate failed");
 console.log("FOUNDATION_PROFILE_MATRIX_PASS",mode,cases.length);
 await go('/driver/profile',{profileTab:'profile'});
 const viewer=await context.newPage();viewer.on('pageerror',error=>errors.push(String(error)));
 await viewer.goto(origin+'/view-driver');
 for(const [width,height] of [[740,390],[1366,600],[393,873]]){
  await page.setViewportSize({width,height});await viewer.setViewportSize({width,height});
  const other=viewer.locator('.nvu-cover-hero:visible');
  await other.waitFor();
  assert.equal(await other.getByRole('button',{name:/Editar capa|Mostrar opções da capa/}).count(),0);
  assert(await other.evaluate(n=>n.scrollWidth<=n.clientWidth+2));
  await hero().waitFor();await tick();await openCoverEditor();
  const modal=page.getByRole('dialog',{name:'Capa do perfil'});
  await modal.waitFor();await page.waitForTimeout(320);
  const box=await modal.boundingBox();
  await page.screenshot({path:path.join(output,width+'-cover-editor.png'),animations:'disabled'});
  assert(box&&box.x>=-1&&box.y>=-1&&box.x+box.width<=width+1&&box.y+box.height<=height+1,JSON.stringify(box));
  await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
 }
 await viewer.close();
 assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
 console.log("COVER_ACCESS_PASS",mode,3);
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
`;
const temp="scripts/.foundation-profiles.mjs";await fs.writeFile(temp,source);
try{const r=spawnSync(process.execPath,[temp],{stdio:"inherit",timeout:360000,env:process.env});if(r.status!==0)process.exitCode=1;}finally{await fs.unlink(temp);}
