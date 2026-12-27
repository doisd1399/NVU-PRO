'use strict';

/**
 * Leitura das fotos (veículos, capas, logos) pela interface da NVU no Windows.
 *
 * A interface é servida em nvu://app e guarda as fotos no aparelho baixando os bytes com fetch(). O servidor de arquivos só
 * libera essa leitura para as origens que conhece, e nvu://app não está entre elas: o <img> mostra a foto, mas o fetch() falha.
 * Sem os bytes, o destaque dos veículos do Ranking e as capas da Arena ficavam parados. No Android o download é nativo e não
 * passa por essa regra; aqui o próprio aplicativo libera a resposta para a sua interface.
 *
 * Alcance mínimo: só leituras (GET) feitas pela página, só nos servidores de fotos que o Android também usa, e só quando o
 * servidor não respondeu nada sobre a permissão. A segurança da janela (webSecurity) continua ligada.
 */
const PHOTO_HOSTS = Object.freeze([
  'firebasestorage.googleapis.com', 'storage.googleapis.com', 'res.cloudinary.com',
  'lh3.googleusercontent.com', 'lh4.googleusercontent.com', 'lh5.googleusercontent.com', 'lh6.googleusercontent.com',
]);
const PHOTO_FILTER = Object.freeze({ urls: PHOTO_HOSTS.map(host => `https://${host}/*`) });
const ALLOW_ORIGIN = 'access-control-allow-origin';

/** Cabeçalhos da resposta com a leitura liberada para `origin`, ou null quando a resposta deve seguir como veio. */
function photoResponseHeaders({ url, method, resourceType, responseHeaders = {} }, origin) {
  if (method !== 'GET' || resourceType !== 'xhr') return null;
  let target; try { target = new URL(url); } catch { return null; }
  if (target.protocol !== 'https:' || !PHOTO_HOSTS.includes(target.hostname)) return null;
  if (Object.keys(responseHeaders).some(name => name.toLowerCase() === ALLOW_ORIGIN)) return null;
  return { ...responseHeaders, 'Access-Control-Allow-Origin': [origin], Vary: ['Origin'] };
}

function allowPhotoDownloads(session, origin) {
  session.webRequest.onHeadersReceived(PHOTO_FILTER, (details, callback) => {
    const responseHeaders = photoResponseHeaders(details, origin);
    callback(responseHeaders ? { responseHeaders } : {});
  });
}

module.exports = { PHOTO_HOSTS, PHOTO_FILTER, photoResponseHeaders, allowPhotoDownloads };
