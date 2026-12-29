import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const SRC_DIR = path.resolve(process.cwd(), "src");
const SKIP_DIRS = new Set(["node_modules", ".next", "dist", "build", "__tests__"]);

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith(".")) {
        out.push(...walkSourceFiles(path.join(dir, entry.name)));
      }
    } else if (
      /\.(tsx|ts|jsx|js)$/.test(entry.name) &&
      !/\.(test|spec|d)\.(tsx|ts|jsx|js)$/.test(entry.name)
    ) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

function getHandlerSnippet(content: string, lines: string[], kdLineIdx: number): string {
  const line = lines[kdLineIdx] ?? "";
  const namedMatch = line.match(/\bonKeyDown\s*=\s*\{\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\}/);
  if (namedMatch) {
    const fnName = namedMatch[1];
    const fnRe = new RegExp(`(?:const|let|function)\\s+${fnName}\\b`);
    const match = fnRe.exec(content);
    if (match) {
      return content.slice(match.index, match.index + 1600);
    }
  }
  return lines.slice(kdLineIdx, Math.min(lines.length, kdLineIdx + 25)).join("\n");
}

describe("CJK IME composition guards", () => {
  const files = walkSourceFiles(SRC_DIR);

  it("guards every <input>/<textarea> onKeyDown that handles Enter/Arrow/Escape with isComposing and keyCode 229", () => {
    const violations: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      if (!content.includes("onKeyDown")) continue;
      const lines = content.split("\n");
      const rel = path.relative(process.cwd(), file);

      for (let i = 0; i < lines.length; i++) {
        if (!/<(input|textarea)\b/.test(lines[i])) continue;
        const tagChunk = lines.slice(i, Math.min(lines.length, i + 40)).join("\n");
        const kdMatch = /\bonKeyDown\s*=/.exec(tagChunk);
        if (!kdMatch) continue;
        const beforeKd = tagChunk.slice(0, kdMatch.index);
        if (beforeKd.includes("/>") || beforeKd.includes("</")) continue;

        const kdLineIdx = i + beforeKd.split("\n").length - 1;
        const snippet = getHandlerSnippet(content, lines, kdLineIdx);

        const handlesImeSensitiveKey =
          /['"](?:Enter|ArrowDown|ArrowUp|Escape)['"]/.test(snippet);
        if (!handlesImeSensitiveKey) continue;

        const hasComposing = /isComposing|isComposingRef/.test(snippet);
        const hasSafari229 = /\b229\b/.test(snippet);
        if (!hasComposing || !hasSafari229) {
          violations.push(
            `${rel}:${kdLineIdx + 1} missing ${[
              !hasComposing && "isComposing",
              !hasSafari229 && "keyCode === 229",
            ]
              .filter(Boolean)
              .join(" & ")}`
          );
        }
      }
    }

    assert.deepEqual(
      violations,
      [],
      `Unguarded input/textarea onKeyDown handlers found (breaks CJK IME composition):\n${violations.join("\n")}`
    );
  });

  it("includes Safari keyCode 229 wherever isComposing is checked in a keydown handler", () => {
    const violations: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      if (!content.includes("isComposing")) continue;
      const lines = content.split("\n");
      const rel = path.relative(process.cwd(), file);

      for (let i = 0; i < lines.length; i++) {
        if (!/\.isComposing\b/.test(lines[i])) continue;
        const windowText = lines
          .slice(Math.max(0, i - 2), Math.min(lines.length, i + 4))
          .join("\n");
        if (!/\b229\b/.test(windowText)) {
          violations.push(`${rel}:${i + 1} checks isComposing without Safari keyCode 229 guard`);
        }
      }
    }

    assert.deepEqual(
      violations,
      [],
      `Incomplete IME guards missing Safari keyCode === 229:\n${violations.join("\n")}`
    );
  });
});
