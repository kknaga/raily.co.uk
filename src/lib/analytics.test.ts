import assert from "node:assert/strict";
import test from "node:test";
import { buildAnalyticsPayload, trackEvent } from "./analytics";

test("buildAnalyticsPayload strips null and undefined values", () => {
  assert.deepEqual(
    buildAnalyticsPayload("search_submit", {
      has_destination: true,
      source: "home",
      count: 3,
      empty: undefined,
      missing: null,
    }),
    {
      event: "search_submit",
      has_destination: true,
      source: "home",
      count: 3,
    },
  );
  assert.deepEqual(buildAnalyticsPayload("ping"), { event: "ping" });
});

test("trackEvent is a safe no-op without window and pushes to dataLayer when present", () => {
  assert.doesNotThrow(() => trackEvent("ssr_test", { ok: true }));

  const pushed: Array<Record<string, unknown>> = [];
  const fakeWindow = { dataLayer: pushed } as unknown as Window & typeof globalThis;
  const origWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = fakeWindow;
  try {
    trackEvent("corridor_tab_switch", {
      tab: "history",
      corridor: "southall-to-london-liverpool-street",
      ignored: undefined,
    });
    assert.deepEqual(pushed, [
      {
        event: "corridor_tab_switch",
        tab: "history",
        corridor: "southall-to-london-liverpool-street",
      },
    ]);
  } finally {
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  }
});
