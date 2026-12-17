import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { build } from 'esbuild';
import { chromium } from 'playwright';
const root = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-voice-ui-'));
const cssDir = path.join(root, 'dist/assets');
assert(fs.existsSync(cssDir), 'Build the real CSS before the browser test.');
const css = fs.readdirSync(cssDir).filter(n => n.endsWith('.css')).map(n => fs.readFileSync(path.join(cssDir, n), 'utf8')).join('\n');
const source = `import React,{useState,useEffect} from 'react';import {createRoot} from 'react-dom/client';import {MemoryRouter,Routes,Route,useLocation,useParams} from 'react-router-dom';
import {ChatListView} from './src/components/chat/ChatListView';import {ChatThreadView} from './src/components/chat/ChatThreadView';
window.__errors=[];window.addEventListener('error',e=>window.__errors.push(e.message));
const params=new URLSearchParams(location.search),role=params.get('role')==='driver'?'driver':'admin',base='/'+role,uid=role==='admin'?'owner-a':'drv-a1';
const NOW=Date.now(),MIN=60000,H=3600000;
// "Ontem" ancorado ao meio-dia de ontem: com NOW-26h o teste quebrava entre 00:00 e 02:00.
const YEST=(() => { const d=new Date(NOW); d.setDate(d.getDate()-1); d.setHours(12,0,0,0); return d.getTime(); })();
window.__sent=[];window.__read=[];window.__failNext=false;
const thread=(id,over)=>({threadId:id,kind:'company_driver',title:'',subtitle:'',photoURL:'',companyId:'a',peer:{kind:'driver',id:'x'},lastMessage:null,lastMessageAtMs:NOW,unread:0,...over});
const threads=role==='admin'?[
 thread('cd_a_drv-a1',{title:'Caio Silva',subtitle:'Motorista · DC Transportes',peer:{kind:'driver',id:'drv-a1'},unread:2,lastMessage:{text:'Tudo certo, falta pouco.',senderId:'drv-a1',senderName:'Caio Silva'},lastMessageAtMs:NOW-5*MIN}),
 thread('cc_a_b',{kind:'company_company',title:'CTS',subtitle:'Empresa',peer:{kind:'company',id:'b'},lastMessage:{text:'Podemos falar da parceria?',senderId:'owner-a',senderName:'David Canto'},lastMessageAtMs:YEST})
]:[thread('cd_a_drv-a1',{title:'DC Transportes',subtitle:'Empresa',peer:{kind:'company',id:'a'},unread:1,lastMessage:{text:'Pode atualizar o BLS?',senderId:'owner-a',senderName:'David Canto'},lastMessageAtMs:NOW-9*MIN})];
const messages={'cd_a_drv-a1':[
 {id:'m1',senderId:'owner-a',senderName:'David Canto',senderCompanyId:'a',senderRole:'manager',text:'Oi Caio, como está o andamento?',kind:'text',createdAtMs:YEST},
 {id:'m2',senderId:'drv-a1',senderName:'Caio Silva',senderCompanyId:'a',senderRole:'driver',text:'Tudo certo, falta pouco.',kind:'text',createdAtMs:YEST+60000},
 {id:'m3',senderId:'owner-a',senderName:'David Canto',senderCompanyId:'a',senderRole:'manager',text:'Pode atualizar o BLS?',kind:'work',jobId:'w1',workName:'BLS - 30',createdAtMs:NOW-9*MIN}]};
const service={subscribeMessages:(id,onData)=>{const rows=messages[id];if(rows)setTimeout(()=>onData([...rows].reverse()),0);return()=>{};},markRead:async id=>{window.__read.push(id);},
 send:async input=>{window.__sent.push(input);if(window.__failNext){window.__failNext=false;return {ok:false,threadId:'',code:'resource-exhausted',message:'Você enviou muitas mensagens em pouco tempo. Aguarde um instante.'};}return {ok:true,threadId:'t',message:'',code:''};}};
const people=role==='admin'?[{kind:'driver',id:'drv-a1',name:'Caio Silva',subtitle:'Motorista'},{kind:'driver',id:'drv-a2',name:'Ana Souza',subtitle:'Motorista'}]:[];
const orgs=[{kind:'company',id:'a',name:'DC Transportes',subtitle:'GTO'},{kind:'company',id:'b',name:'CTS',subtitle:'ETS2'}];
function Where(){const l=useLocation();return <i id="where" hidden>{l.pathname}</i>;}
function List(){return <ChatListView role={role} base={base} uid={uid} companyId="a" companyName="DC Transportes" simulator="GTO" inbox={{ready:true,error:false,threads,unread:threads.reduce((n,t)=>n+t.unread,0)}} people={people} orgs={orgs}/>;}
function Thread(){const {threadId}=useParams();const l=useLocation();return <ChatThreadView service={service} threadId={threadId} base={base} role={role} uid={uid} companyId="a" inboxThreads={threads} inboxReady={true} target={l.state&&l.state.target||null}/>;}
createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={[base+'/chat']}><Where/><div className="nvu-workspace-shell nvu-native-android"><Routes><Route path={base+'/chat'} element={<List/>}/><Route path={base+'/chat/:threadId'} element={<Thread/>}/></Routes></div></MemoryRouter>);`;
const bundled = await build({ stdin: { contents: source, loader: 'tsx', resolveDir: root }, bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
  loader: { '.css': 'empty' }, define: { 'process.env.NODE_ENV': '"test"', 'import.meta.env.BASE_URL': '"/"' },
  plugins: [{ name: 'controlled-transports', setup(b) {
    b.onResolve({ filter: /routePreload$/ }, () => ({ path: 'preload', namespace: 'chat-test' }));
    b.onResolve({ filter: /common\/StableImage$/ }, () => ({ path: 'image', namespace: 'chat-test' }));
    b.onLoad({ filter: /.*/, namespace: 'chat-test' }, args => ({ loader: 'tsx', resolveDir: root, contents: args.path === 'preload' ? 'export const preloadRoute=async()=>{};export const preloadWorkspacePage=async()=>{};' : 'import React from "react";export const StableImage=({alt})=><span>{alt}</span>;' }));
  } }] });
