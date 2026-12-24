// 1.0.716 B151: a página retida volta na posição em que foi deixada.
// Regressão da B150: a rolagem salva era aplicada enquanto a página nova ainda estava estacionada
// (content-visibility: hidden, sem altura no documento) e o navegador cortava a posição (voltava ao topo).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
let playwright;try{playwright=await import('playwright');}catch{playwright=await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES,'playwright/index.mjs')).href);}
const root=process.cwd();
const css=await fs.readFile(path.join(root,'src/index.css'),'utf8');
// Só as regras de estacionamento das páginas retidas (o restante do CSS do app depende do Tailwind).
const park=css.slice(css.indexOf('[data-nvu-park="ready"]'));
const parkRules=park.slice(0,park.indexOf('}',park.indexOf('[data-nvu-park="warm"]'))+1);
const bundle=await build({stdin:{resolveDir:root,sourcefile:'scroll-restore-ui.tsx',loader:'tsx',contents:`
import React from 'react';import {createRoot} from 'react-dom/client';import {MemoryRouter,Routes,Route,useNavigate} from 'react-router-dom';
import {RetainedWorkspaceOutlet} from './src/components/common/RetainedWorkspaceOutlet';import {WorkspaceScrollMemory} from './src/components/common/WorkspaceScrollMemory';
const Tall=({id,height}:{id:string;height:number})=> <section data-testid={id}>{Array.from({length:Math.round(height/100)},(_,i)=> <div key={i} style={{height:100,borderBottom:'1px solid #ccc'}}>{id} {i}</div>)}</section>;
function Probe(){const navigate=useNavigate();(window as any).__go=(path:string)=>navigate(path);return null;}
createRoot(document.getElementById('root')!).render(<MemoryRouter initialEntries={['/admin/fleet']}><Probe/><WorkspaceScrollMemory scope='viewer:company'/><Routes><Route path='/admin' element={<RetainedWorkspaceOutlet scope='viewer:company'/>}><Route path='fleet' element={<Tall id='fleet' height={1400}/>}/><Route path='history' element={<Tall id='history' height={6000}/>}/></Route></Routes></MemoryRouter>);
`},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const html=`<!doctype html><html><head><style>body{margin:0}${parkRules}</style></head><body><div id='root'></div><script>${bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')}</script></body></html>`;
const browser=await playwright.chromium.launch({headless:true,...(process.env.NVU_CHROMIUM_EXECUTABLE?{executablePath:process.env.NVU_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:412,height:915}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>route.fulfill({body:html,contentType:'text/html'}));await page.goto('https://nvu.test/');
 await page.getByTestId('fleet').waitFor();
 const go=async(route,id)=>{await page.evaluate(p=>window.__go(p),route);await page.getByTestId(id).waitFor({state:'visible'});await page.waitForTimeout(150);};
 const results=[];
 await go('/admin/history','history');
 for(const deep of [3200,1500,4800]){
  await page.evaluate(y=>window.scrollTo(0,y),deep);await page.waitForTimeout(120);
  assert.equal(await page.evaluate(()=>Math.round(scrollY)),deep,'setup: history scrolled');
  await go('/admin/fleet','fleet');
  const fleetY=await page.evaluate(()=>Math.round(scrollY));
  await go('/admin/history','history');
  const back=await page.evaluate(()=>Math.round(scrollY));
  results.push({deep,fleetY,back});
  assert.equal(back,deep,`Histórico deixado em ${deep} px voltou em ${back} px`);
 }
 assert.equal(await page.locator('[data-nvu-park="ready"]').count(),1,'the hidden page is parked (the scenario covers parking)');
 assert.deepEqual(errors,[]);
 await fs.mkdir('reports',{recursive:true});await fs.writeFile('reports/workspace-scroll-restore-716-ui.json',JSON.stringify({result:'PASS',results},null,2));
 console.log(JSON.stringify({result:'PASS',results}));
}finally{await browser.close();}
