import type { TripStop } from "./trips";

/** OpenStreetMap's place search, used to find stops by name. Its policy allows about one search a second, so the form only searches when asked. */
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";

/** Most places one search returns. */
const SEARCH_LIMIT = 6;

/**
 * Finds stops, stations and places by name on OpenStreetMap.
 * @param query What the user typed, e.g. "Uppsala Centralstation".
 * @param lang Preferred language for place names.
 * @param signal Aborts the search.
 * @returns Matching places, each with a short name and a longer label that says where it is.
 */
export async function searchStops(query: string, lang: string, signal?: AbortSignal): Promise<(TripStop & { label: string })[]> {
  const params = new URLSearchParams({ q: query, format: "jsonv2", limit: String(SEARCH_LIMIT), "accept-language": lang });
  const res = await fetch(`${NOMINATIM_URL}?${params}`, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const places = (await res.json()) as { name?: string; display_name: string; lat: string; lon: string }[];
  return places.map((place) => ({
    name: place.name || place.display_name.split(",")[0],
    label: place.display_name,
    lat: Number(place.lat),
    lon: Number(place.lon),
  }));
}