const js = bundled.outputFiles[0].text;
const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body><div id="root"></div><script>${js.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || process.env.NVU_CHROMIUM_EXECUTABLE;
const output = path.join(root, 'qa/results/chat-ui'); fs.mkdirSync(output, { recursive: true });
let browser;
try { browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] }); }
catch (error) {
  await new Promise(resolve => server.close(resolve)); fs.rmSync(tmp, { recursive: true, force: true });
  if (/socket\(\) failed: Operation not permitted|Executable doesn't exist/.test(String(error))) { fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify({ status: 'BLOCKED', reason: String(error) }, null, 2)); console.error('CHAT_UI_BLOCKED'); process.exit(2); }
  throw error;
}
const inside = (box, viewport, label) => assert(box && box.x >= 0 && box.x + box.width <= viewport.width + 1, `${label} fora da janela: ${JSON.stringify(box)}`);
const open = async (role, viewport) => {
  const page = await browser.newPage({ viewport }); const errors = []; page.on('pageerror', e => { errors.push(e.message); console.error('PAGE_ERROR', e.message); });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.goto(`${origin}/?role=${role}`); return { page, errors };
};
try {
  const viewport = { width: 390, height: 780 };
  // ───────── Empresário ─────────
  let { page, errors } = await open('admin', viewport);
  assert.equal(await page.getByRole('heading', { name: 'Chat', level: 1 }).count(), 1);
  assert.equal(await page.locator('.nvu-workspace-page-title p').textContent(), 'Converse com seus motoristas e outras empresas.');
  assert((await page.locator('.nvu-central-company-name').textContent()).includes('DC Transportes'), 'cabeçalho igual ao da Central');
  inside(await page.locator('.nvu-chat-page').boundingBox(), viewport, 'lista');
  const rows = page.locator('.nvu-chat-thread-row'); assert.equal(await rows.count(), 2);
  const first = await rows.first().textContent(); for (const e of ['Caio Silva', 'Motorista · DC Transportes', 'Tudo certo, falta pouco.', '2']) assert(first.includes(e), `linha 1: falta ${e}: ${first}`);
  assert((await rows.nth(1).textContent()).includes('Você: Podemos falar da parceria?'), 'minha mensagem aparece com "Você:"'); assert((await rows.nth(1).textContent()).includes('Ontem'), 'data de ontem');
  assert((await page.locator('.b2p-tabs').textContent()).includes('Conversas2'), 'não lidas no cabeçalho da aba');
  await page.screenshot({ path: path.join(output, 'admin-lista.png') });
  // Abrir uma conversa: mensagens em ordem, separador de dia, trabalho com atalho, lido ao abrir.
  await rows.first().click();
  await page.getByRole('log', { name: 'Mensagens' }).waitFor({ state: 'visible' });
  await page.getByText('Pode atualizar o BLS?').waitFor();
  const log = await page.getByRole('log', { name: 'Mensagens' }).textContent();
  assert(log.indexOf('Oi Caio, como está o andamento?') < log.indexOf('Tudo certo, falta pouco.') && log.indexOf('Tudo certo, falta pouco.') < log.indexOf('Pode atualizar o BLS?'), 'ordem cronológica');
  assert(log.includes('Hoje') && log.includes('Trabalho: BLS - 30'), 'separador de dia e mensagem sobre o trabalho');
  assert.deepEqual(await page.evaluate(() => window.__read), ['cd_a_drv-a1'], 'abrir zera as não lidas');
  assert((await page.locator('.nvu-chat-thread-head').textContent()).includes('Caio Silva'));
  inside(await page.locator('.nvu-chat-composer').boundingBox(), viewport, 'caixa de envio');
  await page.screenshot({ path: path.join(output, 'admin-conversa.png') });
  // Enviar: vazio não envia; texto sai pelo serviço com os dados certos; erro do servidor aparece.
  const sendButton = page.getByRole('button', { name: 'Enviar mensagem' }); assert.equal(await sendButton.isDisabled(), true);
  await page.getByLabel('Mensagem', { exact: true }).fill('Obrigado, Caio!'); await sendButton.click();
  await page.waitForFunction(() => window.__sent.length === 1);
  assert.deepEqual(await page.evaluate(() => window.__sent[0]), { kind: 'company_driver', companyId: 'a', driverId: 'drv-a1', text: 'Obrigado, Caio!' });
  assert.equal(await page.getByLabel('Mensagem', { exact: true }).inputValue(), '', 'caixa limpa depois de enviar');
  await page.evaluate(() => { window.__failNext = true; }); await page.getByLabel('Mensagem', { exact: true }).fill('de novo'); await sendButton.click();
  // v108: a mensagem aparece na hora; se falha, fica na conversa com o motivo e "Tentar de novo" (o texto não se perde).
  const failed = page.locator('.nvu-chat-bubble.is-outgoing.is-failed', { hasText: 'de novo' });
  await failed.waitFor(); assert.match(await failed.textContent(), /muitas mensagens/); assert.equal(await page.getByLabel('Mensagem', { exact: true }).inputValue(), '', 'caixa limpa: o texto fica na mensagem que falhou');
  await failed.getByRole('button', { name: 'Tentar de novo' }).click();
  await page.waitForFunction(() => window.__sent.length === 3); assert.equal((await page.evaluate(() => window.__sent[2])).text, 'de novo', 'o reenvio usa o mesmo texto');
  // Voltar e abrir o Diretório.
  await page.getByRole('button', { name: 'Conversas' }).click(); await page.getByRole('tab', { name: /Diretório/ }).click();
  const sections = await page.locator('.nvu-chat-section h2').allTextContents(); assert(sections[0].startsWith('Motoristas da empresa') && sections[1].startsWith('Empresas'), `seções: ${sections}`);
  assert.equal(await page.locator('.nvu-chat-row').count(), 4); // 2 motoristas + 2 empresas
  await page.getByLabel('Buscar no diretório').fill('ana');
  assert.equal(await page.locator('.nvu-chat-row').count(), 1); assert((await page.locator('.nvu-chat-row').textContent()).includes('Ana Souza'));
  await page.screenshot({ path: path.join(output, 'admin-diretorio.png') });
  // Mensagem para um motorista sem conversa ainda: abre a conversa nova e envia com os dados do alvo.
  await page.locator('.nvu-chat-row').getByRole('button', { name: 'Mensagem' }).click();
  await page.getByText('Nenhuma mensagem ainda. Escreva abaixo para começar a conversa com Ana Souza.').waitFor();
  await page.getByLabel('Mensagem', { exact: true }).fill('Olá, Ana!'); await page.getByRole('button', { name: 'Enviar mensagem' }).click();
  await page.waitForFunction(() => window.__sent.length === 4);
  assert.deepEqual(await page.evaluate(() => window.__sent[3]), { kind: 'company_driver', companyId: 'a', driverId: 'drv-a2', text: 'Olá, Ana!' });
  // Mensagem para outra empresa: conversa entre empresas; para a própria empresa não há botão.
  await page.getByRole('button', { name: 'Conversas' }).click(); await page.getByRole('tab', { name: /Diretório/ }).click();
  const cts = page.locator('.nvu-chat-row', { hasText: 'CTS' }); await cts.getByRole('button', { name: 'Mensagem' }).click();
  await page.getByLabel('Mensagem', { exact: true }).fill('Oi, CTS'); await page.getByRole('button', { name: 'Enviar mensagem' }).click();
  await page.waitForFunction(() => window.__sent.length === 5);
  assert.deepEqual(await page.evaluate(() => window.__sent[4]), { kind: 'company_company', companyId: 'a', otherCompanyId: 'b', text: 'Oi, CTS' });
  await page.getByRole('button', { name: 'Conversas' }).click(); await page.getByRole('tab', { name: /Diretório/ }).click();
  assert.equal(await page.locator('.nvu-chat-row', { hasText: 'DC Transportes' }).getByRole('button', { name: 'Mensagem' }).count(), 0, 'gestor não manda mensagem para a própria empresa');
  assert.deepEqual(errors, []); assert.deepEqual(await page.evaluate(() => window.__errors), []); await page.close();

  // ───────── Motorista ─────────
  ({ page, errors } = await open('driver', viewport));
  assert.equal(await page.locator('.nvu-workspace-page-title p').textContent(), 'Converse com a sua empresa.');
  const drow = page.locator('.nvu-chat-thread-row'); assert.equal(await drow.count(), 1); assert((await drow.textContent()).includes('Pode atualizar o BLS?') && (await drow.textContent()).includes('DC Transportes'));
  await drow.click(); await page.getByText('Pode atualizar o BLS?').first().waitFor();
  await page.getByRole('button', { name: /Trabalho: BLS - 30/ }).waitFor();
  await page.getByLabel('Mensagem', { exact: true }).fill('Já estou finalizando.'); await page.getByRole('button', { name: 'Enviar mensagem' }).click();
  await page.waitForFunction(() => window.__sent.length === 1);
  assert.deepEqual(await page.evaluate(() => window.__sent[0]), { kind: 'company_driver', companyId: 'a', text: 'Já estou finalizando.' }, 'motorista envia só para a própria empresa (sem driverId)');
  await page.screenshot({ path: path.join(output, 'driver-conversa.png') });
  await page.getByRole('button', { name: 'Conversas' }).click(); await page.getByRole('tab', { name: /Diretório/ }).click();
  assert.equal(await page.locator('.nvu-chat-section h2').count(), 1, 'motorista não vê lista de motoristas');
  assert.equal(await page.locator('.nvu-chat-row', { hasText: 'DC Transportes' }).getByRole('button', { name: 'Mensagem' }).count(), 1);
  // Todos falam com todos: o motorista também escreve para uma empresa que não é a dele (como ele mesmo, sem driverId).
  const otherCompany = page.locator('.nvu-chat-row', { hasText: 'CTS' }); assert.equal(await otherCompany.getByRole('button', { name: 'Mensagem' }).count(), 1, 'motorista escreve para qualquer empresa');
  await otherCompany.getByRole('button', { name: 'Mensagem' }).click();
  await page.getByLabel('Mensagem', { exact: true }).fill('Boa tarde, CTS.'); await page.getByRole('button', { name: 'Enviar mensagem' }).click();
  await page.waitForFunction(() => window.__sent.length === 2);
  assert.deepEqual(await page.evaluate(() => window.__sent[1]), { kind: 'company_driver', companyId: 'b', text: 'Boa tarde, CTS.' });
  await page.getByRole('button', { name: 'Conversas' }).click(); await page.getByRole('tab', { name: /Diretório/ }).click();
  assert.match(await page.locator('.nvu-chat-hint[role="note"]').textContent(), /pelo menos 2 letras/, 'dica para achar qualquer motorista ou empresa pela busca');
  assert.equal(await page.getByRole('button', { name: /^Ver perfil de/ }).count(), 2, 'perfil das empresas');
  // Ações num card compacto, só com ícones (sem texto visível).
  const card = page.locator('.nvu-chat-actions-card').first();
  assert.equal(((await card.textContent()) || '').trim(), '', 'card de ações sem texto');
  assert.equal(await card.getByRole('button').count(), 2, 'perfil + mensagem');
  assert.deepEqual(errors, []); await page.close();
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify({ status: 'PASS', method: 'Telas de chat (lista, conversa, diretório) e CSS compilado em Chromium; serviço simulado; sem Firebase/produção.' }, null, 2));
  console.log('CHAT_UI_PASS: lista, conversa, envio, erros, diretório com busca, conversa nova, empresa↔empresa e regras do motorista.');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); fs.rmSync(tmp, { recursive: true, force: true }); }
