#!/usr/bin/env node
/**
 * Fast, swap-safe Next.js production build runner for raily.
 *
 * Runs `next typegen` -> native TS 7 `tsc --noEmit` -> `RAILY_SKIP_NEXT_TYPECHECK=1 next build`
 * under the shared local `build` gate (max 1 on macOS) to avoid swap thrashing across parallel repos.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { acquireLocalGate } from "./run-local-gate.mjs";

const ROOT = process.cwd();
const NEXT_BIN = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");

function runStep(cmd, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: ROOT,
      stdio: "inherit",
      shell: false,
      env,
    });
    child.on("exit", (code, signal) => {
      if (signal) {
        reject(new Error(`${cmd} terminated by ${signal}`));
      } else if (code !== 0) {
        reject(new Error(`${cmd} ${args.join(" ")} exited with code ${code}`));
      } else {
        resolve();
      }
    });
    child.on("error", reject);
  });
}

function resolveTscBin() {
  const candidates = [
    path.join(ROOT, "node_modules", "@typescript", "native", "bin", "tsc"),
    path.join(ROOT, "node_modules", ".bin", "tsc"),
    path.join(ROOT, "node_modules", ".bin", "tsc6"),
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand)) return cand;
  }
  return "tsc";
}

async function main() {
  const extraBuildArgs = process.argv.slice(2);
  const skipTypecheck = process.env.RAILY_SKIP_BUILD_TYPECHECK === "1";
  const maxOldSpace = process.env.RAILY_BUILD_MAX_OLD_SPACE_MB || "4096";
  const baseNodeOpts = process.env.NODE_OPTIONS || "";
  const buildNodeOpts = baseNodeOpts.includes("--max-old-space-size")
    ? baseNodeOpts
    : `${baseNodeOpts} --max-old-space-size=${maxOldSpace}`.trim();

  const release = await acquireLocalGate("build");
  try {
    const buildEnv = {
      ...process.env,
      NODE_OPTIONS: buildNodeOpts,
    };

    if (!skipTypecheck) {
      await runStep(process.execPath, [NEXT_BIN, "typegen"], buildEnv);
      await runStep(resolveTscBin(), ["--noEmit"], process.env);
    }

    await runStep(process.execPath, [NEXT_BIN, "build", ...extraBuildArgs], {
      ...buildEnv,
      RAILY_SKIP_NEXT_TYPECHECK: "1",
    });
  } catch (err) {
    process.stderr.write(`[build] ${err.message}\n`);
    process.exit(1);
  } finally {
    release();
  }
}

main();
