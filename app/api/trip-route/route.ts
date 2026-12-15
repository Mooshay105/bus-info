import { MODES, type Mode } from "@/lib/map";
import {
  DEFAULT_DEPARTURE,
  encodePolyline,
  pickLegPath,
  planTime,
  ROUTE_TOLERANCE_M,
  simplifyPath,
  TRANSITOUS_PLAN_URL,
  TRANSITOUS_QUERY_MODES,
  type LatLon,
  type PlanItinerary,
} from "@/lib/trip-routes";

const USER_AGENT = "buss-info/0.1";

const FOUND_CACHE = "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=604800";

const MISSING_CACHE = "public, max-age=3600, s-maxage=86400";

function point(value: string | null): LatLon | null {
  const parts = value?.split(",").map((part) => part.trim() ? Number(part) : NaN);
  if (parts?.length !== 2 || parts.some((n) => !Number.isFinite(n))) return null;
  const [lat, lon] = parts;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return [lat, lon];
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const mode = params.get("mode") as Mode;
  const from = point(params.get("from"));
  const to = point(params.get("to"));
  const route = params.get("route")?.trim().slice(0, 40) || null;
  const day = Number(params.get("day") ?? 0);
  const time = params.get("time") ?? DEFAULT_DEPARTURE;
  if (!MODES.includes(mode) || !from || !to || !Number.isInteger(day) || day < 0 || day > 6 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return Response.json({ error: "Give mode, from=lat,lon, to=lat,lon and optionally route, day (0-6) and time (HH:MM)" }, { status: 400 });
  }

  const query = new URLSearchParams({
    fromPlace: from.join(","),
    toPlace: to.join(","),
    time: planTime(day, time, from[1], new Date()),
    transitModes: TRANSITOUS_QUERY_MODES[mode],
    maxTransfers: "0",
    searchWindow: "3600",
    numItineraries: "10",
  });
  let itineraries: PlanItinerary[];
  try {
    const res = await fetch(`${TRANSITOUS_PLAN_URL}?${query}`, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    itineraries = ((await res.json()) as { itineraries?: PlanItinerary[] }).itineraries ?? [];
  } catch (error) {
    console.error("Trip route lookup failed", error);
    return Response.json({ error: "The route planner did not answer" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }

  const path = pickLegPath(itineraries, mode, route);
  if (!path) return Response.json({ path: null }, { headers: { "Cache-Control": MISSING_CACHE } });
  const full = [from, ...simplifyPath(path, ROUTE_TOLERANCE_M), to];
  return Response.json({ path: encodePolyline(full) }, { headers: { "Cache-Control": FOUND_CACHE } });
}
