import { timeoutSignal } from "./abort";
import type { TripStop } from "./trips";

/** Transitous's geocoder. It knows every stop in the timetables it carries, plus OpenStreetMap places and addresses, and forgives small spelling mistakes. The form only searches when asked. */
export const GEOCODE_URL = "https://api.transitous.org/api/v1/geocode";

/** Most places one search returns. */
const SEARCH_LIMIT = 6;

/** One area a geocoder match lies in, from country down to suburb. */
interface GeocodeArea {
  /** Area name, e.g. "Canterbury". */
  name: string;
  /** OpenStreetMap admin level; higher is smaller. */
  adminLevel: number;
}

/** One match from the Transitous geocoder. */
export interface GeocodeMatch {
  /** STOP for a timetabled stop, PLACE or ADDRESS for OpenStreetMap data. */
  type: string;
  /** Stop or place name. */
  name: string;
  /** Latitude. */
  lat: number;
  /** Longitude. */
  lon: number;
  /** Areas the match lies in. */
  areas?: GeocodeArea[];
}

/**
 * Turns geocoder matches into stops the trip form can offer.
 * @param matches Matches as the geocoder returned them, best first.
 * @returns Up to six stops, each labelled with the areas it lies in, smallest first, or its own name when no areas are known.
 */
export function toStops(matches: GeocodeMatch[]): (TripStop & { label: string })[] {
  return matches.filter((match) =>
    typeof match?.name === "string" && match.name.trim() &&
    Number.isFinite(match.lat) && Math.abs(match.lat) <= 90 &&
    Number.isFinite(match.lon) && Math.abs(match.lon) <= 180
  ).slice(0, SEARCH_LIMIT).map((match) => {
    const areas = [...(match.areas ?? [])].sort((a, b) => b.adminLevel - a.adminLevel).map((area) => area.name);
    return { name: match.name, label: areas.join(", ") || match.name, lat: match.lat, lon: match.lon };
  });
}

/**
 * Finds stops, stations and places by name.
 * @param query What the user typed, e.g. "Uppsala Centralstation".
 * @param lang Preferred language for place names.
 * @param near A stop to favour matches around, so a short name finds the local stop rather than one abroad.
 * @param signal Aborts the search.
 * @returns Matching places, each with a short name and a longer label that says where it is.
 */
export async function searchStops(query: string, lang: string, near?: TripStop | null, signal?: AbortSignal): Promise<(TripStop & { label: string })[]> {
  const params = new URLSearchParams({ text: query, language: lang });
  if (near) params.set("place", `${near.lat},${near.lon}`);
  const res = await fetch(`${GEOCODE_URL}?${params}`, { signal: timeoutSignal(15_000, signal) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return toStops((await res.json()) as GeocodeMatch[]);
}
