import "server-only";
import { and, asc, desc, eq, like, not } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { edits, photos } from "@/db/schema";
import { getBus, getLastSeen, saveLastSeen } from "./buses";
import { busContributors, type Contributor } from "./contributors";
import { getDb } from "./db";
import { mapFeedById, vehicleKey } from "./feeds/registry";
import { findVehiclesInFeed } from "./feeds/vehicles";
import { incompleteBuses, type MissingFilters } from "./missing";
import { normalizeKey } from "./normalize";
import type { Bus, LastSeen } from "./types";

/** Cache tag on everything read from bus records. Expire it when a review changes a bus or its photos. */
export const BUS_DATA_TAG = "bus-data";

/** Cache tag on what the admin pages know about submissions. Expire it when a user submits an edit. */
export const SUBMISSIONS_TAG = "submissions";

/** Everything a bus page shows from the database, apart from the live position. */
export interface BusRecord {
  /** The bus itself. */
  bus: Bus;
  /** Approved uploads, newest first. */
  uploads: { url: string; author: string | null }[];
  /** People whose approved edits or photos made the record. */
  contributors: Contributor[];
}

/**
 * Loads a bus page's data from the cache shared by every server, reading the database about once an hour per bus.
 * The old copy is kept for a week, and a missing bus is only remembered briefly because its id may be taken soon.
 * @param id Internal bus id.
 * @returns The record, or null when the bus does not exist.
 */
export async function cachedBusRecord(id: number): Promise<BusRecord | null> {
  "use cache: remote";
  cacheTag(BUS_DATA_TAG);
  const bus = await getBus(id);
  if (!bus) {
    cacheLife({ stale: 30, revalidate: 60, expire: 300 });
    return null;
  }
  cacheLife({ stale: 300, revalidate: 3600, expire: 604800 });
  const db = await getDb();
  const [uploads, contributors] = await Promise.all([
    db
      .select({ url: photos.url, author: photos.author })
      .from(photos)
      .where(and(eq(photos.bus_id, id), eq(photos.status, "approved")))
      .orderBy(desc(photos.id)),
    busContributors(db, id),
  ]);
  return { bus, uploads, contributors };
}

/**
 * Loads the last stored position of a bus, cached for about a minute.
 * @param busId Internal bus id.
 * @returns The stored position, or null if the bus has never been seen.
 */
export async function cachedLastSeen(busId: number): Promise<LastSeen | null> {
  "use cache: remote";
  cacheLife({ stale: 30, revalidate: 60, expire: 300 });
  return (await getLastSeen(busId)) ?? null;
}

/**
 * Looks a bus up in its live feed and stores what it finds, at most about once every 20 seconds per bus however many people watch it.
 * @param busId Internal bus id.
 * @returns The feed of the bus and its newest known position, or null when the bus does not exist.
 */
export async function locateBus(busId: number): Promise<{ feedId: string | null; lastSeen: LastSeen | null } | null> {
  "use cache: remote";
  cacheLife({ stale: 20, revalidate: 20, expire: 60 });
  const bus = (await cachedBusRecord(busId))?.bus;
  if (!bus) return null;
  if (bus.feed_id) {
    const feed = mapFeedById(bus.feed_id);
    const ids = bus.gtfs_vehicle_id ? [bus.gtfs_vehicle_id] : [bus.fleet_number, bus.plate];
    const keys = [...new Set(ids.filter((v): v is string => Boolean(v)).map(normalizeKey))].sort();
    const found = await findVehiclesInFeed(bus.feed_id, keys, bus.gtfs_vehicle_id ?? undefined);
    const own = bus.gtfs_vehicle_id
      ? found.filter((vp) => normalizeKey(vehicleKey(feed, vp)) === keys[0])
      : found;
    if (own.length === 1) await saveLastSeen(bus.id, own[0]);
  }
  return { feedId: bus.feed_id, lastSeen: (await getLastSeen(bus.id)) ?? null };
}

/**
 * Loads one page of incomplete buses, cached for a few minutes per set of filters.
 * @param filters Country, missing detail and cursor.
 * @returns What incompleteBuses returns.
 */
export async function cachedIncompleteBuses(filters: MissingFilters): ReturnType<typeof incompleteBuses> {
  "use cache: remote";
  cacheTag(BUS_DATA_TAG, SUBMISSIONS_TAG);
  cacheLife({ stale: 30, revalidate: 600, expire: 86400 });
  return incompleteBuses(await getDb(), filters);
}

/**
 * Lists the pending edits people submitted, leaving out imported ones, which outnumber them by thousands.
 * Reviewed edits stay in the list until it refreshes, so check the status again when loading them.
 * @returns Edit ids, oldest first.
 */
export async function pendingHumanEditIds(): Promise<number[]> {
  "use cache: remote";
  cacheTag(SUBMISSIONS_TAG);
  cacheLife({ stale: 30, revalidate: 3600, expire: 86400 });
  const rows = await (await getDb())
    .select({ id: edits.id })
    .from(edits)
    .where(and(eq(edits.status, "pending"), not(like(edits.user_id, "agent:%"))))
    .orderBy(asc(edits.id));
  return rows.map((row) => row.id);
}

/**
 * Lists everyone who has ever submitted an edit or a photo.
 * @returns Clerk ids, plus the "agent:" ids of imports.
 */
export async function submitterIds(): Promise<string[]> {
  "use cache: remote";
  cacheTag(SUBMISSIONS_TAG);
  cacheLife({ stale: 30, revalidate: 3600, expire: 86400 });
  const db = await getDb();
  const [editors, uploaders] = await Promise.all([
    db.selectDistinct({ id: edits.user_id }).from(edits),
    db.selectDistinct({ id: photos.user_id }).from(photos),
  ]);
  return [...new Set([...editors, ...uploaders].map((row) => row.id))];
}
