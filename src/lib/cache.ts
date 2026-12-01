interface CacheEntry<T> {
  value: T;
  freshUntil: number;
  staleUntil: number;
}

export interface CachedQueryOptions {
  /** Fresh TTL in seconds. */
  ttlSec: number;
  /** Additional seconds past TTL to serve stale data while refreshing in background. */
  swrSec?: number;
  /** Skip caching results that fail this predicate (e.g. empty fallback on transient DB error). */
  shouldCache?: (value: unknown) => boolean;
}

const DEFAULT_MAX_ENTRIES = 600;

export class QueryCache {
  private readonly store = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly maxEntries: number;

  constructor(maxEntries = DEFAULT_MAX_ENTRIES) {
    this.maxEntries = Math.max(16, maxEntries);
  }

  get size(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
    this.inFlight.clear();
  }

  async getOrLoad<T>(
    key: string,
    loader: () => Promise<T>,
    options: CachedQueryOptions,
  ): Promise<T> {
    const now = Date.now();
    const existing = this.store.get(key) as CacheEntry<T> | undefined;

    if (existing) {
      if (now < existing.freshUntil) {
        // Refresh LRU recency
        this.store.delete(key);
        this.store.set(key, existing);
        return existing.value;
      }

      if (now < existing.staleUntil) {
        // Serve stale immediately; kick off at most one background refresh
        this.store.delete(key);
        this.store.set(key, existing);
        if (!this.inFlight.has(key)) {
          void this.runLoader(key, loader, options).catch(() => {
            // Keep stale value until staleUntil expires
          });
        }
        return existing.value;
      }

      this.store.delete(key);
    }

    return this.runLoader(key, loader, options);
  }

  private runLoader<T>(
    key: string,
    loader: () => Promise<T>,
    options: CachedQueryOptions,
  ): Promise<T> {
    const pending = this.inFlight.get(key) as Promise<T> | undefined;
    if (pending) return pending;

    const ttlMs = Math.max(0, options.ttlSec) * 1000;
    const swrMs = Math.max(0, options.swrSec ?? options.ttlSec * 2) * 1000;

    const promise = loader()
      .then((value) => {
        const allow = options.shouldCache ? options.shouldCache(value) : true;
        if (allow && ttlMs > 0) {
          const loadedAt = Date.now();
          this.setEntry(key, {
            value,
            freshUntil: loadedAt + ttlMs,
            staleUntil: loadedAt + ttlMs + swrMs,
          });
        }
        return value;
      })
      .finally(() => {
        if (this.inFlight.get(key) === promise) {
          this.inFlight.delete(key);
        }
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  private setEntry(key: string, entry: CacheEntry<unknown>): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, entry);
  }
}

type GlobalWithCache = typeof globalThis & {
  __railyQueryCache?: QueryCache;
};

const globalForCache = globalThis as GlobalWithCache;

export function getQueryCache(): QueryCache {
  if (!globalForCache.__railyQueryCache) {
    globalForCache.__railyQueryCache = new QueryCache(DEFAULT_MAX_ENTRIES);
  }
  return globalForCache.__railyQueryCache;
}

export function cachedQuery<T>(
  key: string,
  loader: () => Promise<T>,
  options: CachedQueryOptions,
): Promise<T> {
  return getQueryCache().getOrLoad(key, loader, options);
}
