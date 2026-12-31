import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { formatRelativeUpdated } from "@/components/LiveTrainView";

const SRC_ROOT = path.resolve(process.cwd(), "src");

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
      !entry.name.endsWith(".test.ts")
    ) {
      results.push(full);
    }
  }
  return results;
}

test("SaveTripButton does not nest block <div> inside inline <span>", () => {
  const src = fs.readFileSync(
    path.join(SRC_ROOT, "components", "SaveTripButton.tsx"),
    "utf8",
  );
  assert.doesNotMatch(
    src,
    /<div[\s\S]*?popover/,
    "SaveTripButton tooltip popover must use phrasing markup (<span>) inside its <span> wrapper",
  );
  assert.match(src, /<span[\s\S]*?raily-pin-popover/);
});

test("RootLayout defers AdSense script after hydration and guards color-scheme/body", () => {
  const src = fs.readFileSync(path.join(SRC_ROOT, "app", "layout.tsx"), "utf8");
  assert.match(
    src,
    /<meta name="color-scheme"[^>]*suppressHydrationWarning/,
    "meta[name=color-scheme] must carry suppressHydrationWarning for FOUC script",
  );
  assert.match(
    src,
    /<body[\s\S]*?suppressHydrationWarning/,
    "<body> should guard against third-party/extension attribute mutations during hydration",
  );
  assert.doesNotMatch(
    src,
    /<script\s+(?:(?!dangerouslySetInnerHTML)[^>])*\bsrc=["'][^"']*adsbygoogle\.js/i,
    "Raw <script async src=...adsbygoogle.js> in <head> can mutate DOM before React hydrates; use deferred loader",
  );
  assert.match(src, /id="raily-adsense-loader"/);
  assert.match(src, /__railyAdsDeferred=true/);
  assert.match(src, /rel="preconnect"\s+href="https:\/\/pagead2\.googlesyndication\.com"/);
});

test("AdSlot defers mounting <ins className=\"adsbygoogle\"> until after hydration", () => {
  const src = fs.readFileSync(
    path.join(SRC_ROOT, "components", "AdSlot.tsx"),
    "utf8",
  );
  const unmountedIdx = src.indexOf("if (!mounted)");
  const insIdx = src.indexOf('className="adsbygoogle"');
  assert.ok(unmountedIdx > 0, "AdSlot must guard rendering behind !mounted");
  assert.ok(insIdx > unmountedIdx, "AdSlot must only render <ins className=\"adsbygoogle\"> after hydration");
});

test("formatRelativeUpdated never falls back to non-deterministic Date.now() when nowMs is omitted", () => {
  const iso = "2026-12-26T10:00:00.000Z";
  assert.equal(formatRelativeUpdated(iso, undefined), null);
  assert.equal(
    formatRelativeUpdated(iso, Date.parse("2026-12-26T10:05:00.000Z")),
    "Updated 5m ago",
  );
});

test("all toLocale* formatting calls in src/ pass an explicit locale", () => {
  const bareLocaleCallRe = /\.toLocale(?:String|DateString|TimeString)\(\s*\)/;
  const offenders: string[] = [];
  for (const file of walkTsFiles(SRC_ROOT)) {
    const content = fs.readFileSync(file, "utf8");
    if (bareLocaleCallRe.test(content)) {
      offenders.push(path.relative(SRC_ROOT, file));
    }
  }
  assert.deepEqual(offenders, []);
});
