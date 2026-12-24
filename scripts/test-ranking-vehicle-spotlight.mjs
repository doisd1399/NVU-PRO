// Run after npm run build. Real podium, timer, prefetch hook and production styles.
// Only the photo store, participant lookup and avatar are replaced with local fixtures.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

const assets = await fs.readdir("dist/assets");
const css = (await Promise.all(["index", "GestaoPortrait", "RankingGlobal"].map(async prefix => {
  const file = assets.find(name => name.startsWith(prefix + "-") && name.endsWith(".css"));
  return fs.readFile("dist/assets/" + file, "utf8");
}))).join("\n");
const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import { createRoot } from "react-dom/client";
    import { useLayoutEffect, useState } from "react";
    import { syncRouteStateAttrs } from "./src/lib/routeStateAttrs";
    import Podium from "./src/components/RankingPremiumPodium";
    import { useRankingVehiclePhotoPrefetch } from "./src/hooks/useRankingVehiclePhotoPrefetch";
    const items = ["Sofia Alves", "Tiago Moura", "Ana Costa"].map((name,i) =>
      ({ id:String(i+1), name, companyId:"demo", trips:3-i }));
    function Fixture() {
      const [mode,setMode] = useState("all");
      window.scenario = setMode;
      // Como a marca da gestão no app (GestaoThemeMarker): publica o estado da página ativa (lib/routeStateAttrs).
      useLayoutEffect(() => { syncRouteStateAttrs(); });
      const photos = useRankingVehiclePhotoPrefetch(items,{viewerId:mode,simulatorId:"demo"}, mode !== "company");
      // 1.0.716: o Empresarial usa o mesmo slide, com a capa de cada empresa (useRankingCompanyCoverPrefetch).
      const covers = new Map(items.map(item => [item.id, { src:"data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="100%" height="100%" fill="navy"/></svg>'), name:item.trips+" viagens", revision:"capa"+item.id }]));
      return <div className="nvu-ranking-page nvu-gamer-ranking nvu-gx-scope" data-gx-root="portrait">
        <i data-gx="portrait" />
        <div className="nvu-gamer-controls"><button className="nvu-gamer-filter-summary">Dezembro</button></div>
        <div className="nvu-gamer-content">
          <div className="nvu-gamer-top-title"><strong>Top 3</strong><span>Destaques do período</span></div>
          <Podium items={items} photos={mode==="company"?covers:photos} viewerId={mode} suspended={mode==="modal"}
            assetType={mode==="company"?"company":"driver"} formatCurrency={()=>"R$ 10"}
            onOpen={(item,rank)=>{window.opened=[item.id,rank];setMode("modal");}} />
          <div id="standings">Classificação</div>
        </div>
      </div>;
    }
    createRoot(document.getElementById("root")).render(<Fixture />);
  ` },
  bundle:true, write:false, jsx:"automatic", loader:{".css":"empty"},
  plugins:[{name:"fixtures", setup(plugin) {
    plugin.onLoad({filter:/\/(StableImage|vehiclePhotoIdentity|currentOperation|vehiclePhotoService|vehiclePhotoStore|vehiclePhotoIdentitySnapshot|useRankingParticipantVehicle)\.tsx?$/},
      () => ({loader:"tsx",contents:`
        export const StableImage=({wrapperClassName})=><span className={wrapperClassName}>NVU</span>;
        export const resolveVehiclePhotoOperationSimulatorId=()=>"demo",operationAssignmentTimestamp=()=>0;
        export const readVehiclePhotoIdentitySnapshot=()=>null,clearVehiclePhotoIdentitySnapshot=()=>{},
          writeVehiclePhotoIdentitySnapshot=()=>{},getVehiclePhotoRecord=async()=>null;
        export async function readRankingParticipantVehicle(id,companyId,scope){
          return {operation:{id,vehicleId:scope.viewerId+id},vehicle:{name:"Modelo "+id}};
        }
        export const vehiclePhotoService={async load({userId,vehicleId}){
          if(vehicleId.startsWith("none"))return null;
          const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+(userId==="3"?100:400)+'" height="200"><rect width="100%" height="100%" fill="teal"/></svg>';
          return {revision:vehicleId,imageDataUrl:vehicleId==="broken2"?"data:,invalid":"data:image/svg+xml,"+encodeURIComponent(svg)};
        }};
      `}));
  }}]
});
const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
try {
  const page = await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*",route=>route.abort());
  await page.clock.install();
  await page.setContent('<html class="dark"><style>'+css+'</style><body><div id="root"></div></body></html>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const podium=page.getByTestId("ranking-premium-podium");
  await podium.waitFor({timeout:4000});
  const y=await page.locator("#standings").evaluate(el=>el.getBoundingClientRect().y);
  const current=page.locator('.nvu-spotlight-slide[data-phase="show"]');
  const advance=async (ms,rank=0)=>{
    await page.clock.runFor(ms);
    await page.waitForTimeout(40);
    assert.equal(await current.count(),rank?1:0);
    assert.equal(await page.locator("#standings").evaluate(el=>el.getBoundingClientRect().y),y);
    if(rank) assert.match(await current.innerText(),new RegExp(rank+"º LUGAR.*MODELO "+rank,"is"));
  };
  const change=async mode=>{
    await page.evaluate(mode=>window.scenario(mode),mode);
    await page.waitForTimeout(50);
    await advance(1100);
  };
  assert.equal(await page.locator(".nvu-gamer-filter-summary").evaluate(el=>getComputedStyle(el).clipPath),"none");
  await advance(1100);
  await page.locator(".nvu-spotlight-vehicle").last().waitFor({state:"attached",timeout:3000});
  // 1.0.715: pódio por 3,2 s (abertura, entre veículos e entre voltas); cada veículo 0,9 + 3,2 s e saída de 0,9 s.
  for(const rank of [1,2,3]){
    await advance(rank===1?2200:3250,rank);
    await advance(4200);
    await advance(1000);
    assert.equal(await podium.locator(".nvu-podium-scene").evaluate(el=>el.inert),false);
  }
  await advance(3250,1);
  await current.locator(".nvu-spotlight-toggle").evaluate(el=>el.click());
  await advance(8000,1);
  await current.locator(".nvu-spotlight-toggle").evaluate(el=>el.click());
  await advance(4700);
  await advance(1000);
  await advance(3250,2);
  await current.locator(".nvu-spotlight-driver").evaluate(el=>el.click());
  await advance(1000);
  assert.deepEqual(await page.evaluate(()=>window.opened),["2",2]);
  await change("broken");
  await advance(2200,1);
  await advance(4200);
  await advance(1000);
  await advance(3250,3);
  assert.equal(await current.getAttribute("data-portrait"),"true");
  await page.emulateMedia({reducedMotion:"reduce"});
  await advance(9000);
  await page.emulateMedia({reducedMotion:"no-preference"});
  await change("none");
  await advance(9000);
  await change("company");
  await page.clock.runFor(2200);
  await page.waitForTimeout(40);
  assert.equal(await current.count(),1);
  assert.match(await current.innerText(),/1º LUGAR.*SOFIA ALVES.*3 VIAGENS/is);
  assert.match(await current.locator(".nvu-spotlight-vehicle").getAttribute("src"),/fill%3D%22navy/);
  assert.deepEqual(errors,[]);
  console.log("PASS ranking: order, loop, stable layout, pause/resume, profile, broken and missing photos, reduced motion, companies with their covers");
} finally { await browser.close(); }
