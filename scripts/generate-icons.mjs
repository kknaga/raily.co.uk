import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire("/Users/kkmac/kkjax/package.json");
const sharp = require("sharp");

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, "public");
const ICONS_DIR = path.join(PUBLIC_DIR, "icons");
const LOGO_SVG = path.join(PUBLIC_DIR, "logo.svg");

function buildIcoBuffer(pngFrames) {
  const headerSize = 6;
  const entrySize = 16;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngFrames.length, 4);

  let offset = headerSize + entrySize * pngFrames.length;
  const entries = [];
  const bodies = [];

  for (const { size, buffer } of pngFrames) {
    const entry = Buffer.alloc(entrySize);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(buffer.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    bodies.push(buffer);
    offset += buffer.length;
  }

  return Buffer.concat([header, ...entries, ...bodies]);
}

async function renderFullBleedIcon(size, glyphScale) {
  const scale = (size / 48) * glyphScale;
  const cx = size / 2;
  const barH = Math.round(size * 0.11);
  const svg = Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none">
      <rect width="${size}" height="${size}" fill="#0C3B66"/>
      <rect width="${size}" height="${barH}" fill="#B4232A"/>
      <g transform="translate(${cx}, ${cx}) scale(${scale}) translate(-24, -26)">
        <path
          fill-rule="evenodd"
          d="M13.5 11.2H25.2C30.2 11.2 32.8 13.4 32.8 16.9C32.8 19.8 30.8 21.8 27.6 22.5L32.8 31.3C33.3 32.1 33.9 32.4 35.2 32.5V34H29.0L23.5 23.4H20.4V31.5C20.4 32.2 20.9 32.5 22.8 32.5V34H13.5V32.5C15.4 32.5 16.0 32.2 16.0 31.5V13.7C16.0 13.0 15.4 12.7 13.5 12.7ZM20.4 13.1V21.4H24.5C27.0 21.4 28.4 19.7 28.4 17.1C28.4 14.5 27.0 13.1 24.4 13.1Z"
          fill="#F6F4EE"
        />
        <rect x="10" y="38.2" width="28" height="1.8" fill="#F6F4EE" fill-opacity="0.92"/>
        <rect x="10" y="41.8" width="28" height="1.2" fill="#F6F4EE" fill-opacity="0.52"/>
      </g>
    </svg>
  `);

  return sharp(svg).png().toBuffer();
}

async function renderOgImage(svgBuffer) {
  const emblem = await sharp(svgBuffer, { density: 768 })
    .resize(144, 144)
    .png()
    .toBuffer();

  const backdropSvg = Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" fill="none">
      <rect width="1200" height="630" fill="#F6F4EE" />

      <!-- Top railway livery stripe -->
      <rect x="0" y="0" width="180" height="8" fill="#B4232A" />
      <rect x="180" y="0" width="1020" height="8" fill="#0C3B66" />

      <!-- Ledger frame -->
      <rect x="40" y="40" width="1120" height="550" rx="4" fill="#FFFFFF" stroke="#DCD7CC" stroke-width="2" />
      <line x1="40" y1="42" x2="1160" y2="42" stroke="#1D2733" stroke-width="3" />

      <!-- Masthead wordmark next to composited emblem at (96, 118) -->
      <text
        x="276"
        y="198"
        fill="#161B22"
        font-family="Georgia, 'Times New Roman', serif"
        font-size="82"
        font-weight="600"
        letter-spacing="-1.6"
      >raily<tspan fill="#4D5560" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="38" font-weight="500" letter-spacing="0.5">.co.uk</tspan></text>

      <text
        x="278"
        y="246"
        fill="#4D5560"
        font-family="system-ui, -apple-system, BlinkMacSystemFont, sans-serif"
        font-size="19"
        font-weight="600"
        letter-spacing="2.4"
      >GREAT BRITAIN RAIL PERFORMANCE ARCHIVE</text>

      <!-- Track divider rule -->
      <line x1="96" y1="310" x2="1104" y2="310" stroke="#DCD7CC" stroke-width="2" />
      <g transform="translate(96, 303)">
        <line x1="8" y1="7" x2="54" y2="7" stroke="#0C3B66" stroke-width="2" />
        <circle cx="5" cy="7" r="4" fill="#FFFFFF" stroke="#0C3B66" stroke-width="2" />
        <circle cx="31" cy="7" r="2.5" fill="#0C3B66" />
        <circle cx="57" cy="7" r="4" fill="#FFFFFF" stroke="#0C3B66" stroke-width="2" />
      </g>

      <text
        x="96"
        y="386"
        fill="#161B22"
        font-family="Georgia, 'Times New Roman', serif"
        font-size="38"
        font-weight="600"
        letter-spacing="-0.4"
      >UK Rail Delays, Punctuality &amp; Live Station Stats</text>

      <text
        x="96"
        y="442"
        fill="#0C3B66"
        font-family="system-ui, -apple-system, BlinkMacSystemFont, sans-serif"
        font-size="23"
        font-weight="500"
      >National Rail Darwin  ·  Network Rail Consist  ·  Delay Repay</text>

      <!-- Bottom ledger rule -->
      <line x1="96" y1="518" x2="1104" y2="518" stroke="#DCD7CC" stroke-width="1.5" />
      <text
        x="96"
        y="552"
        fill="#4D5560"
        font-family="ui-monospace, SFMono-Regular, Menlo, monospace"
        font-size="18"
        font-weight="500"
      >raily.co.uk  |  Public Performance Measure, Cancellations &amp; Rolling Stock</text>
    </svg>
  `);

  return sharp(backdropSvg)
    .composite([{ input: emblem, left: 96, top: 118 }])
    .png()
    .toBuffer();
}

async function main() {
  await mkdir(ICONS_DIR, { recursive: true });
  const svgBuffer = await readFile(LOGO_SVG);

  const [ico16, ico32, ico48, icon192, icon512, mask192, mask512, apple180, og] =
    await Promise.all([
      sharp(svgBuffer, { density: 512 }).resize(16, 16).png().toBuffer(),
      sharp(svgBuffer, { density: 512 }).resize(32, 32).png().toBuffer(),
      sharp(svgBuffer, { density: 512 }).resize(48, 48).png().toBuffer(),
      sharp(svgBuffer, { density: 768 }).resize(192, 192).png().toBuffer(),
      sharp(svgBuffer, { density: 768 }).resize(512, 512).png().toBuffer(),
      renderFullBleedIcon(192, 0.82),
      renderFullBleedIcon(512, 0.82),
      renderFullBleedIcon(180, 0.94),
      renderOgImage(svgBuffer),
    ]);

  const icoBuffer = buildIcoBuffer([
    { size: 16, buffer: ico16 },
    { size: 32, buffer: ico32 },
    { size: 48, buffer: ico48 },
  ]);

  await Promise.all([
    writeFile(path.join(PUBLIC_DIR, "favicon.ico"), icoBuffer),
    writeFile(path.join(PUBLIC_DIR, "apple-touch-icon.png"), apple180),
    writeFile(path.join(PUBLIC_DIR, "og-image.png"), og),
    writeFile(path.join(ICONS_DIR, "icon-192x192.png"), icon192),
    writeFile(path.join(ICONS_DIR, "icon-512x512.png"), icon512),
    writeFile(path.join(ICONS_DIR, "icon-maskable-192x192.png"), mask192),
    writeFile(path.join(ICONS_DIR, "icon-maskable-512x512.png"), mask512),
  ]);

  console.log("Generated raily.co.uk icons and og-image.png");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
