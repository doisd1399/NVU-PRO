import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { build } from 'esbuild';
import { viteWorker } from './lib/vite-worker.mjs';
import { chromium } from 'playwright';
const root = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-voice-ui-'));
const cssDir = path.join(root, 'dist/assets');
assert(fs.existsSync(cssDir), 'Build the real CSS before the browser test.');
const css = fs.readdirSync(cssDir).filter(n => n.endsWith('.css')).map(n => fs.readFileSync(path.join(cssDir, n), 'utf8')).join('\n');
const source = `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {MemoryRouter,useLocation} from 'react-router-dom';
import {GlobalMenu} from './src/components/GlobalMenu';import {AssistantPageView} from './src/components/AssistantPageView';import {Routes,Route} from 'react-router-dom';
import {voiceAssistant} from './src/lib/voiceAssistant';import {assistantRuntime} from './src/lib/assistant/runtime';
window.__errors=[];window.addEventListener('error',e=>window.__errors.push(e.message));
window.Audio=class {volume=1;onended=null;onerror=null;constructor(src){this.src=src;}play(){return Promise.resolve();}pause(){}removeAttribute(){}load(){}};
const role=new URLSearchParams(location.search).get('role')==='driver'?'driver':'admin';
const NOW=Date.now(),H=3600000;
// Concluído "hoje" mesmo logo após a meia-noite (NOW-1h caía em ontem entre 00:00 e 01:00).
const TODAY0=new Date(NOW).setHours(0,0,0,0), DONE_AT=Math.max(NOW-H, TODAY0+1000);
const scope={userId:'u-qa',role,companyId:'c-qa',simulatorId:'gto',route:'/'+role};
localStorage.setItem('nvu.voice.v1.u-qa.settings',JSON.stringify({enabled:true,voice:'female',volume:.2,mode:'complete',context:true}));
voiceAssistant.setContext(scope);
assistantRuntime.configure({accountId:'u-qa',role,companyId:'c-qa',simulatorKey:'gto'},{online:()=>true,pendingSync:()=>0});
assistantRuntime.setDirectory([['d1','Caio Lima'],['d2','Ana Souza'],['d3','Bia Reis']]);
const job=(o)=>({id:'w1',companyId:'c-qa',driverId:role==='driver'?'u-qa':'d1',simulatorId:'gto',status:'active',contractName:'BLS - 30',totalDeliveries:40,progress:12,startedAt:NOW-8*H,dueAt:NOW+3*H,...o});
const rows=role==='driver'?[job({progress:4,totalDeliveries:10,startedAt:NOW-4*H,dueAt:NOW+2*H})]:[job({id:'a',contractName:'BLS - 30',dueAt:NOW-(51*H)}),job({id:'b',driverId:'d2',contractName:'Frete 031',progress:40,status:'awaiting_completion'}),job({id:'c',driverId:'d3',contractName:'Frete 044',progress:4,totalDeliveries:10,startedAt:NOW-4*H,dueAt:NOW+2*H}),job({id:'old',driverId:'d3',status:'completed',completedAt:DONE_AT,dueAt:NOW+H})];
assistantRuntime.ingest('jobs',{loaded:true,rows,synchronized:true});
if(role==='admin'){assistantRuntime.ingest('members',{loaded:true,rows:[{userId:'d1',companyId:'c-qa',status:'active',roles:['driver']},{userId:'d9',companyId:'c-qa',status:'active',roles:['driver']}]});
assistantRuntime.ingest('candidates',{loaded:true,rows:[{id:'k1',companyId:'c-qa',status:'pending',fullName:'Fulano de Tal',createdAt:NOW-50*H,primaryVehicle:'Volvo FH'}]});
assistantRuntime.ingest('partnerships',{loaded:true,rows:[]});assistantRuntime.ingest('payments',{loaded:true,rows:[]});}
function Where(){const l=useLocation();return <i id="where" hidden>{l.pathname+JSON.stringify(l.state||{})}</i>;}
function Scene(){const[open,setOpen]=useState(true);return <div className="nvu-workspace-shell nvu-native-android"><main><button onClick={()=>setOpen(true)}>Abrir menu</button></main>
<GlobalMenu profile={role==='admin'?'company':'driver'} open={open} onClose={()=>setOpen(false)} nativeAndroid={true} currentUserName='Perfil' roleLabel={role} activeRole={role} canSwitchRole={false} onSwitchRole={()=>{}} isProfileMenuOpen={false} onToggleProfile={()=>{}}
showCompanySwitch={false} onShowCompanySwitch={()=>{}} availableCompanies={[]} activeCompanyId='c-qa' onCompanySwitch={()=>{}} onProfileEdit={()=>{}} theme='light' onToggleTheme={()=>{}} onLogout={()=>{}} driverItems={role==='admin'?[]:[{path:'/driver/profile',label:'Painel',icon:()=>null}]} companyGroups={[]}/></div>;}
createRoot(document.getElementById('root')).render(<MemoryRouter><Where/><Routes><Route path='/' element={<Scene/>}/><Route path='/:base/assistente' element={<div className='nvu-workspace-shell nvu-native-android'><AssistantPageView companyName='DC Transportes' simulator='GTO'/></div>}/></Routes></MemoryRouter>);`;
const bundled = await build({ stdin: { contents: source, loader: 'tsx', resolveDir: root }, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
  loader: { '.css': 'empty' }, define: { 'process.env.NODE_ENV': '"test"', 'import.meta.env.BASE_URL': '"/"' },
  plugins: [viteWorker, { name: 'controlled-menu-transports', setup(b) {
    b.onResolve({ filter: /routePreload$/ }, () => ({ path: 'preload', namespace: 'voice-test' }));
    b.onResolve({ filter: /common\/StableImage$/ }, () => ({ path: 'image', namespace: 'voice-test' }));
    b.onLoad({ filter: /.*/, namespace: 'voice-test' }, args => ({ loader: 'tsx', resolveDir: root, contents: args.path === 'preload' ? 'export const preloadRoute=async()=>{};' : 'import React from "react";export const StableImage=({alt})=><span>{alt}</span>;' }));
  } }] });
