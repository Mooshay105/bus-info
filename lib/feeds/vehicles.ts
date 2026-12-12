import "server-only";
import { cacheLife } from "next/cache";
import { boxesOverlap, inBox, type Box } from "../map";
import { normalizeKey } from "../normalize";
import type { VehiclePosition } from "../types";
import { downloadFeed } from "./download";
import { enabledFeeds, enabledMapFeeds, mapFeedById, vehicleKey, type FeedConfig } from "./registry";

/**
 * Downloads a feed and decodes every vehicle position in it.
 * @param feed The feed to read.
 * @param vehicleId Feed vehicle id to ask for on its own, for feeds that can filter by vehicle.
 * @returns All vehicle positions, or an empty list if the feed has no key or fails.
 */
export async function fetchFeed(feed: FeedConfig, vehicleId?: string): Promise<VehiclePosition[]> {
  const result = await downloadFeed(feed, undefined, vehicleId);
  return result.ok ? result.positions : [];
}

/**
 * Checks whether a vehicle position matches any of the given keys by id, label or plate.
 * @param vp The vehicle position.
 * @param keys Normalised keys to look for.
 * @returns True when one of the vehicle's identifiers matches.
 */
function matches(vp: VehiclePosition, keys: string[]): boolean {
  return [vp.vehicleId, vp.label, vp.plate].some((value) => value != null && keys.includes(normalizeKey(value)));
}

/** Most live matches one search returns, the same cap as a database search. */
const MAX_LIVE_RESULTS = 50;

/**
 * Finds every vehicle in a bus or map-only feed that matches, cached for about 20 seconds per feed and key set.
 * Fleet numbers repeat between operators in one feed, so a key can match several buses.
 * @param feedId Feed to search.
 * @param keys Normalised identifiers (vehicle id, fleet number, plate) to match.
 * @param vehicleId The bus's own feed vehicle id, if known, so feeds that can filter by vehicle send only that one.
 * @returns The newest position of each matching vehicle, newest first.
 */
export async function findVehiclesInFeed(feedId: string, keys: string[], vehicleId?: string): Promise<VehiclePosition[]> {
  "use cache";
  cacheLife({ stale: 20, revalidate: 20, expire: 60 });
  const feed = mapFeedById(feedId);
  if (!feed || keys.length === 0) return [];
  const newest = new Map<string, VehiclePosition>();
  for (const vp of await fetchFeed(feed, vehicleId)) {
    if (!matches(vp, keys)) continue;
    const id = vehicleKey(feed, vp) ?? "";
    const seen = newest.get(id);
    if (!seen || (vp.timestamp ?? 0) > (seen.timestamp ?? 0)) newest.set(id, vp);
  }
  return [...newest.values()].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
}

/**
 * Searches every enabled feed for vehicles matching one identifier.
 * @param key Normalised identifier typed by the user.
 * @returns Every matching vehicle across feeds, at most MAX_LIVE_RESULTS.
 */
export async function searchFeeds(key: string): Promise<VehiclePosition[]> {
  const results = await Promise.all(enabledFeeds().map((feed) => findVehiclesInFeed(feed.id, [key])));
  return results.flat().slice(0, MAX_LIVE_RESULTS);
}

/** How long after its last report a vehicle stays on the map, in seconds. */
const MAP_MAX_AGE = 15 * 60;

/**
 * Lists every vehicle in a feed that reported recently, cached for about 20 seconds per feed so map viewers share one download.
 * @param feedId Feed to read.
 * @returns The newest position of each vehicle with a stable identifier, leaving out ones silent for over MAP_MAX_AGE.
 */
export async function feedPositions(feedId: string): Promise<VehiclePosition[]> {
  "use cache";
  cacheLife({ stale: 20, revalidate: 20, expire: 60 });
  const feed = mapFeedById(feedId);
  if (!feed) return [];
  const oldest = Date.now() / 1000 - MAP_MAX_AGE;
  const newest = new Map<string, VehiclePosition>();
  for (const vp of await fetchFeed(feed)) {
    if (vp.timestamp != null && vp.timestamp < oldest) continue;
    const id = vehicleKey(feed, vp);
    if (!id) continue;
    const seen = newest.get(id);
    if (!seen || (vp.timestamp ?? 0) > (seen.timestamp ?? 0)) newest.set(id, vp);
  }
  return [...newest.values()];
}

/**
 * Finds every recently reported vehicle inside an area, reading only the feeds whose area overlaps it.
 * @param box Area to search.
 * @returns The vehicles inside the area, from every enabled bus and map-only feed.
 */
export async function vehiclesInBox(box: Box): Promise<VehiclePosition[]> {
  const feeds = enabledMapFeeds().filter((feed) => boxesOverlap(feed.bounds, box));
  const results = await Promise.all(feeds.map((feed) => feedPositions(feed.id)));
  return results.flat().filter((vp) => inBox(box, vp.lat, vp.lon));
}
