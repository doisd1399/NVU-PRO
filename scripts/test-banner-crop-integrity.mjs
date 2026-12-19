// Garantias estáticas do enquadramento (BannerPhotoCrop). O comportamento de gestos e do arquivo exportado é provado no navegador
// por scripts/test-profile-crop-gestures-ui.mjs; aqui ficam as invariantes de geometria e de interface que não podem regredir.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const crop = fs.readFileSync(new URL('../src/components/BannerPhotoCrop.tsx', import.meta.url), 'utf8');
const editor = fs.readFileSync(new URL('../src/components/CompactProfileEditorModal.tsx', import.meta.url), 'utf8');
const coverEditor = fs.readFileSync(new URL('../src/components/ProfileCoverEditorModal.tsx', import.meta.url), 'utf8');
// A janela e o arquivo exportado usam a mesma geometria (largura medida × proporção).
assert.match(crop, /BANNER_WIDTH = viewportWidth/);
assert.match(crop, /BANNER_HEIGHT = viewportWidth \/ aspectRatio/);
assert.match(crop, /aspectRatio: `\$\{BANNER_WIDTH\} \/ \$\{BANNER_HEIGHT\}`/);
assert.match(crop, /EXPORT_SCALE = 4/);
assert.match(crop, /context\.scale\(canvas.width \/ BANNER_WIDTH, canvas.height \/ BANNER_HEIGHT\)/);
assert.match(crop, /image\.naturalWidth \/ displayedWidth/);
assert.match(crop, /image\.naturalHeight \/ displayedHeight/);
assert.match(crop, /Math\.min\(EXPORT_SCALE, MAX_EXPORT_WIDTH/);
// Interface: gestos + barra; sem botões de confirmar/cancelar o recorte.
assert.match(crop, /Aproximar ou afastar/);
assert.match(crop, /onPointerDown/);
assert.match(crop, /"wheel"/);
for (const [name, source] of [['BannerPhotoCrop', crop], ['CompactProfileEditorModal', editor], ['ProfileCoverEditorModal', coverEditor]]) {
  assert.doesNotMatch(source, /Usar enquadramento|onConfirm=|onCancel=/, `${name}: sem botões de confirmar/cancelar o recorte`);
}
// O recorte é aplicado pelo Salvar da própria tela (o arquivo nasce em exportFile), nunca antes.
assert.match(editor, /exportFile\(\)/);
assert.match(coverEditor, /exportFile\(\)/);
assert.doesNotMatch(editor, /Boolean\(pendingCrop\)/, 'Salvar fica disponível durante o enquadramento');
console.log('banner-crop-integrity: PASS gestos, barra, geometria única e recorte aplicado pelo Salvar');
