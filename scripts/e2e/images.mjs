import zlib from "node:zlib";

/** PNG sólido/listrado gerado sem dependências, para as telas de verificação (nunca vai para produção). */
const crcTable = (() => { const table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } return table; })();
const crc32 = buffer => { let c = 0xffffffff; for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const length = Buffer.alloc(4); length.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body)); return Buffer.concat([length, body, crc]); };

export function png(width, height, [r, g, b], { stripe = null } = {}) {
  const row = 1 + width * 3, raw = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    raw[y * row] = 0;
    for (let x = 0; x < width; x++) {
      const on = stripe && (Math.floor((x + y) / stripe.size) % 2 === 0);
      const [pr, pg, pb] = on ? stripe.color : [r, g, b], offset = y * row + 1 + x * 3;
      raw[offset] = pr; raw[offset + 1] = pg; raw[offset + 2] = pb;
    }
  }
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** Imagens do cenário, por caminho em https://img.test/. */
export const SCENARIO_IMAGES = {
  "/dc-logo.png": png(160, 160, [38, 166, 154]),
  "/dc-cover.png": png(900, 380, [247, 168, 45], { stripe: { size: 60, color: [236, 140, 20] } }),
  "/mat-logo.png": png(160, 160, [220, 90, 60]),
  "/mat-cover.png": png(900, 380, [60, 90, 200], { stripe: { size: 70, color: [40, 70, 170] } }),
  "/cts-logo.png": png(160, 160, [120, 80, 180]),
  "/david.png": png(160, 160, [30, 30, 40]),
  "/murilo.png": png(160, 160, [200, 160, 120]),
  "/thiago.png": png(160, 160, [60, 140, 60]),
  "/dudu.png": png(160, 160, [140, 140, 200]),
  "/murilo-cover.png": png(900, 380, [30, 160, 170], { stripe: { size: 50, color: [20, 130, 140] } }),
  "/vehicle-murilo.png": png(900, 500, [20, 150, 150], { stripe: { size: 40, color: [10, 110, 110] } }),
  "/vehicle-thiago.png": png(900, 500, [40, 120, 40], { stripe: { size: 40, color: [20, 90, 20] } }),
};
export const IMG = path => `https://img.test${path}`;
