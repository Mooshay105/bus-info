import type { Mode } from "./map";

/** A point as [latitude, longitude] in degrees. */
export type LatLon = [lat: number, lon: number];

/** Transitous trip planner, which plans on operators' published GTFS timetables and returns their route shapes. */
export const TRANSITOUS_PLAN_URL = "https://api.transitous.org/api/v5/plan";

/** Transitous modes asked for per kind of vehicle. */
export const TRANSITOUS_QUERY_MODES: Record<Mode, string> = {
  bus: "BUS,COACH",
  train: "RAIL",
  metro: "SUBWAY,METRO",
  tram: "TRAM",
  ferry: "FERRY",
};

/** Transitous leg modes that count as each kind of vehicle. */
export const TRANSITOUS_LEG_MODES: Record<Mode, string[]> = {
  bus: ["BUS", "COACH"],
  train: ["RAIL", "HIGHSPEED_RAIL", "LONG_DISTANCE", "NIGHT_RAIL", "REGIONAL_FAST_RAIL", "REGIONAL_RAIL", "SUBURBAN"],
  metro: ["SUBWAY", "METRO"],
  tram: ["TRAM"],
  ferry: ["FERRY"],
};

/** How far a simplified route may stray from the published shape, in metres. */
export const ROUTE_TOLERANCE_M = 8;

/** Departure time searched when a trip has none. */
export const DEFAULT_DEPARTURE = "12:00";

/** One leg of a Transitous itinerary, reduced to the fields used here. */
export interface PlanLeg {
  /** Transitous mode, e.g. "BUS" or "WALK". */
  mode: string;
  /** Route number as shown on the vehicle. */
  routeShortName?: string;
  /** Train or trip number, for operators that publish one. */
  tripShortName?: string;
  /** Path the leg follows. */
  legGeometry?: { points: string; precision: number };
}

/** One Transitous itinerary, reduced to its legs. */
export interface PlanItinerary {
  /** Legs in travel order. */
  legs: PlanLeg[];
}

/**
 * Decodes a Google encoded polyline.
 * @param encoded The encoded string.
 * @param precision Decimal places the points were encoded with, 5 for Google's own format.
 * @returns The points in order.
 */
export function decodePolyline(encoded: string, precision = 5): LatLon[] {
  const factor = 10 ** precision;
  const points: LatLon[] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < encoded.length) {
    lat += next();
    lon += next();
    points.push([lat / factor, lon / factor]);
  }
  return points;
}

/**
 * Encodes points as a Google encoded polyline.
 * @param points The points in order.
 * @param precision Decimal places to keep, 5 for Google's own format.
 * @returns The encoded string.
 */
export function encodePolyline(points: LatLon[], precision = 5): string {
  const factor = 10 ** precision;
  let out = "";
  let prevLat = 0;
  let prevLon = 0;
  const put = (value: number) => {
    let v = value < 0 ? ~(value << 1) : value << 1;
    while (v >= 0x20) {
      out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    out += String.fromCharCode(v + 63);
  };
  for (const [lat, lon] of points) {
    const la = Math.round(lat * factor);
    const lo = Math.round(lon * factor);
    put(la - prevLat);
    put(lo - prevLon);
    prevLat = la;
    prevLon = lo;
  }
  return out;
}

/**
 * Drops points that barely change a line's shape, using the Douglas-Peucker method on a flat local projection.
 * @param points The line.
 * @param toleranceM Furthest a dropped point may lie from the simplified line, in metres.
 * @returns The simplified line, always keeping the first and last point.
 */
export function simplifyPath(points: LatLon[], toleranceM: number): LatLon[] {
  if (points.length < 3) return points;
  const metresPerDegree = 111_320;
  const cos = Math.cos((points[0][0] * Math.PI) / 180);
  const xy = points.map(([lat, lon]) => [lon * metresPerDegree * cos, lat * metresPerDegree]);
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    const [ax, ay] = xy[first];
    const [bx, by] = xy[last];
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    let worst = -1;
    let worstDistance = toleranceM;
    for (let i = first + 1; i < last; i++) {
      const [px, py] = xy[i];
      const t = lengthSq ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq)) : 0;
      const distance = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (distance > worstDistance) {
        worst = i;
        worstDistance = distance;
      }
    }
    if (worst < 0) continue;
    keep[worst] = 1;
    stack.push([first, worst], [worst, last]);
  }
  return points.filter((_, i) => keep[i]);
}

/**
 * Tidies a route number for comparing, ignoring case and spaces.
 * @param value Route number as typed or published.
 * @returns The tidied value.
 */
function routeKey(value: string): string {
  return value.toLowerCase().replace(/\s+/g, "");
}

/**
 * Checks whether a published route number is the one a traveller typed, allowing extra words such as "Bus 3" or "Line 3".
 * @param typed Route as the traveller logged it.
 * @param published Route number from the timetable.
 * @returns True when they name the same route.
 */
export function sameRoute(typed: string, published: string | undefined): boolean {
  if (!published) return false;
  const want = routeKey(published);
  if (!want) return false;
  return routeKey(typed) === want || typed.toLowerCase().split(/[\s,/()-]+/).some((word) => routeKey(word) === want);
}

/**
 * Picks the published shape of the ride from a planner's itineraries: a leg on the logged route when there is one, otherwise any leg of the same kind of vehicle. Among equals, the leg with the most detailed shape wins, since operators that publish no shapes give only straight lines between stops.
 * @param itineraries Itineraries from the planner.
 * @param mode Kind of vehicle the trip was on.
 * @param route Route number the traveller logged, if any.
 * @returns The leg's path, or null when no leg fits.
 */
export function pickLegPath(itineraries: PlanItinerary[], mode: Mode, route: string | null): LatLon[] | null {
  const allowed = TRANSITOUS_LEG_MODES[mode];
  const legs = itineraries.flatMap((it) => it.legs).filter((leg) => allowed.includes(leg.mode) && leg.legGeometry?.points);
  const onRoute = route ? legs.filter((leg) => sameRoute(route, leg.routeShortName) || sameRoute(route, leg.tripShortName)) : [];
  const pool = onRoute.length ? onRoute : legs;
  let best: LatLon[] | null = null;
  for (const leg of pool) {
    const path = decodePolyline(leg.legGeometry!.points, leg.legGeometry!.precision);
    if (path.length >= 2 && (!best || path.length > best.length)) best = path;
  }
  return best;
}

/**
 * Builds the time to plan a trip at: the next date on the same weekday as the trip, at its departure time, in a time zone guessed from the longitude. Timetables only cover the coming weeks, so past trips are planned on a matching future day.
 * @param day Day of the week, 0 for Monday through 6 for Sunday.
 * @param departure Departure time as "HH:MM".
 * @param lon Longitude of the start, for the time zone guess.
 * @param now Current time.
 * @returns The time as an RFC 3339 string with an offset.
 */
export function planTime(day: number, departure: string, lon: number, now: Date): string {
  const offsetHours = Math.max(-12, Math.min(14, Math.round(lon / 15)));
  const local = new Date(now.getTime() + offsetHours * 3_600_000);
  const today = (local.getUTCDay() + 6) % 7;
  const ahead = ((day - today + 7) % 7) || 7;
  const date = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + ahead));
  const pad = (n: number) => String(n).padStart(2, "0");
  const sign = offsetHours < 0 ? "-" : "+";
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${departure}:00${sign}${pad(Math.abs(offsetHours))}:00`;
}
