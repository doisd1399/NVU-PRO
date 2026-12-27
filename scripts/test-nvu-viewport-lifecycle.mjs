import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Exercise the actual subscription functions used by useSyncExternalStore, with
// deterministic Android event bursts, delayed viewport settles and remounts.
const source = fs.readFileSync('src/hooks/useLandscapeWorkspace.ts','utf8');
const js = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const events = new Map(), frames = new Map(), timers = new Map();
let next = 0, matches = false;
const target = tag => ({
  addEventListener(name,fn) {
    const key = tag+':'+name;
    if (!events.has(key)) events.set(key,new Set());
    events.get(key).add(fn);
  },
  removeEventListener(name,fn) { events.get(tag+':'+name)?.delete(fn); }
});
const browser = {
  ...target('window'), visualViewport:target('visual'),
  matchMedia: q=>({...target(q),get matches(){return matches;}}),
  requestAnimationFrame(fn){frames.set(++next,fn);return next;},
  cancelAnimationFrame(id){frames.delete(id);},
  setTimeout(fn,ms){assert.equal(ms,220);timers.set(++next,fn);return next;},
  clearTimeout(id){timers.delete(id);}
};
const api = {};
vm.runInNewContext(js,{exports:api,window:browser,require:name=>{
  if (name==='@capacitor/core') return {Capacitor:{isNativePlatform:()=>false}};
  if (name==='../lib/mobileWebRuntime') return {isMobileWebAndroidLike:()=>false};
  assert.equal(name,'react');
  return {useSyncExternalStore:(subscribe,read)=>({subscribe,read})};
}});
const emit = key=>{for(const fn of events.get(key)??[]) fn();};
const flush = map=>{const pending=[...map.values()];map.clear();for(const fn of pending) fn();};
const listeners = ()=>[...events.values()].reduce((n,s)=>n+s.size,0);
for(let cycle=0;cycle<20;cycle++) {
  matches=false;
  const seen = Array.from({length:120},()=>[]);
  const off = seen.map((values,i)=>{
    const store = i%2 ? api.useHorizontalLayout() : api.useLandscapeWorkspace();
    return store.subscribe(()=>values.push(store.read()));
  });
  const start = next;
  for(let i=0;i<100;i++)emit('window:nvu:viewport-insets');
  if(!cycle) console.log('VIEWPORT_BURST', {listeners:listeners(),frames:frames.size,timers:timers.size,scheduled:next-start});
  assert.equal(listeners(),10);
  assert.equal(frames.size,2);
  assert.equal(timers.size,2);
  assert.equal(next-start,202);
  matches=true;flush(frames);
  off[0]();off[0]();
  matches=false;flush(timers);
  assert.deepEqual(seen[0],[true]);
  for(const values of seen.slice(1))assert.deepEqual(values,[true,false]);
  for(const key of ['window:resize','visual:resize','window:orientationchange']) {
    emit(key);assert.equal(frames.size,2);assert.equal(timers.size,2);
  }
  off.forEach(stop=>stop());
  assert.equal(listeners()+frames.size+timers.size,0);
}
console.log('VIEWPORT_CLEANUP_PASS 20 x 120');
