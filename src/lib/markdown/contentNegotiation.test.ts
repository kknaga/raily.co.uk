import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  estimateMarkdownTokens,
  isMarkdownNegotiablePath,
  prefersMarkdown,
} from "./contentNegotiation";

describe("markdown content negotiation", () => {
  it("matches explicit text/markdown Accept headers and rejects browsers/wildcards", () => {
    assert.equal(prefersMarkdown("text/markdown"), true);
    assert.equal(prefersMarkdown("text/x-markdown;q=0.9, text/html;q=0.5"), true);
    assert.equal(prefersMarkdown("text/html, text/markdown;q=0.8"), false);
    assert.equal(prefersMarkdown("text/markdown;q=0"), false);
    assert.equal(prefersMarkdown("text/html,application/xhtml+xml,*/*;q=0.8"), false);
    assert.equal(prefersMarkdown("*/*"), false);
    assert.equal(prefersMarkdown(null), false);
    assert.equal(prefersMarkdown(""), false);
  });

  it("identifies negotiable raily routes", () => {
    assert.equal(isMarkdownNegotiablePath("/"), true);
    assert.equal(isMarkdownNegotiablePath("/crowding"), true);
    assert.equal(isMarkdownNegotiablePath("/crowding/london-paddington-to-reading"), true);
    assert.equal(isMarkdownNegotiablePath("/station/PAD"), true);
    assert.equal(isMarkdownNegotiablePath("/route/london-paddington-to-reading"), true);
    assert.equal(isMarkdownNegotiablePath("/crowding/london-paddington-to-reading/history"), false);
    assert.equal(isMarkdownNegotiablePath("/api/health"), false);
    assert.equal(isMarkdownNegotiablePath("/privacy"), false);
  });

  it("estimates markdown token count conservatively", () => {
    assert.equal(estimateMarkdownTokens(""), 1);
    assert.equal(estimateMarkdownTokens("12345678"), 2);
  });
});
