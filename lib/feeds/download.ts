import type { VehiclePosition } from "../types";
import { decodeVehiclePositions, vehiclePositionsFromJson } from "./protobuf";
import { FEEDS, MAP_ONLY_FEEDS, type FeedConfig } from "./registry";
import { vehiclePositionsFromSiri } from "./siri";

/** Result of downloading one feed: its positions, or why it was skipped. */
export type FeedDownload = { ok: true; positions: VehiclePosition[] } | { ok: false; reason: string };

/** A feed response body and its content type, shared by feeds that read the same URL. */
interface FeedBody {
  /** Content-Type header of the response. */
  type: string;
  /** Raw response body. */
  bytes: ArrayBuffer;
  /** The body parsed as JSON, once the first JSON feed has read it. */
  json?: unknown;
}

/** How long a downloaded body is reused for other feeds asking for the same URL, in milliseconds. */
const SHARE_MS = 5_000;

/** Downloads in flight, plus finished ones from URLs several feeds read kept for SHARE_MS, by URL and headers. */
const shared = new Map<string, Promise<FeedBody>>();

/** URLs that more than one feed reads, worked out on first use. */
let sharedUrls: Set<string> | undefined;

/**
 * Checks whether more than one feed reads a URL, so its body is worth keeping for a few seconds.
 * @param feed The feed asking.
 * @returns True when another feed builds the same URL.
 */
function isSharedUrl(feed: FeedConfig): boolean {
  if (!sharedUrls) {
    const counts = new Map<string, number>();
    for (const f of [...FEEDS, ...MAP_ONLY_FEEDS]) {
      const url = f.request("").url;
      counts.set(url, (counts.get(url) ?? 0) + 1);
    }
    sharedUrls = new Set([...counts].filter(([, n]) => n > 1).map(([url]) => url));
  }
  return sharedUrls.has(feed.request("").url);
}

/**
 * Fetches a URL once for every feed that asks for it at about the same time.
 * @param url Address to fetch.
 * @param headers Request headers.
 * @param timeoutMs How long to wait for the response.
 * @param keep Whether to keep the finished body for SHARE_MS for other feeds reading the same URL.
 * @returns The body and content type; rejects on network or HTTP errors.
 */
function fetchShared(url: string, headers: Record<string, string>, timeoutMs: number, keep: boolean): Promise<FeedBody> {
  const key = JSON.stringify([url, headers]);
  const existing = shared.get(key);
  if (existing) return existing;
  const request = (async () => {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { type: res.headers.get("content-type") ?? "", bytes: await res.arrayBuffer() };
  })();
  shared.set(key, request);
  const forget = () => {
    if (shared.get(key) === request) shared.delete(key);
  };
  request.then(() => (keep ? setTimeout(forget, SHARE_MS).unref?.() : forget()), forget);
  return request;
}

/**
 * Downloads a feed and decodes every vehicle position in it, reporting why when it can't.
 * Feeds reading the same URL at about the same time share one download.
 * @param feed The feed to read.
 * @param timeoutMs How long to wait for the response.
 * @param vehicleId Feed vehicle id to ask for on its own, for feeds that can filter by vehicle.
 * @returns The positions, or a reason such as a missing key or an HTTP error.
 */
export async function downloadFeed(feed: FeedConfig, timeoutMs = 10_000, vehicleId?: string): Promise<FeedDownload> {
  const key = feed.keyEnv ? process.env[feed.keyEnv] : "";
  if (feed.keyEnv && !key) return { ok: false, reason: `${feed.keyEnv} is not set` };
  const { url, headers } = feed.request(key ?? "", vehicleId);
  try {
    const body = await fetchShared(url, { "User-Agent": "buss-info/0.1", ...headers }, timeoutMs, !vehicleId && isSharedUrl(feed));
    const { type, bytes } = body;
    const positions = type.includes("json")
      ? vehiclePositionsFromJson((body.json ??= JSON.parse(new TextDecoder().decode(bytes))), feed.id)
      : type.includes("xml")
        ? vehiclePositionsFromSiri(new TextDecoder().decode(bytes), feed.id)
        : decodeVehiclePositions(new Uint8Array(bytes), feed.id);
    const { adjust } = feed;
    return { ok: true, positions: adjust ? positions.flatMap((vp) => adjust(vp) ?? []) : positions };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}
