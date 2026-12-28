import assert from "node:assert/strict";
import test from "node:test";
import { buildRouteRedirectTarget, formatStationSeoTitle } from "./seo";

test("buildRouteRedirectTarget redirects clean legacy routes to canonical crowding URL", () => {
  assert.equal(
    buildRouteRedirectTarget("london-euston-to-manchester-piccadilly"),
    "/crowding/london-euston-to-manchester-piccadilly",
  );
  assert.equal(
    buildRouteRedirectTarget("london-euston-to-manchester-piccadilly", {
      window: "7d",
    }),
    "/crowding/london-euston-to-manchester-piccadilly?tab=reliability&window=7d",
  );
  assert.equal(
    buildRouteRedirectTarget("london-euston-to-manchester-piccadilly", {
      window: "30d",
      date: "2026-12-20",
    }),
    "/crowding/london-euston-to-manchester-piccadilly?tab=reliability&window=30d&date=2026-12-20",
  );
});

test("formatStationSeoTitle disambiguates non-station venue names", () => {
  assert.equal(
    formatStationSeoTitle("MetroCentre", "MCE"),
    "MetroCentre Railway Station (MCE) Crowding & Departures",
  );
  assert.equal(
    formatStationSeoTitle("Manchester Piccadilly", "MAN"),
    "Manchester Piccadilly Railway Station (MAN) Crowding & Departures",
  );
  assert.equal(
    formatStationSeoTitle("Heathrow Terminal 5 Station", "HWV"),
    "Heathrow Terminal 5 Station (HWV) Crowding & Departures",
  );
});
