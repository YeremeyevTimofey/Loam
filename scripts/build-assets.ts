import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { COLORS, logoSvg, markPaths, PUBLIC, smallTileSvg, tileSvg } from './assets/brand';

// Writes the brand files in apps/web/public: logo.svg, favicon.svg, favicon.ico, apple-touch-icon.png,
// icon-512.png (the extension's icon) and og.png (the link preview). Run with `npm run assets`.
mkdirSync(PUBLIC, { recursive: true });
writeFileSync(path.join(PUBLIC, 'logo.svg'), logoSvg());
writeFileSync(path.join(PUBLIC, 'favicon.svg'), tileSvg());

const font = readFileSync(path.join(PUBLIC, 'fonts/geist-latin-variable.woff2')).toString('base64');
const fontFace = `@font-face{font-family:'Geist';src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900}`;
const mark = (size: number) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24">${markPaths()}</svg>`;

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });

/** An ink square with the mark in the middle; the system rounds the corners itself. */
async function tile(size: number, markSize: number, file: string) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<body style="margin:0;background:${COLORS.text};display:grid;place-items:center;width:${size}px;height:${size}px">${mark(markSize)}</body>`,
  );
  writeFileSync(path.join(PUBLIC, file), await page.screenshot({ type: 'png' }));
}

async function svgToPng(svg: string, size: number) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${svg}`);
  return page.screenshot({ type: 'png', omitBackground: true });
}

/** An .ico file: the header, one 16-byte directory entry per image, then the PNGs themselves. */
function ico(images: { size: number; png: Buffer }[]): Buffer {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2); // the type: an icon
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, png }, i) => {
    const entry = 6 + 16 * i;
    head.writeUInt8(size, entry);
    head.writeUInt8(size, entry + 1);
    head.writeUInt16LE(1, entry + 4); // colour planes
    head.writeUInt16LE(32, entry + 6); // bits per pixel
    head.writeUInt32LE(png.length, entry + 8);
    head.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...images.map((image) => image.png)]);
}

writeFileSync(
  path.join(PUBLIC, 'favicon.ico'),
  ico([
    { size: 16, png: await svgToPng(smallTileSvg(), 16) },
    { size: 32, png: await svgToPng(tileSvg(), 32) },
  ]),
);
await tile(180, 112, 'apple-touch-icon.png');
await tile(512, 320, 'icon-512.png');

// Open Graph image: mark 112px, "Memigo" 72px, tagline 34px in the muted colour with the lime highlight. No screenshots, no people.
await page.setViewportSize({ width: 1200, height: 630 });
await page.setContent(`<style>${fontFace}
  body{margin:0;width:1200px;height:630px;background:${COLORS.bg};display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:'Geist';-webkit-font-smoothing:antialiased;color:${COLORS.text}}
  .name{font-size:72px;font-weight:600;letter-spacing:-0.03em;margin-top:28px;line-height:1.1}
  .tag{font-size:34px;font-weight:400;color:${COLORS.muted};margin-top:16px}
  .hl{color:${COLORS.text};background:linear-gradient(${COLORS.accent},${COLORS.accent}) no-repeat 0 92%/100% 0.38em}
</style><body>${mark(112)}<div class="name">Memigo</div><div class="tag">Your AI remembers <span class="hl">how you work</span></div></body>`);
await page.evaluate(() => document.fonts.ready);
writeFileSync(path.join(PUBLIC, 'og.png'), await page.screenshot({ type: 'png' }));
await browser.close();
console.log('Brand assets written to apps/web/public');
