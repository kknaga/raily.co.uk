import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire("/Users/kkmac/kkjax/package.json");
const sharp = require("sharp");

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, "public");
const ICONS_DIR = path.join(PUBLIC_DIR, "icons");
const LOGO_SVG = path.join(PUBLIC_DIR, "logo.svg");

const RAIL_BG = { r: 0, g: 56, b: 117, alpha: 1 };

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

async function renderMaskableIcon(svgBuffer, size) {
  const innerSize = Math.round(size * 0.76);
  const logoLayer = await sharp(svgBuffer, { density: 768 })
    .resize(innerSize, innerSize)
    .png()
    .toBuffer();

  return sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: RAIL_BG,
    },
  })
    .composite([{ input: logoLayer, gravity: "center" }])
    .png()
    .toBuffer();
}

async function renderOgImage(svgBuffer) {
  const emblem = await sharp(svgBuffer, { density: 768 })
    .resize(210, 210)
    .png()
    .toBuffer();

  const backdropSvg = Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
      <defs>
        <linearGradient id="ogBg" x1="0" y1="0" x2="1200" y2="630" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#0A0D12" />
          <stop offset="55%" stop-color="#0C1B33" />
          <stop offset="100%" stop-color="#0A0D12" />
        </linearGradient>
        <radialGradient id="ogGlow" cx="24%" cy="50%" r="48%">
          <stop offset="0%" stop-color="#0052A5" stop-opacity="0.38" />
          <stop offset="100%" stop-color="#0A0D12" stop-opacity="0" />
        </radialGradient>
      </defs>
      <rect width="1200" height="630" fill="url(#ogBg)" />
      <rect width="1200" height="630" fill="url(#ogGlow)" />
      <rect x="36" y="36" width="1128" height="558" rx="24" fill="none" stroke="#1E3A5F" stroke-opacity="0.6" stroke-width="2" />
      <text x="380" y="275" fill="#FAFAFA" font-family="system-ui, -apple-system, BlinkMacSystemFont, sans-serif" font-size="76" font-weight="800" letter-spacing="-2">raily.co.uk</text>
      <text x="382" y="340" fill="#E4E4E7" font-family="system-ui, -apple-system, BlinkMacSystemFont, sans-serif" font-size="30" font-weight="500">UK Rail Delays, Punctuality &amp; Train Statistics</text>
      <text x="382" y="395" fill="#F87171" font-family="system-ui, -apple-system, BlinkMacSystemFont, sans-serif" font-size="22" font-weight="600">Delay Repay • Cancellations • Live Darwin &amp; Consist Feeds</text>
    </svg>
  `);

  return sharp(backdropSvg)
    .composite([{ input: emblem, left: 112, top: 210 }])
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
      renderMaskableIcon(svgBuffer, 192),
      renderMaskableIcon(svgBuffer, 512),
      renderMaskableIcon(svgBuffer, 180),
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
