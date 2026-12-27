'use strict';

/**
 * Janela principal de computador (deitada): a interface tem layout próprio de desktop (src/styles/desktop). O layout é desenhado
 * para uma área de 1440×760; a janela inteira é escalada para o tamanho real, então a proporção dos cartões, dos textos e dos
 * respiros é a mesma num notebook de 1366×768 e num monitor de 2560×1440.
 */
const MIN_WIDTH = 1040, MIN_HEIGHT = 620, IDEAL_WIDTH = 1520, IDEAL_HEIGHT = 900;
const BASE_WIDTH = 1440, BASE_HEIGHT = 760, MIN_ZOOM = 0.8, MAX_ZOOM = 4;

function mainWindowBounds(workArea) {
  const area = workArea && workArea.width > 0 && workArea.height > 0 ? workArea : { x: 0, y: 0, width: 1280, height: 720 };
  const width = Math.min(area.width, Math.max(IDEAL_WIDTH, Math.round(area.width * 0.82)));
  const height = Math.min(area.height, Math.max(IDEAL_HEIGHT, Math.round(area.height * 0.86)));
  return {
    width, height, minWidth: Math.min(MIN_WIDTH, width), minHeight: Math.min(MIN_HEIGHT, height),
    x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2),
  };
}

/** Escala da página para a área interna da janela, em passos de 1% (evita redesenhar a cada pixel do redimensionamento). */
function mainWindowZoom({ width, height } = {}) {
  if (!(width > 0) || !(height > 0)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.floor(100 * Math.min(width / BASE_WIDTH, height / BASE_HEIGHT)) / 100));
}

module.exports = { mainWindowBounds, mainWindowZoom };
