import assert from "node:assert/strict";
import test from "node:test";
import { buildPathWithParams, buildUpdatedUrl } from "./url-state";

test("buildUpdatedUrl sets, updates, deletes params and preserves hash & unrelated params", () => {
  assert.equal(
    buildUpdatedUrl("https://raily.co.uk/reliability?tab=stations&window=7d#top", {
      sort: "cancellations",
      q: "York",
    }),
    "/reliability?tab=stations&window=7d&sort=cancellations&q=York#top",
  );

  assert.equal(
    buildUpdatedUrl("https://raily.co.uk/train/123?from=PAD&to=RDG&tab=history", {
      tab: null,
      dow: "",
      year: undefined,
    }),
    "/train/123?from=PAD&to=RDG",
  );

  assert.equal(
    buildUpdatedUrl("https://raily.co.uk/stats?toc=XR", {
      toc: null,
    }),
    "/stats",
  );
});

test("buildPathWithParams omits empty values and formats clean query strings", () => {
  assert.equal(
    buildPathWithParams("/route/paddington-to-reading", {
      window: "30d",
      date: "2026-12-20",
      filter: "",
      empty: null,
    }),
    "/route/paddington-to-reading?window=30d&date=2026-12-20",
  );
  assert.equal(
    buildPathWithParams("/stats", { toc: null, dow: undefined }),
    "/stats",
  );
});
