'use strict';

/**
 * Janela principal em pé (1.0.711): a interface da NVU no Windows é a mesma do Android em pé (visual aprovado,
 * dock embaixo, folhas inferiores). A janela é sempre mais alta que larga, então o app nunca entra no layout
 * deitado; a altura acompanha a área útil do monitor e a largura fica entre a de um celular e a de um tablet pequeno.
 */
const MIN_WIDTH = 380, MAX_WIDTH = 600, IDEAL_HEIGHT = 980, MIN_HEIGHT = 640, RATIO = 0.56;

function mainWindowBounds(workArea) {
  const area = workArea && workArea.width > 0 && workArea.height > 0 ? workArea : { x: 0, y: 0, width: 1280, height: 720 };
  const usable = Math.max(480, area.height - 32);
  const height = Math.min(IDEAL_HEIGHT, usable);
  const minHeight = Math.min(MIN_HEIGHT, height);
  // A largura máxima fica sempre abaixo da altura mínima (com folga para a barra de título e as bordas):
  // nenhum redimensionamento deixa a área da página deitada.
  const maxWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, minHeight - 80));
  const width = Math.max(MIN_WIDTH, Math.min(maxWidth, Math.round(height * RATIO)));
  return {
    width, height, minWidth: MIN_WIDTH, maxWidth, minHeight,
    x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + Math.max(0, (area.height - height) / 2)),
  };
}

module.exports = { mainWindowBounds };