const js = bundled.outputFiles[0].text;
const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body><div id="root"></div><script>${js.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || process.env.NVU_CHROMIUM_EXECUTABLE;
const output = path.join(root, 'qa/results/voice-situation-ui'); fs.mkdirSync(output, { recursive: true });
let browser;
try { browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] }); }
catch (error) {
  await new Promise(resolve => server.close(resolve)); fs.rmSync(tmp, { recursive: true, force: true });
  if (/socket\(\) failed: Operation not permitted|Executable doesn't exist/.test(String(error))) { fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify({ status: 'BLOCKED', reason: String(error) }, null, 2)); console.error('VOICE_SITUATION_UI_BLOCKED'); process.exit(2); }
  throw error;
}
// Páginas rolam na vertical: só se confere que não estouram na horizontal.
const inside = (box, viewport, label) => assert(box && box.x >= 0 && box.x + box.width <= viewport.width + 1, `${label} fora da janela: ${JSON.stringify(box)}`);
try {
  // ───────── Empresário (celular) ─────────
  const viewport = { width: 390, height: 780 };
  let page = await browser.newPage({ viewport }); const errors = []; page.on('pageerror', e => { errors.push(e.message); console.error('PAGE_ERROR', e.message); });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.goto(`${origin}/?role=admin`);
  const shortcuts = page.locator('.nvu-menu-shortcut'); await shortcuts.first().waitFor({ state: 'visible' });
  assert.equal(await page.getByRole('radio').count(), 0, 'o menu não mostra configurações');
  await page.screenshot({ path: path.join(output, 'admin-menu.png') });
  const badge = await shortcuts.first().locator('.nvu-menu-badge').textContent(); assert(Number(badge) >= 3, `indicador de atenção no atalho (${badge})`);
  await shortcuts.first().click();
  const sheet = page.locator('.nvu-assistant-page'); await sheet.waitFor({ state: 'visible' });
  inside(await sheet.boundingBox(), viewport, 'Página do assistente');
  // v113: a página abre em "O que precisa de mim?": resumo compacto + UMA recomendação principal + no máximo DUAS secundárias.
  for (const label of ['O que aconteceu?', 'Como está a empresa?', 'O que precisa de mim?']) await sheet.getByRole('tab', { name: label }).waitFor();
  assert.equal(await sheet.getByRole('tab').count(), 3, 'só as três consultas (sem abas duplicadas)');
  assert.equal(await page.getByRole('button', { name: 'Preferências do assistente' }).count(), 1, 'preferências na engrenagem');
  assert((await sheet.locator('.nvu-assistant-bar').textContent()).length <= 60 && await sheet.locator('.nvu-assistant-bar button').count() === 3, 'cartão do assistente: texto curto, liga/desliga, Ouvir e engrenagem');
  const primary = sheet.getByTestId('ov-primary'); await primary.waitFor();
  const rows = sheet.getByTestId('ov-row');
  assert.equal(await primary.count(), 1, 'uma recomendação principal'); assert((await rows.count()) <= 2, 'no máximo duas pendências secundárias à vista');
  const ptext = await primary.textContent();
  assert(ptext.includes('BLS - 30 está com o prazo vencido.'), `principal: prazo vencido primeiro:\n${ptext}`);
  assert(/\d+ de \d+ viagens · faltam \d+ · \d+%/.test(ptext), `progresso legível (barra + texto):\n${ptext}`);
  assert(ptext.includes('Responsável') && ptext.includes('Caio Lima') && /Prazo\s*vencido há 2 d 3 h/.test(ptext), 'responsável e prazo em colunas'); assert(await primary.getByRole('button', { name: 'Revisar BLS - 30' }).count() === 1, 'um botão que abre o trabalho certo');
  const visible = await sheet.textContent();
  for (const banned of ['Motivo:', 'Resolução:', 'Fato', 'fatos', 'carregando aguardando', 'não confirmado%']) assert(!visible.includes(banned), `texto interno na tela: "${banned}"`);
  assert(!/\d{3,}(,\d)?%/.test(visible), `percentual de tempo consumido nunca aparece: ${visible.match(/.{0,30}\d{3,}(,\d)?%.{0,10}/)}`);
  assert.equal(await sheet.getByTestId('ov-extra').count(), 0, 'demais informações só ao expandir');
  await sheet.getByRole('button', { name: /Ver mais/ }).click(); await sheet.getByTestId('ov-extra').waitFor();
  await sheet.getByRole('tab', { name: 'Como está a empresa?' }).click(); await sheet.getByTestId('ov-summary').waitFor();
  const statusTiles = sheet.getByTestId('ov-tiles'); await statusTiles.waitFor();
  assert(Number(await statusTiles.locator('[data-tile="running"] b').textContent()) >= 1 && Number(await statusTiles.locator('[data-tile="overdue"] b').textContent()) >= 1, 'a situação atual da empresa concorda com o prazo vencido');
  assert(!(await sheet.textContent()).includes('Nenhum trabalho em atenção'), 'nunca afirma que nada precisa de atenção com prazo vencido');
  const tiles = sheet.getByTestId('ov-tiles'); await tiles.waitFor();
  assert.deepEqual(await tiles.locator('.nvu-ov-tile span').allTextContents(), ['Em andamento', 'Aguardando início', 'Prazo vencido', 'Decisões'], 'painel da empresa: quatro indicadores');
  assert(Number(await tiles.locator('[data-tile="overdue"] b').textContent()) >= 1, 'o indicador de prazo vencido concorda com a situação');
  const aligned = await sheet.locator('.nvu-ov-facts').first().evaluate(dl => [...dl.querySelectorAll('dt')].length > 0 && dl.querySelectorAll('dd').length === dl.querySelectorAll('dt').length);
  assert(aligned, 'informações em colunas (rótulo e valor)'); assert((await sheet.locator('.nvu-ov-bar').count()) >= 1, 'progresso em barra');
  await sheet.getByRole('tab', { name: 'O que aconteceu?' }).click();
  assert((await sheet.textContent()).includes('Primeira consulta'), 'primeiro acesso: cria a referência sem inventar acontecimentos');
  await sheet.getByRole('tab', { name: 'O que precisa de mim?' }).click();
  await page.screenshot({ path: path.join(output, 'admin-consultas.png') });
  // dica útil e dispensável; "Ouvir" com o aviso principal ADIADO não pede para ligar o assistente (que já está ligado).
  const tip = sheet.getByTestId('ov-tip'); await tip.waitFor(); const firstTip = await tip.getAttribute('data-tip');
  assert((await tip.textContent()).includes('Dica de gestão'), 'dica própria da empresa'); await tip.getByRole('button', { name: 'Entendi' }).click();
  assert.notEqual(await sheet.getByTestId('ov-tip').first().getAttribute('data-tip').catch(() => null), firstTip, 'a dica dispensada não volta');
  // v119: o tipo de assistente também se troca na própria página ("Falar sozinho durante o uso"), que diz o que está valendo; na consulta o botão Ouvir fica sempre à mão.
  const auto = sheet.getByRole('switch', { name: 'Falar sozinho durante o uso' }); assert.equal(await auto.getAttribute('aria-checked'), 'true', 'interativo é o padrão na página');
  const pageType = () => page.evaluate(() => JSON.parse(localStorage.getItem('nvu.voice.v1.u-qa.settings')).assistant);
  await auto.click(); assert.equal(await auto.getAttribute('aria-checked'), 'false'); assert.equal(await pageType(), 'query', 'desligar vira assistente de consulta');
  assert((await sheet.locator('.nvu-assistant-auto').textContent()).includes('só fala quando você toca em Ouvir'), 'a página explica a consulta');
  assert(await sheet.getByRole('button', { name: /Ouvir o resumo|Parar áudio/ }).count() >= 1, 'consulta: Ouvir sempre disponível');
  await auto.click(); assert.equal(await pageType(), 'interactive');
  assert(await sheet.getByRole('button', { name: /Ouvir o resumo|Parar áudio/ }).count() >= 1, 'interativo: Ouvir também fica sempre disponível na página do assistente');
  // Situação detalhada (cobrar, adiar, resumo do período) abre sob demanda, em tela inferior.
  await sheet.getByRole('button', { name: 'Situação detalhada e mensagens' }).click();
  const detail = page.getByRole('dialog', { name: 'Situação detalhada' }); await detail.waitFor({ state: 'visible' });
  const cards = detail.locator('.nvu-voice-card');
  const text = await detail.textContent();
  for (const expected of ['Vencido', 'BLS - 30', 'Motorista: Caio Lima', 'Venceu há 2 d 3 h', 'Pronto para finalizar', 'Frete 031', 'Motorista: Ana Souza', 'Meta atingida: 40 de 40 entregas',
    'Risco de atrasar', 'Frete 044', 'Motorista: Bia Reis', 'Sem trabalho', 'Candidatura', 'Fulano de Tal', 'Aguardando análise há 2 d']) assert(text.includes(expected), `falta "${expected}" na Situação:\n${text}`);
  assert(/No ritmo atual termina .*depois do prazo/.test(text), 'previsão no cartão de risco');
  assert((await cards.first().textContent()).includes('Vencido'), 'o mais grave vem primeiro');
  // Botões do cartão: linhas organizadas, mesma largura na linha e texto/ícone centralizados.
  const geometry = await detail.locator('.nvu-voice-card-row').evaluateAll(rows => rows.map(row => { const items = [...row.querySelectorAll('button')]; const boxes = items.map(item => item.getBoundingClientRect()); return { count: items.length, widths: boxes.map(box => Math.round(box.width)), heights: boxes.map(box => Math.round(box.height)), centered: items.every(item => getComputedStyle(item).justifyContent === 'center' && getComputedStyle(item).textAlign === 'center'), inside: boxes.every(box => box.right <= row.getBoundingClientRect().right + 1 && box.left >= row.getBoundingClientRect().left - 1) }; }));
  assert(geometry.length >= 2, 'cada cartão tem linha de ações principais e de ações secundárias');
  for (const row of geometry) { assert(row.centered && row.inside, 'botões centralizados e dentro do cartão'); assert(Math.max(...row.widths) - Math.min(...row.widths) <= 1, 'botões da mesma linha com a mesma largura'); assert(Math.max(...row.heights) - Math.min(...row.heights) <= 1, 'mesma altura'); assert(row.heights[0] >= 34, 'área de toque confortável'); }
  assert(await detail.getByRole('button', { name: 'Cobrar' }).count() >= 2, 'mensagem ao motorista aparece nos trabalhos de outro motorista');
  assert.equal(await cards.filter({ hasText: 'Pronto para finalizar' }).getByRole('button', { name: 'Cobrar' }).count(), 0, 'pronto para finalizar não gera mensagem');
  assert.equal(await detail.getByRole('button', { name: 'Cobrar motorista' }).count(), 0, 'a cobrança agora é uma mensagem');
  await page.screenshot({ path: path.join(output, 'admin-agora.png') });
  // Mensagem ao motorista: abre o compositor com o texto sugerido (editável); cancelar não envia nada.
  await cards.filter({ hasText: 'BLS - 30' }).getByRole('button', { name: 'Cobrar' }).click();
  const composer = page.getByRole('dialog', { name: 'Mensagem ao motorista' }); await composer.waitFor({ state: 'visible' });
  assert((await composer.textContent()).includes('Caio Lima · BLS - 30'));
  assert(/^Olá, Caio\. O prazo do trabalho BLS - 30 já venceu\./.test(await composer.getByLabel('Mensagem ao motorista').inputValue()), 'texto sugerido para trabalho vencido');
  await page.screenshot({ path: path.join(output, 'admin-mensagem.png') });
  await composer.getByRole('button', { name: 'Cancelar' }).click(); await composer.waitFor({ state: 'hidden' });
  // Ações por tipo: trabalho vencido = Cobrar (principal) + Ver trabalho; adiar "até avançar"; candidatura = Analisar; sem "Daqui 1 h" genérico.
  const bls = cards.filter({ hasText: 'BLS - 30' });
  assert.equal(await bls.getByRole('button', { name: 'Ver trabalho' }).count(), 1); assert.equal(await bls.getByRole('button', { name: 'Até avançar' }).count(), 1);
  assert.equal(await bls.getByRole('button', { name: 'Daqui 1 h' }).count(), 0, 'o adiamento de trabalho tem sentido (até avançar)');
  assert((await bls.locator('.nvu-voice-open.is-primary').first().textContent()).includes('Cobrar'), 'Cobrar é a ação principal do trabalho vencido');
  const candidate = cards.filter({ hasText: 'Fulano de Tal' });
  assert.equal(await candidate.getByRole('button', { name: 'Analisar candidatura' }).count(), 1); assert.equal(await candidate.getByRole('button', { name: 'Daqui 2 h' }).count(), 1);
  // Adiar até o motorista avançar: sai da lista e vai para "adiados" (volta sozinho quando o progresso muda).
  const beforeSnooze = await cards.count();
  await bls.getByRole('button', { name: 'Até avançar' }).click(); assert.equal(await cards.count(), beforeSnooze - 1);
  await detail.getByRole('button', { name: /item\(ns\) adiado/ }).click(); await detail.getByRole('button', { name: 'Mostrar de novo' }).first().click();
  assert.equal(await cards.count(), beforeSnooze, 'mostrar de novo devolve o cartão');
  // Estou ciente: sai da lista e vai para "adiados"; mostrar de novo devolve.
  const before = await cards.count();
  await cards.filter({ hasText: 'Frete 044' }).getByRole('button', { name: 'Estou ciente' }).click();
  assert.equal(await cards.count(), before - 1); assert(!(await detail.textContent()).includes('Frete 044'));
  await detail.getByRole('button', { name: /1 item\(ns\) adiado/ }).click();
  assert((await detail.textContent()).includes('Risco de atrasar: Frete 044'));
  await detail.getByRole('button', { name: 'Mostrar de novo' }).click(); assert.equal(await cards.count(), before);
  // Resumo de hoje / 7 dias dentro da própria página.
  await detail.getByRole('tab', { name: 'Hoje' }).click(); const day = await detail.textContent();
  assert(/1\s*concluídos/.test(day) && day.includes('carregados neste aparelho'), `resumo do dia:\n${day}`);
  await detail.getByRole('tab', { name: '7 dias' }).click(); await detail.getByRole('tab', { name: 'Agora' }).click();
  // Configurações: categorias e volume padrão.
  await detail.getByRole('button', { name: 'Fechar' }).click(); await detail.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Preferências do assistente' }).click();
  const prefs = page.getByRole('dialog', { name: 'Preferências' }); await prefs.waitFor({ state: 'visible' });
  // v114: uma seção por assunto e um cartão individual por contexto (a empresa vê RH e parcerias; cada cartão tem liga/desliga e volume próprios).
  for (const section of ['Quando ele fala', 'Voz e volume', 'Frequência', 'O que ele avisa', 'Últimas falas']) await prefs.getByRole('region', { name: section }).waitFor();
  // v119: tipo de assistente (interativo × consulta). Interativo é o padrão; na consulta os ajustes de fala automática ficam desativados e o resto continua.
  const typeChoice = prefs.getByTestId('assistant-type'); assert.equal(await typeChoice.locator('input[type=radio]').count(), 2);
  assert.equal(await typeChoice.locator('input[value=interactive]').isChecked(), true, 'interativo é o padrão'); assert((await typeChoice.textContent()).includes('Só fala quando você pede'));
  assert.equal(await prefs.getByRole('radiogroup', { name: 'Frequência do assistente' }).getByRole('radio', { name: 'Completo' }).isDisabled(), false); assert.equal(await prefs.getByTestId('query-note').count(), 0);
  await typeChoice.locator('label[data-type=query]').click();
  const savedSettings = () => page.evaluate(() => JSON.parse(localStorage.getItem('nvu.voice.v1.u-qa.settings')));
  assert.equal((await savedSettings()).assistant, 'query', 'o tipo escolhido fica salvo');
  assert.equal(await prefs.getByRole('radiogroup', { name: 'Frequência do assistente' }).getByRole('radio', { name: 'Completo' }).isDisabled(), true, 'consulta: modo de frequência não se aplica'); assert.equal(await prefs.getByLabel('Limite de falas automáticas por hora').isDisabled(), true);
  assert.equal(await prefs.getByLabel('Avisos de Ranking').isDisabled(), true); assert.equal(await prefs.getByTestId('query-note').count(), 1);
  assert.equal(await prefs.getByLabel('Volume do assistente').isDisabled(), false, 'volume e voz continuam ajustáveis na consulta');
  await prefs.getByLabel('Volume do assistente').fill('40'); assert.equal((await savedSettings()).volume, .4, 'o volume ajustado é salvo');
  await typeChoice.locator('label[data-type=interactive]').click(); assert.equal((await savedSettings()).assistant, 'interactive'); assert.equal(await prefs.getByRole('radiogroup', { name: 'Frequência do assistente' }).getByRole('radio', { name: 'Completo' }).isDisabled(), false);
  await prefs.getByLabel('Volume do assistente').fill('65'); assert.equal((await savedSettings()).volume, .65);
  const cats = prefs.locator('.nvu-pref-cat'); assert.deepEqual(await cats.evaluateAll(list => list.map(card => card.getAttribute('data-category'))), ['deadline', 'stalled', 'hr', 'payments', 'ranking', 'achievements']);
  for (const label of ['Prazos', 'Trabalho parado', 'RH', 'Parcerias e pagamentos', 'Ranking', 'Conquistas']) assert(await cats.filter({ hasText: label }).count() === 1, `categoria ${label}`);
  assert.equal(await prefs.locator('.nvu-voice-category-volumes').count(), 0, 'sem lista escondida de volumes: cada cartão tem o seu');
  await prefs.getByRole('checkbox', { name: 'Avisos de Prazos' }).click();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('nvu.voice.v1.u-qa.settings')).categories.deadline), false);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('nvu.voice.v1.u-qa.settings')).volume), .65, 'o padrão antigo de 20% foi migrado para o novo padrão de 65%');
  // v107: testar volume, teto, volume por categoria, silêncio, limite por hora, respeitar o celular e histórico.
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('nvu.voice.v1.u-qa.settings')));
  assert.equal(await prefs.getByRole('button', { name: /^(Testar volume|Reproduzindo…|Aguardando áudio…)$/ }).count(), 1, 'um único botão de testar volume (o texto muda enquanto reproduz)');
  await prefs.getByRole('radiogroup', { name: 'Volume máximo do assistente' }).getByText('50%', { exact: true }).click(); assert.equal((await stored()).maxVolume, .5);
  assert.equal(await prefs.getByLabel('Volume de Ranking').count(), 0, 'o volume de cada aviso abre ao tocar no nome'); await prefs.getByRole('button', { name: /^Ranking/ }).click();
  await prefs.getByLabel('Volume de Ranking').fill('50'); assert.equal((await stored()).categoryVolume.ranking, .5);
  assert.equal(await prefs.getByLabel('Início do silêncio').count(), 0, 'horários só aparecem com o silêncio ligado');
  await prefs.getByRole('checkbox', { name: 'Horário de silêncio' }).click(); await prefs.getByLabel('Início do silêncio').fill('21:30'); await prefs.getByLabel('Fim do silêncio').fill('06:45');
  assert.deepEqual((await stored()).quietHours, { enabled: true, from: 21 * 60 + 30, to: 6 * 60 + 45 });
  await prefs.getByLabel('Limite de falas automáticas por hora').selectOption('6'); assert.equal((await stored()).hourlyLimit, 6);
  await prefs.getByRole('checkbox', { name: /Respeitar o celular/ }).click(); assert.equal((await stored()).respectPhone, false);
  await prefs.getByRole('region', { name: 'Últimas falas' }).locator('p, li').first().waitFor();
  await page.screenshot({ path: path.join(output, 'admin-configuracoes.png') });
  // Situação: Abrir leva direto ao trabalho (filtrado).
  await prefs.getByRole('button', { name: 'Fechar' }).click(); await prefs.waitFor({ state: 'hidden' });
  await sheet.getByRole('button', { name: 'Situação detalhada e mensagens' }).click(); await detail.waitFor({ state: 'visible' });
  assert.equal(await page.getByRole('button', { name: 'Resumo agora' }).count(), 1, 'resumo sob demanda em vez de falar sozinho');
  await cards.filter({ hasText: 'BLS - 30' }).getByRole('button', { name: 'Ver trabalho' }).click();
  await page.waitForFunction(() => document.querySelector('#where')?.textContent?.startsWith('/admin/trabalhos-ativos'));
  const where = await page.locator('#where').textContent(); assert(where.includes('"filterIds":["a"]'), `abrir filtra o trabalho: ${where}`);
  assert.deepEqual(errors, []); assert.deepEqual(await page.evaluate(() => window.__errors), []); await page.close();

  // ───────── Motorista (celular) ─────────
  page = await browser.newPage({ viewport }); page.on('pageerror', e => { errors.push(e.message); });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.goto(`${origin}/?role=driver`);
  await page.locator('.nvu-menu-shortcut').first().click();
  const dsheet = page.locator('.nvu-assistant-page'); await dsheet.waitFor({ state: 'visible' }); inside(await dsheet.boundingBox(), viewport, 'Situação do motorista');
  for (const label of ['Novidades do trabalho', 'Andamento atual', 'Próxima ação']) await dsheet.getByRole('tab', { name: label }).waitFor();
  const dprimary = dsheet.getByTestId('ov-primary'); await dprimary.waitFor();
  const dtext = await dprimary.textContent();
  for (const expected of ['BLS - 30 pode atrasar no ritmo atual.', '4 de 10 viagens · faltam 6 · 40%']) assert(dtext.includes(expected), `motorista: falta "${expected}":\n${dtext}`);
  assert(/Prazo\s*em 1 h 5\d min/.test(dtext), `prazo do motorista: ${dtext}`);
  assert(await dprimary.getByRole('button', { name: 'Abrir BLS - 30' }).count() === 1, 'ação direta do motorista');
  await dsheet.getByRole('tab', { name: 'Andamento atual' }).click();
  const hero = dsheet.getByTestId('ov-hero'); await hero.waitFor(); const dstatus = await hero.textContent();
  assert(dstatus.includes('BLS - 30') && dstatus.includes('4 de 10 viagens') && dstatus.includes('faltam 6'), `cartão da operação do motorista:\n${dstatus}`);
  assert(/Prazo\s*em 1 h 5\d min/.test(dstatus) && dstatus.includes('Preciso de 1 viagem a cada'), `prazo e ritmo no cartão:\n${dstatus}`); assert.equal(await dsheet.getByTestId('ov-tiles').count(), 0, 'o motorista não vê o painel da empresa');
  assert((await dsheet.getByTestId('ov-tip').textContent()).includes('Dica de viagem'), 'dica própria do motorista');
  await page.getByRole('button', { name: 'Preferências do assistente' }).click(); const dprefs = page.getByRole('dialog', { name: 'Preferências' });
  assert.deepEqual(await dprefs.locator('.nvu-pref-cat').evaluateAll(list => list.map(card => card.getAttribute('data-category'))), ['deadline', 'stalled', 'payments', 'ranking', 'achievements'], 'o motorista não vê RH'); await dprefs.getByRole('button', { name: 'Fechar' }).click();
  assert.equal(await dsheet.getByRole('tab', { name: 'Hoje' }).count(), 0, 'motorista não tem resumo da empresa'); assert.equal(await dsheet.getByRole('button', { name: 'Cobrar' }).count(), 0);
  await page.screenshot({ path: path.join(output, 'driver-agora.png') });
  assert.deepEqual(errors, []); await page.close();
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify({ status: 'PASS', method: 'GlobalMenu, página do assistente, runtime e CSS compilado em Chromium; dados fictícios; sem Firebase/produção.' }, null, 2));
  console.log('VOICE_SITUATION_UI_PASS: atalhos do menu, consultas compactas (principal + 2 secundárias), controle compacto + engrenagem, situação detalhada sob demanda, preferências e motorista.');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); fs.rmSync(tmp, { recursive: true, force: true }); }
