import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

type GlobalWithDb = typeof globalThis & {
  __railyPool?: Pool;
  __railyDb?: NodePgDatabase<typeof schema>;
};

const globalForDb = globalThis as GlobalWithDb;

function getConnectionString(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL environment variable is not set. Check your .env file.",
    );
  }
  return url;
}

export function getPool(): Pool {
  if (!globalForDb.__railyPool) {
    const pool = new Pool({
      connectionString: getConnectionString(),
      max: 12,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
    pool.on("error", (err) => {
      console.error("[db] Unexpected idle client error:", err);
    });
    globalForDb.__railyPool = pool;
  }
  return globalForDb.__railyPool;
}

export function getDb(): NodePgDatabase<typeof schema> {
  if (!globalForDb.__railyDb) {
    globalForDb.__railyDb = drizzle(getPool(), { schema });
  }
  return globalForDb.__railyDb;
}

export const db = new Proxy({} as NodePgDatabase<typeof schema>, {
  get(_target, prop, receiver) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, instance);
    if (typeof value === "function") {
      return value.bind(instance);
    }
    return value ?? receiver;
  },
});

export async function closeDb(): Promise<void> {
  if (globalForDb.__railyPool) {
    await globalForDb.__railyPool.end();
    globalForDb.__railyPool = undefined;
    globalForDb.__railyDb = undefined;
  }
}
