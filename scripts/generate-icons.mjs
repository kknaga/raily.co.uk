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
  const svg = Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none">
      <defs>
        <linearGradient id="fullBleedBg" x1="0" y1="0" x2="${size}" y2="${size}" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#004B9C"/>
          <stop offset="100%" stop-color="#002D62"/>
        </linearGradient>
      </defs>
      <rect width="${size}" height="${size}" fill="url(#fullBleedBg)"/>
      <g transform="translate(${cx}, ${cx}) scale(${scale}) translate(-24, -24)">
        <path d="M9.2 38.8V25.2A16 16 0 0 1 25.2 9.2H38.8L36.8 14H25.2A11.2 11.2 0 0 0 14 25.2V38.8Z" fill="#FFFFFF"/>
        <path d="M17.4 38.8V25.2A7.8 7.8 0 0 1 25.2 17.4H35.4L33.4 22.2H25.2A3 3 0 0 0 22.2 25.2V38.8Z" fill="#FFFFFF"/>
        <circle cx="33.2" cy="33.2" r="5" fill="#FF5E63"/>
      </g>
    </svg>
  `);

  return sharp(svg).png().toBuffer();
}

async function renderOgImage(svgBuffer) {
  const emblem = await sharp(svgBuffer, { density: 768 })
    .resize(204, 204)
    .png()
    .toBuffer();

  const backdropSvg = Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" fill="none">
      <defs>
        <linearGradient id="ogBg" x1="0" y1="0" x2="1200" y2="630" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#0A0D12" />
          <stop offset="55%" stop-color="#0C1B33" />
          <stop offset="100%" stop-color="#0A0D12" />
        </linearGradient>
        <radialGradient id="ogGlow" cx="22%" cy="48%" r="48%">
          <stop offset="0%" stop-color="#0052A5" stop-opacity="0.42" />
          <stop offset="100%" stop-color="#0A0D12" stop-opacity="0" />
        </radialGradient>
      </defs>
      <rect width="1200" height="630" fill="url(#ogBg)" />
      <rect width="1200" height="630" fill="url(#ogGlow)" />

      <!-- Subtle architectural rail track accents -->
      <g stroke="#60A5FA" stroke-opacity="0.07" stroke-width="2">
        <line x1="36" y1="120" x2="1164" y2="120" />
        <line x1="36" y1="510" x2="1164" y2="510" />
      </g>

      <rect x="36" y="36" width="1128" height="558" rx="24" stroke="#1E3A5F" stroke-opacity="0.65" stroke-width="2" />

      <!-- Bespoke vector wordmark + destination plate (from logo-full geometry, x=46.5..169 scaled 5.15x) -->
      <g transform="translate(362, 166) scale(5.15) translate(-46.5, -5.5)">
        <g fill="#F1F5F9">
          <path d="M46.5 26.5V18.7A7.2 7.2 0 0 1 53.7 11.5H58.3L56.9 14.9H53.7A3.8 3.8 0 0 0 49.9 18.7V26.5Z"/>
          <path fill-rule="evenodd" d="M74.0 11.5V26.5H70.6V25.28A7.5 7.5 0 1 1 70.6 12.72V11.5ZM66.5 14.9A4.1 4.1 0 1 0 66.5 23.1A4.1 4.1 0 1 0 66.5 14.9Z"/>
          <circle cx="79.5" cy="7.3" r="1.95"/>
          <rect x="77.8" y="11.5" width="3.4" height="15"/>
          <rect x="84.8" y="5.5" width="3.4" height="21"/>
          <path d="M91.9 11.5H95.3V19A4.1 4.1 0 0 0 103.5 19V11.5H106.9V25.8A7.2 7.2 0 0 1 99.7 33H93.1L94.5 29.6H99.7A3.8 3.8 0 0 0 103.5 25.8V25.28A7.5 7.5 0 0 1 91.9 19Z"/>
        </g>
        <rect x="114" y="10.8" width="55" height="16.4" rx="4.5" fill="#162338" stroke="#2B4166" stroke-width="1"/>
        <circle cx="120.2" cy="21.5" r="1.6" fill="#F87171"/>
        <path d="M131.0 16.86A3.2 3.2 0 1 0 131.0 21.14" stroke="#60A5FA" stroke-width="1.8" stroke-linecap="butt"/>
        <circle cx="137.3" cy="19" r="3.2" stroke="#60A5FA" stroke-width="1.8"/>
        <circle cx="143.8" cy="22.1" r="1.05" fill="#60A5FA"/>
        <path d="M147.2 14.9V19.3A2.9 2.9 0 0 0 153.0 19.3V14.9" stroke="#60A5FA" stroke-width="1.8" stroke-linecap="butt"/>
        <g fill="#60A5FA">
          <rect x="155.8" y="14.9" width="1.8" height="8.2"/>
          <path d="M161.1 14.9H163.7L157.6 20.1V17.9Z"/>
          <path d="M158.8 18.8L163.8 23.1H161.2L157.6 19.7Z"/>
        </g>
      </g>

      <text x="364" y="372" fill="#E2E8F0" font-family="system-ui, -apple-system, BlinkMacSystemFont, sans-serif" font-size="30" font-weight="500">UK Rail Delays, Punctuality &amp; Train Statistics</text>
      <text x="364" y="424" fill="#F87171" font-family="system-ui, -apple-system, BlinkMacSystemFont, sans-serif" font-size="22" font-weight="600">Delay Repay • Cancellations • Live Darwin &amp; Consist Feeds</text>
    </svg>
  `);

  return sharp(backdropSvg)
    .composite([{ input: emblem, left: 108, top: 196 }])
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
      renderFullBleedIcon(192, 0.85),
      renderFullBleedIcon(512, 0.85),
      renderFullBleedIcon(180, 1.0),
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
