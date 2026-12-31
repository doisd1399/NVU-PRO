'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { inlineScriptHashes } = require('../core/inline-scripts.cjs');

test('scripts de abertura: a mesma assinatura com quebra de linha do Windows ou do Linux', () => {
  const html = fs.readFileSync(path.join(__dirname, '../../../index.html'), 'utf8').replace(/\r\n?/g, '\n'), hashes = inlineScriptHashes(html);
  assert(hashes.length >= 3, `${hashes.length} scripts`);
  assert.deepEqual(inlineScriptHashes(html.replace(/\n/g, '\r\n')), hashes);
});
test('a assinatura é a que o navegador calcula', () => {
  assert.deepEqual(inlineScriptHashes('<script src="/a.js"></script><script>\r\nalert(1)\r\n</script>'), ["'sha256-J8+4/wmqNoqVGih0Xof49bzVEIwR8aHhR5HvZK1wlzY='"]);
});
