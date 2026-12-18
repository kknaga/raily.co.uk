import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCorridorSlug,
  resolveCorridorFromSlug,
} from "./crowding";

test("buildCorridorSlug and resolveCorridorFromSlug round-trip commuter corridors", () => {
  const slug = buildCorridorSlug("Southall", "London Liverpool Street");
  assert.equal(slug, "southall-to-london-liverpool-street");

  const resolved = resolveCorridorFromSlug(slug);
  assert.ok(resolved);
  assert.equal(resolved.from.crs, "STL");
  assert.equal(resolved.to.crs, "LST");

  const crsResolved = resolveCorridorFromSlug("STL-to-LST");
  assert.ok(crsResolved);
  assert.equal(crsResolved.from.crs, "STL");
  assert.equal(crsResolved.to.crs, "LST");

  assert.equal(resolveCorridorFromSlug("southall-to-southall"), null);
  assert.equal(resolveCorridorFromSlug("invalid-slug"), null);
});
