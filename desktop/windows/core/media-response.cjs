'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');

/**
 * Áudio e vídeo servidos pelo protocolo nvu://.
 *
 * O Chromium só carrega <audio>/<video> de forma confiável quando a resposta informa o tamanho (Content-Length) e aceita
 * Range (206). O caminho genérico do protocolo (net.fetch de file://) devolve o corpo sem tamanho e sem Range: com isso o
 * MP3 falha de forma intermitente com MEDIA_ERR_SRC_NOT_SUPPORTED ("Format error") e o assistente de voz fica mudo.
 * Reproduzido no Electron 45: o caminho genérico tocou 0–2 de 12 arquivos; este, 12 de 12.
 */
const MEDIA_TYPES = Object.freeze({
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.mp4': 'video/mp4', '.webm': 'video/webm',
});
const mediaTypeOf = file => MEDIA_TYPES[path.extname(String(file)).toLowerCase()] || null;

/** Um único intervalo "bytes=a-b", "bytes=a-" ou "bytes=-n". Qualquer outra forma é ignorada (resposta completa), como permite a RFC 9110. */
function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(String(header || '').trim());
  if (!match || (!match[1] && !match[2])) return { kind: 'none' };
  let start, end;
  if (!match[1]) {                                   // sufixo: os últimos n bytes
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix === 0 || size === 0) return { kind: 'unsatisfiable' };
    start = Math.max(size - suffix, 0); end = size - 1;
  } else {
    start = Number(match[1]); end = match[2] ? Number(match[2]) : size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return { kind: 'none' };
    if (match[2] && end < start) return { kind: 'none' };
    if (start >= size) return { kind: 'unsatisfiable' };
    end = Math.min(end, size - 1);
  }
  return { kind: 'range', start, end };
}

/** Resposta de um arquivo de mídia local. `extraHeaders` leva, por exemplo, a Content-Security-Policy. */
async function serveMedia(file, type, rangeHeader, extraHeaders = {}) {
  const { size } = await fs.promises.stat(file);
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', ...extraHeaders };
  const range = parseRange(rangeHeader, size);
  if (range.kind === 'unsatisfiable') return new Response('', { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } });
  const [start, end, status] = range.kind === 'range' ? [range.start, range.end, 206] : [0, size - 1, 200];
  const length = size === 0 ? 0 : end - start + 1;
  const headers = { ...base, 'Content-Length': String(length), ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) };
  const body = length === 0 ? '' : Readable.toWeb(fs.createReadStream(file, { start, end }));
  return new Response(body, { status, headers });
}

module.exports = { MEDIA_TYPES, mediaTypeOf, parseRange, serveMedia };
