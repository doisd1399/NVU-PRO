import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';

const dom = new JSDOM('<div id="root"></div>', {pretendToBeVisual:true});
for(const key of ['window','document','navigator']) Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
let horizontal=true, reduced=false, serial=0;
const frames=new Map();
window.matchMedia=q=>({matches:q.includes('reduced-motion')?reduced:horizontal,addEventListener(){},removeEventListener(){}});
globalThis.requestAnimationFrame=window.requestAnimationFrame=callback=>{frames.set(++serial,callback);return serial};
globalThis.cancelAnimationFrame=window.cancelAnimationFrame=id=>frames.delete(id);
const output=path.resolve('node_modules/.cache/nvu-audit/adaptive-motion.mjs');
await fs.mkdir(path.dirname(output),{recursive:true});
await build({stdin:{contents:"export {AnimatedMetric} from './src/components/common/AnimatedMetric'; export {OperationProgressBar} from './src/components/common/OperationProgressBar'; export {PremiumProgress} from './src/components/common/PremiumProgress';",resolveDir:process.cwd(),loader:'tsx'},outfile:output,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const {AnimatedMetric,OperationProgressBar,PremiumProgress}=await import(pathToFileURL(output).href);
const root=createRoot(document.getElementById('root'));
const render=async value=>act(async()=>root.render(React.createElement(AnimatedMetric,{value})));
const step=async time=>act(async()=>{const pending=[...frames.values()];frames.clear();for(const callback of pending)callback(time)});
const metric=()=>document.querySelector('.nvu-animated-metric');
// 1.0.692: 2000 ms with a calm sine ease-out, the same curve for numbers and bars; every visit counts from zero,
// a value that changes while the page is open counts from the value on screen.
await render('R$ 1.000,00');
assert.equal(metric().dataset.displayValue,'R$ 0,00');
assert.equal(metric().textContent,'R$ 1.000,00','the exact final amount remains accessible/copyable');
await step(0);await step(1000);
assert.equal(metric().dataset.displayValue,'R$ 707,11','halfway (1000 of 2000 ms) eases out with the sine curve');
await step(1700);assert.equal(metric().dataset.displayValue,'R$ 972,37','still counting at 1700 ms');
await step(2000);assert.equal(metric().dataset.displayValue,'R$ 1.000,00');
assert.equal(frames.size,0,'no animation loop remains after completion');
await render(29);assert.equal(metric().dataset.displayValue,'0','a different kind of value starts from zero');
await step(0);await step(2000);assert.equal(metric().dataset.displayValue,'29');
reduced=true;await render('R$ 24,90');assert.equal(metric().dataset.displayValue,'R$ 24,90');assert.equal(frames.size,0);
reduced=false;horizontal=false;await render(42);assert.equal(metric().dataset.displayValue,'0','portrait counts up too (1.0.691)');
assert.equal(metric().dataset.animating,'true');
await step(0);await step(1000);assert.equal(metric().dataset.displayValue,'30','portrait uses the same calm timing');
await step(2000);assert.equal(metric().dataset.displayValue,'42');assert.equal(metric().dataset.animating,'false');assert.equal(frames.size,0);
// 1.0.693: in portrait the Central numbers use gradient text (background-clip:text). An absolutely positioned ::after is left out of that
// clip and the count-up became invisible, so the count and the final value must share one in-flow grid cell. The final value stays in the page
// text (innerText/copy) but with font-size 0, so it leaves the gradient mask; an invisible ::before with the same value reserves the width.
{const css=await fs.readFile(path.resolve('src/styles/AdaptiveWorkspace.css'),'utf8');
 const rule=sel=>(css.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s*\\{([^}]*)\\}'))||[])[1]||'';
 assert.match(rule('.nvu-animated-metric {'.slice(0,-2)),/display:\s*inline-grid/,'metric is an inline grid');
 const fin=rule('.nvu-animated-metric[data-animating="true"] > span');assert.match(fin,/font-size:\s*0/,'final value leaves the gradient mask with font-size 0');assert.doesNotMatch(fin,/visibility|display:\s*none/,'final value stays in the page text while counting');
 const reserve=rule('.nvu-animated-metric[data-animating="true"]::before');assert.match(reserve,/content:\s*attr\(aria-label\)/);assert.match(reserve,/visibility:\s*hidden/);assert.match(reserve,/grid-area:\s*1\s*\/\s*1/,'final width reserved in the same cell');
 const after=rule('.nvu-animated-metric[data-animating="true"]::after');
 assert.match(after,/grid-area:\s*1\s*\/\s*1/,'count shares the final value cell');assert.doesNotMatch(after,/position:\s*absolute/,'count stays in flow so gradient text paints it');}
await render(50);assert.equal(metric().dataset.displayValue,'42','a new value in the same visit counts from the one on screen, not from zero');
await step(0);await step(1000);assert.equal(metric().dataset.displayValue,'48');await step(2000);assert.equal(metric().dataset.displayValue,'50');
await act(async()=>root.render(React.createElement('div',null)));
await render(50);assert.equal(metric().dataset.displayValue,'0','a new visit (remount) counts again from zero');
await step(0);await step(2000);assert.equal(metric().dataset.displayValue,'50');assert.equal(frames.size,0);
const fill=()=>document.querySelector('#root > div > div');
await act(async()=>root.render(React.createElement(OperationProgressBar,{percent:0})));
await step(0);await step(16);
assert.match(fill().style.transform,/scaleX\(0\)/,'zero deliveries must show an empty bar');
await act(async()=>root.render(React.createElement(OperationProgressBar,{percent:80})));
assert.match(fill().style.transform,/scaleX\(0.8\)/,'a new delivery in the same visit grows the bar from where it is');
assert.equal(fill().style.transitionDuration,'2000ms');
await act(async()=>root.render(React.createElement('div',null)));
await act(async()=>root.render(React.createElement(OperationProgressBar,{percent:80})));
assert.match(fill().style.transform,/scaleX\(0\)/,'a new visit paints the bar empty first');
assert.equal(fill().style.transitionDuration,'0ms','returning to zero is instant, never a backwards slide');
await step(0);await step(16);
assert.match(fill().style.transform,/scaleX\(0.8\)/);assert.equal(fill().style.transitionDuration,'2000ms');
assert.match(fill().style.transitionTimingFunction,/cubic-bezier\(0.61, 1, 0.88, 1\)/,'bars use the same sine curve as the numbers');
await act(async()=>root.render(React.createElement(PremiumProgress,{percent:58})));
const premium=()=>document.querySelector('.nvu-premium-progress');
assert.equal(premium().dataset.motion,'run');assert.equal(premium().style.getPropertyValue('--nvu-progress-from'),'0');assert.equal(premium().style.width,'58%');
await act(async()=>root.render(React.createElement(PremiumProgress,{percent:80})));
assert.equal(premium().style.getPropertyValue('--nvu-progress-from'),String(58/80),'the goal bar grows from the previous value in the same visit');
await act(async()=>root.unmount());assert.equal(frames.size,0);dom.window.close();
console.log('ADAPTIVE_MOTION_PASS: 2000 ms sine count-up; per-visit replay; in-visit continuation; reduced motion; portrait; gradient-safe count; bars without backwards slide; goal bar; cleanup.');
