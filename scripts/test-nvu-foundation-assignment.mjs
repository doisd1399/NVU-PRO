// Runs the actual AssignJob page and picker with local fixture stores and production CSS.
// No Firebase access and no production writes.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "node:http";
import { build } from "esbuild";

let playwright;
try { playwright = await import(process.env.NVU_PLAYWRIGHT_MODULE || "playwright"); }
catch { playwright = await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, "playwright/index.mjs"))); }
const root = process.cwd(), results = [], errors = [];
import {productionCss} from "./lib/visual-production-css.mjs";
const manifest=productionCss("src/pages/admin/AssignJob.tsx");
const css=manifest.assets.map(name=>fs.readFileSync(path.join("dist",name),"utf8")).join("\n");
assert(css.includes(".nvu-assignment-heading")&&css.includes(".nvu-assign-picker-dialog"),"Assignment production CSS exists");
console.log("VISUAL_CSS_MANIFEST",JSON.stringify(manifest));
const fixture = path.join(root, "scripts/fixtures/assignment-493-ports.tsx");
const compiled = await build({
  entryPoints: ["scripts/fixtures/assignment-approved-493.tsx"], bundle: true, write: false, platform: "browser", format: "iife", loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"development"' },
  plugins: [{ name: "local-store-adapters", setup(builder) {
    builder.onResolve({ filter: /\/(?:context\/(?:AppContext|CompanyContext)|contexts\/AutomaticOperationsProvider|components\/common\/StableImage)$/ }, () => ({ path: fixture }));
  } }],
});
const js = compiled.outputFiles.find(file => file.path.endsWith(".js"))?.text || compiled.outputFiles[0].text;
const html = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' + manifest.assets.map(asset=>'<link rel="stylesheet" href="/'+asset+'">').join("") + '</head><body><div id="root"></div><script src="/app.js"></script></body></html>';
const server = createServer((request, response) => {
  const pathname = new URL(request.url, "http://127.0.0.1").pathname;
  if (pathname === "/fixture-avatar.png") { response.writeHead(200, { "Content-Type": "image/png" }); return response.end(fs.readFileSync("scripts/fixtures/central-management/avatar.png")); }
  if (pathname.startsWith("/assets/")) {
    const relative=pathname.slice(1),file=[path.join(root,"dist",relative),path.join(root,"public",relative)].find(p=>fs.existsSync(p)&&fs.statSync(p).isFile());
    if(!file){response.writeHead(404);return response.end("Missing compiled asset");}
    const type=pathname.endsWith(".css")?"text/css":pathname.endsWith(".woff2")?"font/woff2":pathname.endsWith(".woff")?"font/woff":"application/octet-stream";
    response.writeHead(200,{"Content-Type":type});return response.end(fs.readFileSync(file));
  }
  const [type, body] = pathname === "/app.js" ? ["text/javascript", js] : pathname === "/styles.css" ? ["text/css", css] : ["text/html", html];
  response.writeHead(200, { "Content-Type": type }); response.end(body);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await playwright.chromium.launch({ headless: true, ...(process.env.NVU_CHROMIUM_EXECUTABLE ? { executablePath: process.env.NVU_CHROMIUM_EXECUTABLE } : {}), args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const mode=process.env.NVU_VISUAL_INPUT||"mouse";
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor:1,isMobile:mode==="touch",hasTouch:mode==="touch" });
  let remoteRequests = 0;
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    remoteRequests++; return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto(origin);
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const reset = async (options = {}) => {
    await page.evaluate(options => window.__assignment493.reset(options), options);
    await page.getByRole("heading", { name: "Encaminhar trabalho", exact: true }).waitFor();
    await settle();
  };
  const run = async (name, action) => { await action(); results.push({ name, result: "PASS" }); console.log("PASS " + name); };
  const open = async (type) => {
    await page.getByRole("button", { name: type === "contract" ? /^(Selecionar|Alterar) operação/ : /^(Selecionar|Alterar) veículo/ }).click();
    await page.getByRole("dialog").waitFor();
    await settle();
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), "SECTION", "Opening a picker focuses the dialog, not an input");
    assert.equal(await page.locator(".nvu-assign-picker-dialog input:focus").count(), 0, "No automatic search focus / mobile keyboard trigger");
  };
  const choose = async (type, name) => {
    await open(type);
    await page.getByRole("radio", { name, exact: true }).click();
    await page.getByRole("button", { name: type === "contract" ? "Usar operação" : "Usar veículo", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
  };


  const output="verification/foundation/assignment-"+mode;
  fs.mkdirSync(output,{recursive:true});
  const cases=[[320,568],[393,873],[800,900],[740,390],[915,412],[964,434],[1366,600],[1280,720],[1920,1080],[393,873]];
  async function inspectForm(){
    return page.evaluate(()=>{
      const q=s=>document.querySelector(s),b=e=>e.getBoundingClientRect().toJSON(),style=e=>getComputedStyle(e);
      const panel=q(".nvu-assignment-panel"),content=q(".nvu-assignment-content"),fields=[...q(".nvu-assignment-content").querySelectorAll(".nvu-assignment-field")],drivers=q(".nvu-assignment-drivers"),select=q(".nvu-assignment-select"),footer=q(".nvu-assignment-footer"),header=q(".nvu-admin-header");
      return {panel:b(panel),content:b(content),fields:fields.map(b),drivers:b(drivers),footer:b(footer),header:b(header),
        display:style(content).display,columns:style(content).gridTemplateColumns,border:parseFloat(style(panel).borderTopWidth),radius:parseFloat(style(panel).borderTopLeftRadius),selectDisplay:style(select).display,selectHeight:b(select).height,documentWidth:document.documentElement.scrollWidth,overflow:panel.scrollWidth-panel.clientWidth,driversCount:drivers.querySelectorAll("input").length,styleSheets:[...document.styleSheets].map(s=>s.href)};
    });
  }
  function formFailures(g,w,h){
    const f=[];
    if(g.display!=="grid"||g.selectDisplay!=="flex"||g.border<1||g.radius<8||g.selectHeight<35)f.push("missing component styling");
    if(g.documentWidth>w+2||g.panel.left< -1||g.panel.right>w+1||g.overflow>3)f.push("horizontal overflow");
    if(g.panel.top<g.header.bottom-1||g.driversCount!==2)f.push("header or content missing");
    if(w>h&&w>=640){
      if(g.panel.width>1002||g.fields.some(x=>x.right>g.drivers.left+1)||Math.abs(g.fields[0].top-g.drivers.top)>2)f.push("horizontal composition");
    }else if(g.drivers.top<g.fields[1].bottom-1)f.push("portrait composition");
    return f;
  }
  // Negative control: the screenshot defect must actually fail the contract.
  await reset({dark:true});
  await page.evaluate(()=>{for(const s of document.styleSheets)s.disabled=true;});
  const broken=await inspectForm();
  assert(formFailures(broken,412,915).includes("missing component styling"),"Unstyled form must be rejected");
  await page.evaluate(()=>{for(const s of document.styleSheets)s.disabled=false;});
  await settle();
  console.log("VISUAL_NEGATIVE_CONTROL_PASS",mode);
  for(const [i,[w,h]] of cases.entries())for(const dark of [false,true]){
    const name=w+"x"+h+"-"+(dark?"dark":"light")+"-"+i;
    const record={name,failures:[],screens:[]};
    try{
      await page.setViewportSize({width:w,height:h});await reset({dark});await page.evaluate(()=>document.fonts.ready);
      const form=await inspectForm();record.form=form;record.failures.push(...formFailures(form,w,h));
      await page.screenshot({path:output+"/"+name+"-form.png",animations:"disabled"});record.screens.push("form");
      // Trial click checks reachability, not just element existence.
      for(const type of ["contract","vehicle"]){
        await open(type);
        const picker=await page.locator(".nvu-assign-picker-dialog").evaluate(n=>{
          const b=e=>e.getBoundingClientRect().toJSON(),q=s=>n.querySelector(s),style=e=>getComputedStyle(e);
          const list=q(".nvu-assign-picker-list"),footer=q("footer"),choice=q(".nvu-assignment-choice");
          return {panel:b(n),list:b(list),footer:b(footer),choice:b(choice),display:style(n).display,choiceDisplay:style(choice).display,border:parseFloat(style(choice).borderTopWidth),overflow:n.scrollWidth-n.clientWidth,scroll:style(list).overflowY};
        });
        record[type]=picker;
        if(picker.display!=="flex"||picker.choiceDisplay!=="grid"||picker.border<1||picker.scroll!=="auto")record.failures.push(type+" missing picker styling");
        if(picker.panel.left< -1||picker.panel.right>w+1||picker.footer.bottom>h+1||picker.list.height<30||picker.overflow>3||picker.list.bottom>picker.footer.top+1)record.failures.push(type+" picker geometry");
        await page.screenshot({path:output+"/"+name+"-"+type+".png",animations:"disabled"});record.screens.push(type);
        await page.getByRole("radio").first().click();
        await page.getByRole("button",{name:type==="contract"?"Usar operação":"Usar veículo",exact:true}).click();
        await page.getByRole("dialog").waitFor({state:"detached"});
      }
      await page.getByRole("checkbox",{name:"Selecionar David Canto",exact:true}).check();
      const submit=page.getByRole("button",{name:"Encaminhar trabalho",exact:true});
      assert(await submit.isEnabled());
      await submit.click({trial:true});
      await page.screenshot({path:output+"/"+name+"-selected.png",animations:"disabled"});record.screens.push("selected");
      // All stores are fixtures. No operational write or backend request.
      await submit.click();await page.locator("#assignment-return").waitFor();
      assert.equal((await page.evaluate(()=>window.__assignment493.calls())).length,1);
    }catch(e){record.failures.push(String(e));await page.screenshot({path:output+"/"+name+"-failure.png"}).catch(()=>{});}
    results.push(record);console.log("VISUAL_ASSIGNMENT_CASE",mode,name,JSON.stringify(record.failures));
    if(await page.getByRole("dialog").count())await page.keyboard.press("Escape");
  }
  fs.writeFileSync(output+"/results.json",JSON.stringify({mode,manifest,results,errors,remoteRequests},null,2));
  assert.equal(results.length,20);assert.deepEqual(errors,[]);assert.equal(remoteRequests,0);
  assert(results.every(r=>r.failures.length===0&&r.screens.length===4),"Assignment visual gate failed");
  console.log("VISUAL_ASSIGNMENT_PASS",mode,results.length);
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
