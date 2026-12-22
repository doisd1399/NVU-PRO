// Renders stage.svg and wall.svg (from generate.py) to transparent PNGs at 1.5x of the 842 px reference
// (3x of a 421 dp phone). Convert to WebP with: python3 -c "from PIL import Image; ..." (see README below).
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
(async () => {
  const dir = process.argv[2];
  const browser = await chromium.launch();
  for (const name of (process.argv[3] || "stage,wall").split(",")) {
    const svg = fs.readFileSync(path.join(dir, name + ".svg"), "utf8");
    const [, w, h] = svg.match(/width="(\d+)" height="(\d+)"/);
    const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: name === "wall" ? 1 : 1.5 });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
    await page.screenshot({ path: path.join(dir, name + ".png"), omitBackground: true });
    await page.close();
  }
  await browser.close();
})();
// WebP: python3 -c "from PIL import Image; Image.open('OUT/stage.png').save('public/assets/ranking-podium/stage-dark.webp','WEBP',quality=86,method=6); Image.open('OUT/wall.png').resize((421,350)).save('public/assets/ranking-podium/wall-dark.webp','WEBP',quality=70,method=6)"
