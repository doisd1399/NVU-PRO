// Visual Rota do assistente do Windows (0.2.40): só aparência. Estes testes garantem que o novo visual não muda texto,
// não perde nenhum elemento que o overlay.js usa e carrega as fontes pelo caminho local permitido pela política da janela.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ui = path.join(__dirname, '../ui');
const html = fs.readFileSync(path.join(ui, 'overlay.html'), 'utf8');
const css = fs.readFileSync(path.join(ui, 'overlay.css'), 'utf8');
const js = fs.readFileSync(path.join(ui, 'overlay.js'), 'utf8');
const visibleText = source => [...source.replace(/<(script|title)[^>]*>[\s\S]*?<\/\1>/g, '').matchAll(/>([^<]+)</g)].map(match => match[1].trim()).filter(Boolean);

test('Assistente do Windows: os textos continuam exatamente os de antes (nenhum texto novo)', () => {
  assert.deepEqual(visibleText(html), ['NVU', 'ASSISTENTE', '☾', '×', 'OPERAÇÃO ATUAL', 'Selecione uma operação', 'PRO', 'Preparando a conexão', '0/0 entregas', 'VIAGEM ATUAL', '→',
    'Seu assistente de viagem', 'Ative o PRO para acompanhar suas entregas.', 'SAÍDA', 'DESTINO', 'Última confirmação', 'Viagens acompanhadas', 'ÚLTIMA VIAGEM CONFIRMADA · ENCERRADA',
    'A NVU avisa no topo da tela quando o frete está preparado e quando a viagem é confirmada.', 'As próximas viagens acompanhadas aparecerão aqui.', 'Abrir histórico completo da operação ↗',
    'Ⅱ', 'Ativar PRO', '↗', 'Abrir simulador', '▦', 'Painel NVU', '⌁', 'Conexão e ajustes', 'Assistente desativado', 'Encerrar PRO', 'Ctrl+N · abrir / ocultar', 'Controles pelo mouse', '✓', 'NVU', 'PRO', '→']);
});

test('Assistente do Windows: todo elemento que o overlay.js procura continua no HTML', () => {
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
  // get('surface') é o parâmetro da URL (URLSearchParams), não um elemento.
  const used = new Set([...js.matchAll(/(?<!\))\bget\('([\w-]+)'\)/g)].map(match => match[1]).filter(id => id !== 'surface'));
  for (const value of ['overview', 'activity']) used.add(value), used.add(`${value}-tab`);
  const missing = [...used].filter(id => !ids.has(id));
  assert.deepEqual(missing, []);
  for (const id of ['assistant', 'notice-card', 'collapse', 'theme', 'pause', 'game', 'panel', 'setup', 'trips', 'stop']) assert(ids.has(id), id);
  assert(html.includes('class="window-header"'), 'o cabeçalho é a área de arrastar');
});

test('Assistente do Windows: fontes Rota pelo caminho local e política da janela só com o necessário', () => {
  const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const directive = name => (policy.split(';').map(part => part.trim()).find(part => part.startsWith(`${name} `)) || '').split(/\s+/).slice(1);
  assert.deepEqual(directive('default-src'), ["'none'"]);
  assert.deepEqual(directive('font-src'), ["'self'"]);
  assert.deepEqual(directive('script-src'), ["'self'"]);
  assert.deepEqual(directive('style-src'), ["'self'"]);
  assert.equal(/unsafe-|https?:|data:|blob:|\*/.test(policy), false, policy);
  const files = [...css.matchAll(/url\("([^"]+)"\)/g)].map(match => match[1]);
  assert.deepEqual(files.sort(), ['fonts/saira-latin-standard-italic.woff2', 'fonts/saira-latin-standard-normal.woff2', 'fonts/urbanist-latin-wght-normal.woff2']);
  for (const file of files) {
    const bytes = fs.readFileSync(path.join(ui, file));
    assert.equal(bytes.subarray(0, 4).toString('latin1'), 'wOF2', `${file} é woff2`);
  }
  for (const license of ['Saira-OFL.txt', 'Urbanist-OFL.txt']) assert(fs.statSync(path.join(ui, 'fonts', license)).size > 1000, license);
  assert.equal(/@import|https?:\/\//.test(css), false, 'nenhuma fonte ou imagem vem da rede');
});

test('Assistente do Windows: visual Rota nos dois temas, com placas chanfradas, marcador e movimento reduzido', () => {
  assert(/:root\.dark\s*\{/.test(css) && /color-scheme:dark/.test(css) && /color-scheme:light/.test(css));
  for (const color of ['#5ed3c7', '#0f7680', '#191b1d', '#111213', '#f4f4f4']) assert(css.toLowerCase().includes(color), color);
  assert(css.includes('clip-path:polygon(28% 0,100% 0,72% 100%,0 100%)'), 'marcador inclinado');
  assert(/--c\)\s+0,100% 0,100% calc\(100% - var\(--c\)\)/.test(css), 'placa com dois cantos cortados');
  assert(/font-family:"Saira NVU"/.test(css) && /font-family:"Urbanist"/.test(css));
  assert(/prefers-reduced-motion:reduce/.test(css), 'respeita a preferência do Windows por menos animação');
  assert(/body\[data-density=tight\]/.test(css) && /body\[data-density=compact\]/.test(css), 'densidades da janela pequena');
});

test('Assistente do Windows: o JS só reinicia animações e marca a viagem ao vivo (nenhuma regra nova)', () => {
  assert(/replay\(card\)/.test(js) && /replay\(get\('notice-card'\)\)/.test(js));
  assert(/document\.body\.dataset\.live=String\(hasFreight&&!!s\.enabled&&!!s\.connected\)/.test(js));
});
