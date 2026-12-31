/**
 * RFC 9110 HTTP `Accept: text/markdown` content negotiation helpers for raily.co.uk.
 */

interface ParsedAcceptRange {
  mediaType: string;
  q: number;
}

function parseQValue(params: string[]): number {
  for (const part of params) {
    const trimmed = part.trim().toLowerCase();
    if (trimmed.startsWith("q=")) {
      const val = Number.parseFloat(trimmed.slice(2));
      if (Number.isFinite(val)) {
        return Math.max(0, Math.min(1, val));
      }
      return 0;
    }
  }
  return 1;
}

function parseAcceptHeader(header: string): ParsedAcceptRange[] {
  return header
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [rawType, ...params] = entry.split(";");
      return {
        mediaType: (rawType ?? "").trim().toLowerCase(),
        q: parseQValue(params),
      };
    })
    .filter((item) => item.mediaType.length > 0);
}

/**
 * Returns true when an HTTP `Accept` header explicitly asks for `text/markdown`
 * (or `text/x-markdown`) with `q > 0` and priority >= `text/html`.
 * Standard browser Accept headers and wildcard `* / *` return false.
 */
export function prefersMarkdown(acceptHeader: string | null | undefined): boolean {
  if (!acceptHeader) return false;
  const lower = acceptHeader.toLowerCase();
  if (!lower.includes("text/markdown") && !lower.includes("text/x-markdown")) {
    return false;
  }

  const ranges = parseAcceptHeader(acceptHeader);
  let mdQ = -1;
  let htmlQ = -1;

  for (const r of ranges) {
    if (r.mediaType === "text/markdown" || r.mediaType === "text/x-markdown") {
      if (r.q > mdQ) mdQ = r.q;
    } else if (r.mediaType === "text/html") {
      if (r.q > htmlQ) htmlQ = r.q;
    }
  }

  if (mdQ <= 0) return false;
  if (htmlQ > mdQ) return false;
  return true;
}

/**
 * Estimates LLM token count for `X-Markdown-Tokens` header (~4 UTF-8 bytes/token).
 */
export function estimateMarkdownTokens(markdown: string): number {
  const bytes = Buffer.byteLength(markdown, "utf8");
  return Math.max(1, Math.ceil(bytes / 4));
}

/**
 * Returns true for paths backed by the origin-native Markdown renderer:
 * homepage `/`, `/crowding`, `/crowding/<slug>`, `/station/<code>`, `/route/<slug>`.
 */
export function isMarkdownNegotiablePath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/") return true;
  if (clean === "/crowding") return true;
  if (/^\/crowding\/[^/]+$/.test(clean)) return true;
  if (/^\/station\/[^/]+$/.test(clean)) return true;
  if (/^\/route\/[^/]+$/.test(clean)) return true;
  return false;
}
