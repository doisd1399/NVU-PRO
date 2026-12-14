import fs from 'node:fs/promises';
import path from 'node:path';
import postcss from 'postcss';
const out='verification/foundation';
await fs.mkdir(out,{recursive:true});
async function walk(dir){
 const entries=await fs.readdir(dir,{withFileTypes:true});
 return (await Promise.all(entries.map(e=>e.isDirectory()?walk(path.join(dir,e.name)):path.join(dir,e.name)))).flat();
}
const files=(await walk('src')).filter(p=>p.endsWith('.css'));
const findings=[], owners=new Map(), failures=[];
for(const file of files){
 const raw=await fs.readFile(file,'utf8');
 let root;
 try{root=postcss.parse(raw,{from:file});}catch(e){failures.push({file,error:String(e)});continue;}
 root.walkDecls(d=>{
  const selector=d.parent.selector||'';
  const contexts=[];
  for(let p=d.parent;p;p=p.parent)if(p.type==='atrule')contexts.push('@'+p.name+' '+p.params);
  const types=[];
  if(d.important)types.push('important');
  if(/^(?:height|max-height|min-height|width|max-width|min-width)$/.test(d.prop)&&/\b\d+px\b/.test(d.value))types.push('fixed-size-candidate');
  if(/^(?:top|bottom|left|right|margin(?:-.+)?|inset(?:-.+)?)$/.test(d.prop)&&/(?:^|\s)-\d+px/.test(d.value))types.push('negative-offset');
  if(d.prop.startsWith('overflow')&&/\b(?:hidden|clip)\b/.test(d.value))types.push('clipping-candidate');
  if(contexts.some(c=>c.includes('pointer: coarse')))types.push('touch-specific');
  if(d.prop==='position'&&/fixed|absolute/.test(d.value))types.push('positioned-candidate');
  if(types.length)findings.push({file,line:d.source?.start?.line,selector,property:d.prop,value:d.value,contexts,types});
  if(selector&&/^(?:height|width|padding|margin|gap|display|position|overflow|grid-template-columns|max-height|max-width|min-height|min-width)$/.test(d.prop)){
   const key=selector.trim()+' | '+d.prop;
   const group=owners.get(key)||[];group.push({file,line:d.source?.start?.line,value:d.value,contexts,important:d.important});owners.set(key,group);
  }
 });
}
const repeated=[...owners.entries()].filter(([,v])=>new Set(v.map(x=>x.file)).size>1).map(([key,locations])=>({key,locations}));
const counts={};
for(const f of findings)for(const t of f.types)counts[t]=(counts[t]||0)+1;
const report={note:'Static review candidates, not proven defects. Different media conditions may be intentional.',files:files.length,counts,findings,repeated,parseFailures:failures};
await fs.writeFile(out+'/css-audit.json',JSON.stringify(report,null,2));
console.log('FOUNDATION_CSS_AUDIT',JSON.stringify({files:files.length,counts,repeated:repeated.length,parseFailures:failures.length}));
if(failures.length)process.exitCode=1;
