// Números do perfil da empresa: o último resultado COMPLETO fica salvo e vale enquanto os dados completos não chegam (sem "pular").
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost', pretendToBeVisual: true });
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'localStorage'] as const)
  Object.defineProperty(globalThis, key, { value: (dom.window as any)[key], configurable: true });
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { act } = React;
const { useStableFigures } = await import('../src/hooks/useStableFigures.ts');
const { chooseFigures, figuresKey, readFigures, writeFigures, clearFiguresForViewer } = await import('../src/lib/stableFigures.ts');

test('escolha: dados completos → cálculo novo; incompletos → o último completo salvo; sem salvo → ao vivo', () => {
  const saved = { savedAt: 1, value: { count: 900 } };
  assert.deepEqual(chooseFigures({ count: 240 }, saved, true), { count: 240 });
  assert.deepEqual(chooseFigures({ count: 240 }, saved, false), { count: 900 });
  assert.deepEqual(chooseFigures({ count: 240 }, null, false), { count: 240 });
});

test('armazenamento: lê/grava por pessoa, limita as entradas e limpa ao sair', () => {
  localStorage.clear();
  const a = figuresKey('u1', 'company:c1'); assert.ok(a); assert.equal(figuresKey('', 'x'), '');
  writeFigures(a, { n: 1 }); assert.deepEqual(readFigures<{ n: number }>(a)?.value, { n: 1 });
  for (let i = 0; i < 60; i++) writeFigures(figuresKey('u1', `k${i}`), { i }, 1000 + i);
  assert.ok(Object.keys(localStorage).filter(k => k.includes('nvu.figures.v1:u1:')).length <= 41, 'no máximo 40 por pessoa');
  writeFigures(figuresKey('u2', 'x'), { ok: true }); clearFiguresForViewer('u1');
  assert.equal(Object.keys(localStorage).filter(k => k.includes(':u1:') || k.includes('v1:u1')).length, 0); assert.ok(readFigures(figuresKey('u2', 'x')));
  localStorage.setItem(figuresKey('u3', 'bad'), '{não é json'); assert.equal(readFigures(figuresKey('u3', 'bad')), null);
});

test('hook: abre com o último resultado completo, não pula com dados parciais e atualiza (e salva) quando completa', async () => {
  localStorage.clear();
  const key = figuresKey('u1', 'company:c1:gto:xp');
  const container = dom.window.document.getElementById('root')!; const root = createRoot(container);
  const shown: number[] = [];
  const Probe = ({ live, settled }: { live: { xp: number }; settled: boolean }) => { const v = useStableFigures(key, live, settled); shown.push(v.xp); return null; };
  // 1ª abertura de todas: sem nada salvo → mostra o ao vivo; ao completar salva
  await act(async () => { root.render(React.createElement(Probe, { live: { xp: 2400 }, settled: false })); });
  await act(async () => { root.render(React.createElement(Probe, { live: { xp: 98000 }, settled: true })); });
  assert.deepEqual(readFigures<{ xp: number }>(key)?.value, { xp: 98000 }, 'o resultado completo foi salvo');
  // nova abertura: cache parcial dá 2400, mas o completo salvo (98000) é o que aparece até os dados completos chegarem
  shown.length = 0; root.unmount();
  const root2 = createRoot(container);
  await act(async () => { root2.render(React.createElement(Probe, { live: { xp: 2400 }, settled: false })); });
  await act(async () => { root2.render(React.createElement(Probe, { live: { xp: 2410 }, settled: false })); });
  assert.deepEqual([...new Set(shown)], [98000], 'não pulou: mostrou sempre o último completo');
  await act(async () => { root2.render(React.createElement(Probe, { live: { xp: 98010 }, settled: true })); });
  assert.equal(shown.at(-1), 98010, 'completou: mostra o número novo (mudou de verdade)'); assert.deepEqual(readFigures<{ xp: number }>(key)?.value, { xp: 98010 });
  root2.unmount();
});
