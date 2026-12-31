#!/usr/bin/env node
/**
 * Fast two-tier pooled `node:test` runner for raily (`src/` test files).
 *
 * - Pure unit/static tests run in balanced chunks with `--test-isolation=none`
 *   to share tsx transpilation overhead.
 * - Stateful tests (mutating `process.env`, `globalThis`, `mock`, `chdir`, `fetch`, etc.)
 *   run with `--test-isolation=process`.
 * - Acquires the shared local `test` gate on macOS so parallel repos queue cleanly.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { acquireLocalGate } from "./run-local-gate.mjs";

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, "src");

const STATEFUL_TEST_RE =
  /process\.env\b|globalThis\.|process\.chdir\(|mock\.method|mock\.module|@test-isolate|fetch\s*=\s*|Object\.defineProperty\s*\(\s*global/;

function parseArgs(argv) {
  let timeoutMs = 60000;
  let concurrency = null;
  let forceIsolated = false;
  const files = [];

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--test-timeout=")) {
      timeoutMs = Number(a.split("=")[1]) || 60000;
    } else if (a === "--test-timeout" && argv[i + 1]) {
      timeoutMs = Number(argv[++i]) || 60000;
    } else if (a.startsWith("--concurrency=")) {
      concurrency = Number(a.split("=")[1]);
    } else if (a === "--concurrency" && argv[i + 1]) {
      concurrency = Number(argv[++i]);
    } else if (a === "--isolated") {
      forceIsolated = true;
    } else if (!a.startsWith("--")) {
      files.push(a);
    }
  }

  const envConc = Number(process.env.RAILY_TEST_CONCURRENCY);
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    if (Number.isInteger(envConc) && envConc >= 1) {
      concurrency = envConc;
    } else {
      const cpus = os.availableParallelism ? os.availableParallelism() : os.cpus().length;
      concurrency =
        process.platform === "darwin"
          ? Math.min(4, Math.max(2, Math.floor(cpus / 2)))
          : Math.min(8, Math.max(2, cpus - 2));
    }
  }

  return { timeoutMs, concurrency, forceIsolated, files };
}

function walkTestFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTestFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith(".test.ts")) {
      out.push(path.relative(ROOT, full).replace(/\\/g, "/"));
    }
  }
  return out;
}

function classifyTests(testFiles, forceIsolated) {
  if (forceIsolated) {
    return { pooled: [], isolated: [...testFiles] };
  }
  const pooled = [];
  const isolated = [];
  for (const rel of testFiles) {
    let content = "";
    try {
      content = fs.readFileSync(path.join(ROOT, rel), "utf8");
    } catch {}
    if (STATEFUL_TEST_RE.test(content)) {
      isolated.push(rel);
    } else {
      pooled.push(rel);
    }
  }
  return { pooled, isolated };
}

function partitionBalanced(testFiles, bucketCount) {
  const n = Math.min(bucketCount, testFiles.length);
  const sized = testFiles
    .map((f) => {
      let size = 1000;
      try {
        size = fs.statSync(path.join(ROOT, f)).size;
      } catch {}
      return { f, size };
    })
    .sort((a, b) => b.size - a.size);

  const buckets = Array.from({ length: n }, () => ({ files: [], total: 0 }));
  for (const item of sized) {
    buckets.sort((a, b) => a.total - b.total);
    buckets[0].files.push(item.f);
    buckets[0].total += item.size;
  }
  return buckets.map((b) => b.files).filter((b) => b.length > 0);
}

function buildNodeTestCmd(files, { timeoutMs, isolation, concurrency }) {
  const args = ["--import", "tsx", "--test", `--test-timeout=${timeoutMs}`];
  if (isolation === "none") {
    args.push("--test-isolation=none");
  } else {
    args.push("--test-isolation=process");
    if (concurrency) args.push(`--test-concurrency=${concurrency}`);
  }
  args.push("--test-reporter=tap", ...files);
  return { cmd: process.execPath, args };
}

function spawnCollected(cmd, args, label) {
  return new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(cmd, args, {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
      env: process.env,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      stdout += d;
    });
    child.stderr.on("data", (d) => {
      stderr += d;
    });
    child.on("exit", (code, signal) => {
      resolve({
        label,
        code: code ?? (signal ? 1 : 0),
        signal,
        durationMs: Date.now() - start,
        stdout,
        stderr,
      });
    });
    child.on("error", (err) => {
      resolve({
        label,
        code: 1,
        signal: null,
        durationMs: Date.now() - start,
        stdout,
        stderr: `${stderr}\n${err.message}`,
      });
    });
  });
}

function parseSummaryCounts(text) {
  const readNum = (key) => {
    const m = text.match(new RegExp(`(?:ℹ|#) ${key} (\\d+)`));
    return m ? Number(m[1]) : 0;
  };
  return {
    tests: readNum("tests"),
    pass: readNum("pass"),
    fail: readNum("fail"),
    skipped: readNum("skipped"),
    cancelled: readNum("cancelled"),
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const targetFiles =
    opts.files.length > 0 ? opts.files : walkTestFiles(SRC_DIR).sort();

  const { pooled, isolated } = classifyTests(targetFiles, opts.forceIsolated);
  const t0 = Date.now();

  const release = await acquireLocalGate("test");
  try {
    process.stdout.write(
      `[test] runner=tsx-pooled total=${targetFiles.length} (pooled=${pooled.length}, isolated=${isolated.length}) concurrency=${opts.concurrency} timeout=${opts.timeoutMs}ms\n`
    );

    const results = [];
    if (pooled.length > 0) {
      const buckets = partitionBalanced(pooled, opts.concurrency);
      const pooledPromises = buckets.map((bucketFiles, idx) => {
        const { cmd, args } = buildNodeTestCmd(bucketFiles, {
          timeoutMs: opts.timeoutMs,
          isolation: "none",
        });
        return spawnCollected(cmd, args, `pool-${idx + 1}(${bucketFiles.length})`);
      });
      results.push(...(await Promise.all(pooledPromises)));
    }

    if (isolated.length > 0) {
      const { cmd, args } = buildNodeTestCmd(isolated, {
        timeoutMs: opts.timeoutMs,
        isolation: "process",
        concurrency: opts.concurrency,
      });
      results.push(await spawnCollected(cmd, args, `isolated(${isolated.length})`));
    }

    let totalTests = 0;
    let totalPass = 0;
    let totalFail = 0;
    let totalSkipped = 0;
    let anyFailed = false;

    for (const r of results) {
      const counts = parseSummaryCounts(r.stdout);
      totalTests += counts.tests;
      totalPass += counts.pass;
      totalFail += counts.fail;
      totalSkipped += counts.skipped;
      if (r.code !== 0) {
        anyFailed = true;
        process.stderr.write(
          `\n--- FAILED ${r.label} (exit=${r.code}, ${(r.durationMs / 1000).toFixed(1)}s) ---\n`
        );
        if (r.stdout) process.stderr.write(`${r.stdout}\n`);
        if (r.stderr) process.stderr.write(`${r.stderr}\n`);
      }
    }

    const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
    process.stdout.write(
      `[test] ${anyFailed ? "FAIL" : "PASS"} ${totalPass}/${totalTests} tests (${totalFail} fail, ${totalSkipped} skipped) in ${elapsedSec}s\n`
    );
    if (anyFailed) process.exit(1);
  } finally {
    release();
  }
}

main();
