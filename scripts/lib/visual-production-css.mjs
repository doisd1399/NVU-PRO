// Use Vite's actual dependency graph, not guessed chunk names or source CSS fallbacks.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
export function productionCss(route, {dist="dist"}={}) {
  const manifest=JSON.parse(fs.readFileSync(path.join(dist,".vite/manifest.json"),"utf8"));
  const entry=Object.keys(manifest).find(k=>manifest[k].isEntry && (k==="index.html"||k.endsWith("/main.tsx"))) || Object.keys(manifest).find(k=>manifest[k].isEntry);
  assert(entry,"Vite entry missing");
  let key=Object.keys(manifest).find(k=>k===route||manifest[k].src===route);
  let resolution="manifest-source";
  if(!key){
    const modulePath=path.join(dist,".vite/nvu-visual-modules.json");
    assert(fs.existsSync(modulePath),"Missing compiled module map for "+route);
    const modules=JSON.parse(fs.readFileSync(modulePath,"utf8"));
    const files=modules[route]||[];
    assert.equal(files.length,1,"Expected exactly one compiled chunk for "+route+": "+JSON.stringify(files));
    const matches=Object.keys(manifest).filter(k=>manifest[k].file===files[0]);
    assert.equal(matches.length,1,"Compiled chunk missing or ambiguous in Vite manifest: "+files[0]);
    key=matches[0];resolution="compiled-module-map";
  }
  const visited=new Set(),files=new Set();
  function walk(k){
    if(visited.has(k))return;visited.add(k);
    const chunk=manifest[k];assert(chunk,"Missing dependency "+k);
    for(const dep of chunk.imports||[])walk(dep);
    for(const css of chunk.css||[])files.add(css);
    if(chunk.file?.endsWith(".css"))files.add(chunk.file);
  }
  walk(entry);
  // Preserve entry CSS links even when a CSS-only chunk is separate.
  const html=fs.readFileSync(path.join(dist,"index.html"),"utf8");
  for(const tag of html.match(/<link\b[^>]*>/g)||[]){
    if(!/\brel=["']stylesheet["']/.test(tag))continue;
    const href=tag.match(/\bhref=["']([^"']+)["']/)?.[1];
    if(href)files.add(href.replace(/^\.?\//,""));
  }
  walk(key);
  assert(files.size,"No compiled styles");
  const assets=[...files];
  for(const file of assets)assert(fs.statSync(path.join(dist,file)).size>0,"Empty stylesheet "+file);
  return {route,entry,key,resolution,assets};
}
