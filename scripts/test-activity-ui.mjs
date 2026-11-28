// Ícone de "carregando" no navegador real: não pisca em ação rápida, aparece e permanece em ação lenta, fica no topo
// centralizado, não bloqueia toques, some ao terminar (também em erro) e não conta sem rede.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { build } from 'esbuild';
import { chromium } from 'playwright';
const root = path.resolve(import.meta.dirname, '..');
const cssDir = path.join(root, 'dist/assets');
assert(fs.existsSync(cssDir), 'Build the real CSS before the browser test.');
const css = fs.readdirSync(cssDir).filter(n => n.endsWith('.css')).map(n => fs.readFileSync(path.join(cssDir, n), 'utf8')).join('\n');
const source = `import React from 'react';import {createRoot} from 'react-dom/client';
import {ActivityIndicator} from './src/components/common/ActivityIndicator';import {trackActivity} from './src/lib/activity';
window.__release=[];window.__result='';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function App(){return <div className="nvu-workspace-shell nvu-native-android" style={{paddingTop:60}}>
  <button id="fast" onClick={()=>{trackActivity(wait(80))}}>rapida</button>
  <button id="slow" onClick={()=>{trackActivity(new Promise(r=>window.__release.push(r)))}}>lenta</button>
  <button id="fail" onClick={()=>{trackActivity(new Promise((_,rej)=>window.__release.push(()=>rej(new Error('boom'))))).catch(e=>{window.__result=e.message})}}>falha</button>
  <ActivityIndicator/></div>;}
createRoot(document.getElementById('root')).render(<App/>);`;
const bundled = await build({ stdin: { contents: source, loader: 'tsx', resolveDir: root }, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic', loader: { '.css': 'empty' }, define: { 'process.env.NODE_ENV': '"test"' } });
const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}\n${fs.readFileSync(path.join(root, 'src/components/common/ActivityIndicator.css'), 'utf8')}</style><body><div id="root"></div><script>${bundled.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</scr` + `ipt></body></html>`;
const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || process.env.NVU_CHROMIUM_EXECUTABLE;
const output = path.join(root, 'qa/results/activity-ui'); fs.mkdirSync(output, { recursive: true });
let browser;
try { browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] }); }
catch (error) {
  await new Promise(resolve => server.close(resolve));
  if (/socket\(\) failed: Operation not permitted|Executable doesn't exist/.test(String(error))) { fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify({ status: 'BLOCKED', reason: String(error) }, null, 2)); console.error('ACTIVITY_UI_BLOCKED'); process.exit(0); }
  throw error;
}
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 } });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage(); const errors = []; page.on('pageerror', e => { errors.push(e.message); console.error('PAGE_ERROR', e.message); }); page.on('console', m => { if (m.type() === 'error') console.error('CONSOLE', m.text()); });
  await page.goto(origin);
  const ind = page.getByTestId('activity-indicator'), busy = async () => (await ind.getAttribute('data-busy')) === 'true';
  // 1) ação rápida: nunca aparece
  await page.click('#fast'); let seen = false; const t0 = Date.now(); while (Date.now() - t0 < 700) { if (await busy()) seen = true; await page.waitForTimeout(25); }
  assert.equal(seen, false, 'ação rápida (80 ms) não pode piscar o ícone');
  // 2) ação lenta: some no começo, aparece, permanece, e fica um mínimo depois de terminar
  await page.click('#slow'); await page.waitForTimeout(90); assert.equal(await busy(), false, 'não aparece nos primeiros 90 ms');
  await page.waitForFunction(() => document.querySelector('[data-testid=activity-indicator]').dataset.busy === 'true', null, { timeout: 1500 });
  const box = await ind.boundingBox();
  assert(box.width <= 32 && box.height <= 32, `discreto: ${JSON.stringify(box)}`);
  assert(Math.abs(box.x + box.width / 2 - 195) <= 1.5, `centralizado: ${JSON.stringify(box)}`);
  assert(box.y >= 0 && box.y + box.height <= 60, `na altura da barra do topo: ${JSON.stringify(box)}`);
  assert.equal(await ind.evaluate(el => getComputedStyle(el).pointerEvents), 'none', 'não bloqueia toques');
  assert.match(await ind.textContent(), /Processando/, 'texto para leitor de tela');
  await page.screenshot({ path: path.join(output, 'indicador-ligado.png'), clip: { x: 0, y: 0, width: 390, height: 120 } });
  const shownAt = Date.now(); await page.evaluate(() => window.__release.shift()()); await page.waitForTimeout(150);
  assert.equal(await busy(), true, 'não some na hora (evita piscar)');
  await page.waitForFunction(() => document.querySelector('[data-testid=activity-indicator]').dataset.busy === 'false', null, { timeout: 2000 });
  // 3) erro: quem chamou ainda recebe o erro; o ícone some
  await page.click('#fail'); await page.waitForFunction(() => document.querySelector('[data-testid=activity-indicator]').dataset.busy === 'true', null, { timeout: 1500 });
  await page.evaluate(() => window.__release.shift()());
  await page.waitForFunction(() => document.querySelector('[data-testid=activity-indicator]').dataset.busy === 'false', null, { timeout: 2500 });
  assert.equal(await page.evaluate(() => window.__result), 'boom', 'o erro continua chegando a quem chamou');
  // 4) sem rede: a ação nem conta (fica na fila local do app)
  await context.setOffline(true); await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { value: false, configurable: true }); });
  await page.click('#slow'); await page.waitForTimeout(600); assert.equal(await busy(), false, 'offline: sem ícone preso');
  await page.evaluate(() => { while (window.__release.length) window.__release.shift()(); });
  assert.deepEqual(errors, []);
  console.log('ACTIVITY_UI_PASS: rápida não pisca, lenta aparece/permanece/some, posição discreta no topo, erro propagado, offline sem ícone.');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
