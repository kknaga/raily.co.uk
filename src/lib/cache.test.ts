import assert from "node:assert/strict";
import test from "node:test";
import { QueryCache } from "./cache";

test("QueryCache coalesces concurrent in-flight requests and caches fresh hits", async () => {
  const cache = new QueryCache(32);
  let calls = 0;

  const loader = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return { count: calls };
  };

  const [a, b, c] = await Promise.all([
    cache.getOrLoad("k1", loader, { ttlSec: 5 }),
    cache.getOrLoad("k1", loader, { ttlSec: 5 }),
    cache.getOrLoad("k1", loader, { ttlSec: 5 }),
  ]);

  assert.equal(calls, 1);
  assert.deepEqual(a, { count: 1 });
  assert.deepEqual(b, { count: 1 });
  assert.deepEqual(c, { count: 1 });

  const d = await cache.getOrLoad("k1", loader, { ttlSec: 5 });
  assert.equal(calls, 1);
  assert.deepEqual(d, { count: 1 });
});

test("QueryCache serves stale-while-revalidate and refreshes once in background", async () => {
  const cache = new QueryCache(32);
  let calls = 0;

  const loader = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return calls;
  };

  const first = await cache.getOrLoad("swr", loader, {
    ttlSec: 0.02,
    swrSec: 1,
  });
  assert.equal(first, 1);

  // Wait past fresh TTL, still inside SWR window
  await new Promise((r) => setTimeout(r, 35));

  const stale = await cache.getOrLoad("swr", loader, {
    ttlSec: 5,
    swrSec: 5,
  });
  assert.equal(stale, 1);

  // Wait for background refresh to settle
  await new Promise((r) => setTimeout(r, 40));

  const fresh = await cache.getOrLoad("swr", loader, {
    ttlSec: 5,
    swrSec: 5,
  });
  assert.equal(fresh, 2);
  assert.equal(calls, 2);
});

test("QueryCache evicts least-recently-used entries when maxEntries is reached", async () => {
  const cache = new QueryCache(16);
  for (let i = 0; i < 20; i++) {
    await cache.getOrLoad(`k-${i}`, async () => i, { ttlSec: 60 });
  }
  assert.equal(cache.size, 16);
});
