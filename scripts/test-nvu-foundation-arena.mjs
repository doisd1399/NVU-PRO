import fs from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {productionCss} from "./lib/visual-production-css.mjs";
const mode=process.env.NVU_VISUAL_INPUT;
const routes=["src/pages/competitions/CompetitionsPage.tsx","src/pages/competitions/ChallengeCreatePage.tsx","src/pages/competitions/CompetitionDetailPage.tsx","src/pages/competitions/CompetitiveProfilePage.tsx","src/layouts/DriverLayout.tsx"];
const manifests=routes.map(route=>productionCss(route));
const assets=[...new Set(manifests.flatMap(m=>m.assets))];
let source=await fs.readFile("scripts/test-arena-money-ui.mjs","utf8");
const marker='try {\n  await test("novo desafio';
const index=source.indexOf(marker);if(index<0)throw Error("missing Arena fixture anchor");
source=source.slice(0,index);
const cssLine=source.split("\n").find(l=>l.startsWith("const css ="));if(!cssLine)throw Error("missing CSS anchor");
source=source.replace(cssLine,'const css = '+JSON.stringify(assets)+'.map(n=>fs.readFileSync("dist/"+n,"utf8")).join("\\n");');
source=source.replace('deviceScaleFactor: 2, hasTouch: true','deviceScaleFactor: 1, hasTouch: mode==="touch", isMobile: mode==="touch"');
// The real Arena routes are mounted in a representative workspace wrapper;
// full AdminLayout/DriverLayout and the competing dock are tested separately.
source=source.replace('<body class="nvu-workspace-theme"><div id="root"></div>','<body class="nvu-workspace-theme"><div class="nvu-workspace-shell nvu-desktop-shell nvu-desktop-driver-shell"><div class="nvu-native-shell"><main class="nvu-native-main"><div class="nvu-native-content"><div id="root"></div></div></main></div></div>');
// Block outbound traffic from the first navigation, including fonts and covers.
source=source.replace('await p.goto(', 'await p.route("**/*",route=>{const url=new URL(route.request().url());if(url.origin==="http://127.0.0.1:"+port||url.protocol==="data:"||url.protocol==="blob:")return route.continue();errors.push("blocked "+url.origin);return route.abort();});await p.goto(');
source='const mode=process.env.NVU_VISUAL_INPUT;\n'+source;
source+=`
try{
 const sizes=[[320,568],[393,873],[800,900],[740,390],[915,412],[964,434],[1366,600],[1920,1080],[393,873]];
 const cases=[];
 const views=["inicio","calendario","desafios","garagem","passe","pagamento","perfil"];
 for(const [i,[w,h]] of sizes.entries())for(const theme of ["light","dark"]){
  const c=hubCtx();c.money=MONEY({walletCents:3200});
  c.competitions=Object.fromEntries([...c.mine,...c.events,...c.history].map(x=>[x.id,x]));
  const p=await page(c,"/driver/competicoes",{width:w,height:h});
  await p.evaluate(theme=>document.documentElement.classList.toggle("dark",theme==="dark"),theme);
  for(const view of views){
   const name=w+"x"+h+"-"+i+"-"+theme+"-"+view;
   try{
    const nav=p.getByRole("navigation",{name:"Arena NVU",exact:true});
    await nav.waitFor();
    if(view==="inicio")await p.locator(".arena-home .arena-sections").waitFor();
    else if(view==="calendario"||view==="desafios"||view==="perfil")await nav.getByRole("button",{name:{calendario:"Eventos",desafios:"Desafios",perfil:"Perfil"}[view],exact:true}).click();
    else{await nav.getByRole("button",{name:"Início",exact:true}).click();await p.locator(".arena-home .arena-sections").waitFor();await p.locator(".arena-sectile").filter({hasText:{garagem:"Garagem",passe:"Passe",pagamento:"Pagamento"}[view]}).click();}
    await p.waitForFunction(view=>view==="inicio"?Boolean(document.querySelector(".arena-home")):window.__path.includes("v="+view),view);
    await p.waitForTimeout(180);
    const g=await p.evaluate(()=>{
     const r=e=>{const b=e.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height};};
     const vis=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden";
     const main=[...document.querySelectorAll(".arena-main")].find(vis),arena=main.closest(".arena"),dock=arena.querySelector(".nvu-arena-dock-region nav");
     const elements=[...main.querySelectorAll(".arena-card,.arena-sectile,.arena-tile,.arena-match,.arena-item,.arena-btn,.arena-vcard,.arena-passbar")].filter(vis).map(e=>({...r(e),className:e.className,overflow:e.scrollWidth-e.clientWidth,display:getComputedStyle(e).display,radius:parseFloat(getComputedStyle(e).borderTopLeftRadius)}));
     const hero=arena.querySelector(".arena-cine"),body=hero?.querySelector(".arena-cine-body");
     return {arena:r(arena),main:r(main),dock:r(dock),elements,hero:hero?r(hero):null,heroBody:body?r(body):null,documentWidth:document.documentElement.scrollWidth,mainOverflow:main.scrollWidth-main.clientWidth,dockScroll:dock.scrollHeight-dock.clientHeight,items:[...dock.querySelectorAll("button")].map(r)};
    });
    assert(g.documentWidth<=w+2&&g.mainOverflow<=3&&g.elements.length>0,JSON.stringify(g));
    assert(g.elements.every(e=>e.left>=g.main.left-3&&e.right<=g.main.right+3&&e.overflow<=4&&e.width>0&&e.height>0),JSON.stringify(g));
    assert(g.items.length===4&&g.items.every(e=>e.left>=-1&&e.right<=w+1&&e.top>=-1&&e.bottom<=h+1),JSON.stringify(g));
    if(w>h){assert(g.main.right<=g.dock.left-3&&g.dock.left>w/2&&g.dockScroll<=2,JSON.stringify(g));if(g.hero&&w>=640&&h>300)assert(g.hero.right<=g.main.left+2&&g.heroBody.top>=g.hero.top-2&&g.heroBody.bottom<=g.hero.bottom+2,JSON.stringify(g));}
    for(const button of await nav.getByRole("button").all())await button.click({trial:true});
    // Fixed rails in a full-page capture can sit halfway down the image.
    // Also capture the actual viewport and verify every home destination
    // after scrolling, including the last row above the bottom dock.
    if(view==="inicio"){
     await p.screenshot({path:path.join(shots,name+"-viewport.png"),animations:"disabled"});
     const tiles=p.locator(".arena-home .arena-sectile");
     assert.equal(await tiles.count(),6);
     for(const tile of await tiles.all()){
      await tile.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await tile.click({trial:true,timeout:5000});
     }
     await p.screenshot({path:path.join(shots,name+"-last-row.png"),animations:"disabled"});
     await p.locator(".arena-home").evaluate(el=>el.scrollIntoView({block:"start",behavior:"instant"}));
    }
    await shot(p,name);cases.push({name,result:"PASS",geometry:g});console.log("FOUNDATION_ARENA_PASS",mode,name);
   }catch(e){cases.push({name,result:"FAIL",error:String(e)});console.error("FOUNDATION_ARENA_FAIL",mode,name,String(e));await shot(p,name+"-failure").catch(()=>{});}
  }
  await done(p);
 }
 fs.writeFileSync(path.join(shots,"results.json"),JSON.stringify({mode,cases,manifests:${JSON.stringify(manifests)}},null,2));
 assert.equal(cases.length,126);assert(cases.every(c=>c.result==="PASS"),"Arena visual gate failed");
 console.log("FOUNDATION_ARENA_MATRIX_PASS",mode,cases.length);
}finally{await browser.close();server.close();}
`;
const temp="scripts/.foundation-arena.mjs";await fs.writeFile(temp,source);
try{const r=spawnSync(process.execPath,[temp],{stdio:"inherit",timeout:420000,env:{...process.env,SHOT_DIR:"verification/foundation/arena-"+mode}});if(r.status!==0)process.exitCode=1;}finally{await fs.unlink(temp);}
