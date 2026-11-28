import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const LATE_URL =
  "https://raw.githubusercontent.com/davwheat/raildotmatrix.co.uk/main/website/src/api/LatenessCodes.json";
const CANCEL_URL =
  "https://raw.githubusercontent.com/davwheat/raildotmatrix.co.uk/main/website/src/api/CancellationCodes.json";

function normalizeReasonText(raw, prefixes) {
  if (typeof raw !== "string") return "";
  let text = raw.trim().replace(/\s+/g, " ");
  for (const prefix of prefixes) {
    if (text.toLowerCase().startsWith(prefix.toLowerCase())) {
      text = text.slice(prefix.length).trim();
      break;
    }
  }
  if (!text) return "";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  }
  return res.json();
}

async function main() {
  const [lateRaw, cancelRaw] = await Promise.all([
    fetchJson(LATE_URL),
    fetchJson(CANCEL_URL),
  ]);

  const late = {};
  for (const [code, text] of Object.entries(lateRaw)) {
    const clean = normalizeReasonText(text, [
      "This train has been delayed by ",
      "This train has been delayed due to ",
    ]);
    if (clean) late[code] = clean;
  }

  const cancel = {};
  for (const [code, text] of Object.entries(cancelRaw)) {
    const clean = normalizeReasonText(text, [
      "This train has been cancelled because of ",
      "This train has been cancelled due to ",
      "This train has been cancelled by ",
    ]);
    if (clean) cancel[code] = clean;
  }

  const outPath = resolve(process.cwd(), "src/data/darwin-reasons.json");
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify({ late, cancel }) + "\n", "utf8");
  console.log(
    `[build-reasons] Wrote ${Object.keys(late).length} late and ${Object.keys(cancel).length} cancel codes to ${outPath}`,
  );
}

main().catch((err) => {
  console.error("[build-reasons] Failed:", err);
  process.exit(1);
});
