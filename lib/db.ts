import "server-only";
import { createDb, type Db } from "@/db/client";
import { applySchema } from "@/db/schema";

let database: Db | undefined;

/**
 * Works out which database getDb connects to, for showing admins without revealing credentials.
 * @returns The host of the Turso URL, or the SQLite file path when no Turso URL is set.
 */
export function databaseHost(): string {
  const url = process.env.TURSO_DATABASE_URL || (process.env.VERCEL ? "file:/tmp/buss-info.db" : "file:local.db");
  if (url.startsWith("file:")) return url;
  try {
    return new URL(url).host;
  } catch {
    return "unreadable URL";
  }
}
let ready: Promise<void> | undefined;

/**
 * Returns the Drizzle database once it is ready, applying the schema the first time.
 * Uses Turso when TURSO_DATABASE_URL is set; otherwise a local SQLite file (local.db, or /tmp on Vercel).
 * The schema promise is shared per process, but a failure (e.g. a fetch aborted when a
 * prerender ends) is not cached: the next call retries instead of failing forever.
 * @returns The database.
 */
export async function getDb(): Promise<Db> {
  database ??= createDb(
    process.env.TURSO_DATABASE_URL || (process.env.VERCEL ? "file:/tmp/buss-info.db" : "file:local.db"),
    process.env.TURSO_AUTH_TOKEN,
  );
  ready ??= applySchema(database.$client).catch((err: unknown) => {
    ready = undefined;
    throw err;
  });
  await ready;
  return database;
}

/** How many times a write transaction is tried while another one holds the database lock. */
const BUSY_ATTEMPTS = 8;

/**
 * Runs a write transaction, trying again with a short growing pause while another writer holds the lock.
 * libSQL fails a transaction at once with SQLITE_BUSY instead of waiting, so two requests writing at the same moment would otherwise fail.
 * @param work Queries to run inside the transaction; it may be run more than once, so it must not have side effects outside the database.
 * @returns What work returns.
 */
export async function writeTransaction<T>(work: (tx: Parameters<Parameters<Db["transaction"]>[0]>[0]) => Promise<T>): Promise<T> {
  const db = await getDb();
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction(work);
    } catch (err) {
      const busy = (err as { code?: string } | null)?.code === "SQLITE_BUSY" || (err as { cause?: { code?: string } } | null)?.cause?.code === "SQLITE_BUSY";
      if (!busy || attempt >= BUSY_ATTEMPTS) throw err;
      await new Promise((resolve) => setTimeout(resolve, 10 * 2 ** attempt + Math.random() * 20));
    }
  }
}
