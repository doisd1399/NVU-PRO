'use strict';
const { createHash } = require('crypto');

/**
 * Assinaturas dos scripts escritos dentro do index.html, para a regra de segurança da janela. O navegador lê toda quebra de linha como \n
 * antes de conferir a assinatura; no pacote feito no Windows o arquivo tem \r\n, e sem este ajuste os scripts de abertura são bloqueados.
 */
function inlineScriptHashes(html) {
  return [...String(html).replace(/\r\n?/g, '\n').matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(match => `'sha256-${createHash('sha256').update(match[1]).digest('base64')}'`);
}
module.exports = { inlineScriptHashes };
