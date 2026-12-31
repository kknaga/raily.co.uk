#!/usr/bin/env node
/**
 * Lightweight local concurrency semaphore for heavy commands (tsc, next build, test suites)
 * so parallel agents on a 16 GB macOS laptop queue cleanly instead of thrashing swap.
 *
 * Bypassed automatically on Linux servers (kkmet-big already uses BUILD_LOCK) or when
 * SKINDB_NO_GATE=1 is set.
 *
 * Usage (CLI):
 *   node scripts/run-local-gate.mjs <kind: typecheck|build|test> [--slots N] -- <cmd> [args...]
 *
 * Usage (API):
 *   import { acquireLocalGate } from "./run-local-gate.mjs";
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const GATE_ROOT = path.join(os.tmpdir(), "skindb-local-gate");
const STALE_LOCK_MS = 10 * 60 * 1000;
const POLL_MS = 150;

const DEFAULT_MAC_SLOTS = {
  typecheck: 2,
  build: 1,
  test: 2,
};

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code === "EPERM";
  }
}

function defaultSlotsFor(kind) {
  const envKey = `SKINDB_GATE_${kind.toUpperCase()}_SLOTS`;
  const envVal = Number(process.env[envKey]);
  if (Number.isInteger(envVal) && envVal >= 1) return envVal;
  if (process.env.SKINDB_NO_GATE === "1" || process.env.CI === "true") return 0;
  // On Linux production/build servers (e.g. kkmet-big with 29 GiB RAM + BUILD_LOCK), don't serialize locally.
  if (process.platform !== "darwin") return 0;
  return DEFAULT_MAC_SLOTS[kind] ?? 1;
}

function tryAcquireSlot(kind, maxSlots) {
  fs.mkdirSync(GATE_ROOT, { recursive: true });
  for (let i = 0; i < maxSlots; i++) {
    const slotDir = path.join(GATE_ROOT, `${kind}-slot-${i}.lock`);
    const ownerFile = path.join(slotDir, "owner.json");
    try {
      fs.mkdirSync(slotDir);
      fs.writeFileSync(
        ownerFile,
        JSON.stringify({
          pid: process.pid,
          kind,
          cwd: process.cwd(),
          ts: Date.now(),
        })
      );
      return slotDir;
    } catch (err) {
      if (!err || err.code !== "EEXIST") continue;
      // Check if existing holder is dead or stale
      try {
        const raw = fs.readFileSync(ownerFile, "utf8");
        const meta = JSON.parse(raw);
        const ageMs = Date.now() - Number(meta.ts || 0);
        if (!isPidAlive(meta.pid) || ageMs > STALE_LOCK_MS) {
          fs.rmSync(slotDir, { recursive: true, force: true });
        }
      } catch {
        // Incomplete or unreadable lock dir — check directory mtime before reclaiming
        try {
          const st = fs.statSync(slotDir);
          if (Date.now() - st.mtimeMs > 5000) {
            fs.rmSync(slotDir, { recursive: true, force: true });
          }
        } catch {}
      }
    }
  }
  return null;
}

function listHolders(kind, maxSlots) {
  const holders = [];
  for (let i = 0; i < maxSlots; i++) {
    const ownerFile = path.join(GATE_ROOT, `${kind}-slot-${i}.lock`, "owner.json");
    try {
      const meta = JSON.parse(fs.readFileSync(ownerFile, "utf8"));
      if (meta.pid) holders.push(`pid:${meta.pid}`);
    } catch {}
  }
  return holders;
}

export async function acquireLocalGate(kind, opts = {}) {
  const maxSlots =
    typeof opts.maxSlots === "number" ? opts.maxSlots : defaultSlotsFor(kind);
  if (maxSlots <= 0) {
    return () => {};
  }

  const start = Date.now();
  let loggedWait = false;
  let slotDir = tryAcquireSlot(kind, maxSlots);

  while (!slotDir) {
    if (!loggedWait && Date.now() - start > 1500) {
      loggedWait = true;
      const holders = listHolders(kind, maxSlots);
      process.stderr.write(
        `[gate:${kind}] waiting for local slot (max=${maxSlots}, active=${holders.join(",") || "busy"})\n`
      );
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
    slotDir = tryAcquireSlot(kind, maxSlots);
  }

  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try {
      fs.rmSync(slotDir, { recursive: true, force: true });
    } catch {}
  };

  process.once("exit", release);
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.once(sig, () => {
      release();
      process.exit(sig === "SIGINT" ? 130 : 143);
    });
  }

  return release;
}

async function runCli() {
  const argv = process.argv.slice(2);
  const sepIdx = argv.indexOf("--");
  if (sepIdx === -1 || sepIdx === 0 || sepIdx === argv.length - 1) {
    process.stderr.write(
      "Usage: node scripts/run-local-gate.mjs <kind> [--slots N] -- <cmd> [args...]\n"
    );
    process.exit(2);
  }
  const kind = argv[0];
  let maxSlots;
  for (let i = 1; i < sepIdx; i++) {
    if (argv[i] === "--slots" && argv[i + 1]) {
      maxSlots = Number(argv[i + 1]);
      i++;
    }
  }
  const cmd = argv[sepIdx + 1];
  const cmdArgs = argv.slice(sepIdx + 2);

  const release = await acquireLocalGate(kind, { maxSlots });
  const child = spawn(cmd, cmdArgs, {
    stdio: "inherit",
    shell: false,
    env: process.env,
  });
  child.on("exit", (code, signal) => {
    release();
    if (signal) {
      process.kill(process.pid, signal);
    } else {
      process.exit(code ?? 1);
    }
  });
  child.on("error", (err) => {
    release();
    process.stderr.write(`[gate:${kind}] failed to spawn ${cmd}: ${err.message}\n`);
    process.exit(1);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runCli();
}
