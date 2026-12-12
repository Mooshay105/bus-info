import type { Box, Mode } from "../map";
import type { Country, VehiclePosition } from "../types";

/** A VehiclePosition field that can identify a vehicle. */
export type IdentityField = "vehicleId" | "label" | "plate";

/** A GTFS-Realtime VehiclePositions feed the site can read. */
export interface FeedConfig {
  /** Stable id stored on buses.feed_id. */
  id: string;
  /** Human name of the feed or operator. */
  name: string;
  /** Country the feed covers. */
  country: Country;
  /** Environment variable holding the API key, or null for keyless feeds. */
  keyEnv: string | null;
  /** Area the feed's buses run in, roughly, so the map only downloads feeds it can see. */
  bounds: Box;
  /**
   * Fields that stay the same for a vehicle across feed updates, tried in order.
   * Defaults to vehicle id, then label, then plate. Some feeds put trip or session data in the vehicle id.
   */
  identity?: IdentityField[];
  /** Whether the fleet number can be guessed from the last five digits of a Samtrafiken vehicle id. */
  guessFleet?: boolean;
  /** Vehicle id groups (digits 8–11) whose last digits are not fleet numbers, so no guess is made. */
  noGuessGroups?: string[];
  /**
   * Tidies or drops a position before it is used, for feeds that mix in other vehicles or put data in the wrong field.
   * Returns null to drop the position.
   */
  adjust?: (vp: VehiclePosition) => VehiclePosition | null;
  /** Turns the feed's route id into the route number shown on the bus, for feeds whose ids carry extra parts. */
  routeName?: (routeId: string) => string;
  /** Kind of vehicle the feed carries when its timetable doesn't say. Defaults to bus. */
  mode?: Mode;
  /** Feed id whose timetable routes this feed shares, when several feeds come from one operator. */
  routesFrom?: string;
  /** Picks the name the map shows for a vehicle, for map-only feeds; null shows the kind of vehicle and its route instead. */
  vehicleName?: (vp: VehiclePosition) => string | null;
  /** False when the feed's vehicle ids change between trips, so its vehicles can't have their own pages. Defaults to true. */
  stableVehicleIds?: boolean;
  /**
   * Builds the request URL and headers from the API key.
   * When a vehicle id is given, a feed that can filter by vehicle asks for just that vehicle; others ignore it.
   */
  request: (key: string, vehicleId?: string) => { url: string; headers?: Record<string, string> };
}

/**
 * Builds a Trafiklab GTFS Sweden 3 realtime feed for one operator.
 * @param operator Operator slug used in the Samtrafiken URL, e.g. "sl".
 * @param name Display name.
 * @param bounds Area the operator runs in.
 * @param noGuessGroups Vehicle id groups to skip when guessing fleet numbers.
 * @returns The feed config.
 */
function sweden(operator: string, name: string, bounds: Box, noGuessGroups: string[] = []): FeedConfig {
  return {
    id: `se-${operator}`,
    name,
    country: "SE",
    keyEnv: "TRAFIKLAB_KEY",
    bounds,
    guessFleet: true,
    noGuessGroups,
    request: (key) => ({
      url: `https://opendata.samtrafiken.se/gtfs-rt-sweden/${operator}/VehiclePositionsSweden.pb?key=${encodeURIComponent(key)}`,
    }),
  };
}

/**
 * Builds an adjust function for feeds that put the number plate in the label, moving plate-shaped labels to the plate.
 * @param plate Pattern a label must match to count as a plate.
 * @returns The adjust function.
 */
function labelAsPlate(plate: RegExp): (vp: VehiclePosition) => VehiclePosition {
  return (vp) => (vp.label && plate.test(vp.label) ? { ...vp, plate: vp.plate ?? vp.label, label: null } : vp);
}

/**
 * Builds an adjust function for feeds whose vehicle id is the number plate, copying plate-shaped ids into the plate.
 * @param plate Pattern a vehicle id must match to count as a plate.
 * @returns The adjust function.
 */
function idAsPlate(plate: RegExp): (vp: VehiclePosition) => VehiclePosition {
  return (vp) => (!vp.plate && vp.vehicleId && plate.test(vp.vehicleId) ? { ...vp, plate: vp.vehicleId } : vp);
}

/**
 * Drops a version suffix such as "-202" from a route id.
 * @param routeId Route id from the feed.
 * @returns The route id without the suffix.
 */
function withoutVersion(routeId: string): string {
  return routeId.replace(/-\d+$/, "");
}

/** Bounds of Sydney's trains, light rail and ferries. */
const SYDNEY: Box = [150.5, -34.4, 151.5, -33.4];

/** Bounds of the Auckland Transport feed. */
const AUCKLAND: Box = [174.1, -37.4, 175.6, -36.1];

/** Every realtime feed the site knows about. Feeds whose key is missing are skipped. */
export const FEEDS: FeedConfig[] = [
  sweden("sl", "SL (Stockholm)", [17.0, 58.6, 19.5, 60.4], ["0025", "0027"]),
  sweden("ul", "UL (Uppsala)", [16.5, 59.2, 19.0, 60.9]),
  sweden("otraf", "Östgötatrafiken", [14.3, 57.6, 17.2, 59.0]),
  sweden("skane", "Skånetrafiken", [12.3, 55.2, 14.7, 56.6]),
  sweden("klt", "Kalmar länstrafik", [15.2, 56.1, 17.2, 58.0]),
  sweden("varm", "Värmlandstrafik", [11.5, 58.7, 14.6, 61.2]),
  sweden("xt", "X-trafik", [14.3, 60.1, 17.7, 62.4]),
  sweden("dt", "Dalatrafik", [12.0, 59.7, 16.9, 62.4]),
  sweden("orebro", "Länstrafiken Örebro", [14.2, 58.6, 15.9, 60.2]),
  sweden("jlt", "Jönköpings länstrafik", [13.0, 57.0, 15.7, 58.3]),
  {
    id: "gb-bods",
    name: "Bus Open Data Service (England)",
    country: "GB",
    keyEnv: "BODS_KEY",
    bounds: [-8.7, 49.8, 1.8, 60.9],
    adjust: labelAsPlate(/^[A-Z]{2}\d{2}[ _]?[A-Z]{3}$/),
    request: (key, vehicleId) => {
      const colon = vehicleId?.indexOf(":") ?? -1;
      const filter =
        vehicleId && colon > 0
          ? `operatorRef=${encodeURIComponent(vehicleId.slice(0, colon))}&vehicleRef=${encodeURIComponent(vehicleId.slice(colon + 1))}`
          : "boundingBox=-8.7,49.8,1.8,60.9";
      return { url: `https://data.bus-data.dft.gov.uk/api/v1/datafeed/?${filter}&api_key=${encodeURIComponent(key)}` };
    },
  },
  {
    id: "au-tfnsw",
    name: "Transport for NSW buses",
    country: "AU",
    keyEnv: "TFNSW_KEY",
    bounds: [140.9, -37.6, 153.7, -28.1],
    routeName: (routeId) => routeId.slice(routeId.indexOf("_") + 1),
    identity: ["plate", "label", "vehicleId"],
    request: (key) => ({
      url: "https://api.transport.nsw.gov.au/v1/gtfs/vehiclepos/buses",
      headers: { Authorization: `apikey ${key}` },
    }),
  },
  {
    id: "au-translink",
    name: "Translink (South East Queensland)",
    country: "AU",
    keyEnv: null,
    bounds: [151.5, -28.5, 153.6, -25.8],
    routeName: withoutVersion,
    request: () => ({ url: "https://gtfsrt.api.translink.com.au/api/realtime/SEQ/VehiclePositions/Bus" }),
  },
  {
    id: "au-ptv",
    name: "PTV bus (Victoria)",
    country: "AU",
    keyEnv: "PTV_KEY",
    bounds: [140.9, -39.2, 150.0, -33.9],
    adjust: idAsPlate(/^(?:[A-Z]{2}\d{2}[A-Z]{2}|\d{4}[A-Z]{2})$/),
    request: (key) => ({
      url: "https://api.opendata.transport.vic.gov.au/opendata/public-transport/gtfs/realtime/v1/bus/vehicle-positions",
      headers: { KeyId: key },
    }),
  },
  {
    id: "nz-at",
    name: "Auckland Transport",
    country: "NZ",
    keyEnv: "AT_KEY",
    bounds: AUCKLAND,
    routeName: withoutVersion,
    adjust: (vp) => (/^\d{5}$/.test(vp.vehicleId ?? "") && !vp.label?.startsWith("AMP") ? vp : null),
    request: (key) => ({
      url: "https://api.at.govt.nz/realtime/legacy/vehiclelocations",
      headers: { "Ocp-Apim-Subscription-Key": key, Accept: "application/json" },
    }),
  },
  {
    id: "nz-metlink",
    name: "Metlink (Wellington)",
    country: "NZ",
    keyEnv: "METLINK_KEY",
    bounds: [174.6, -41.6, 176.0, -40.6],
    adjust: (vp) => (/^\d{9}$/.test(vp.vehicleId ?? "") ? null : vp),
    request: (key) => ({
      url: "https://api.opendata.metlink.org.nz/v1/gtfs-rt/vehiclepositions",
      headers: { "x-api-key": key, Accept: "application/json" },
    }),
  },
  {
    id: "nz-metro-chc",
    name: "Metro (Christchurch)",
    country: "NZ",
    keyEnv: "METRO_CHC_KEY",
    bounds: [170.9, -44.5, 173.1, -43.2],
    routeName: (routeId) => routeId.split("_")[0],
    adjust: labelAsPlate(/^[A-Z]{1,3}\d{1,4}$/),
    request: (key) => ({
      url: "https://apis.metroinfo.co.nz/rti/gtfsrt/v1/vehicle-positions.pb",
      headers: { "Ocp-Apim-Subscription-Key": key },
    }),
  },
];

/**
 * Builds a Transport for NSW realtime feed of a mode other than bus, for the map.
 * @param id Feed id suffix.
 * @param name Display name.
 * @param path API path after the host.
 * @param mode Kind of vehicle.
 * @param bounds Area the feed covers.
 * @param vehicleName Picks the vehicle's name, for feeds whose vehicle ids stay the same; without it, ids are taken to change per trip.
 * @returns The feed config.
 */
function nsw(
  id: string,
  name: string,
  path: string,
  mode: Mode,
  bounds: Box,
  vehicleName?: (vp: VehiclePosition) => string | null,
): FeedConfig {
  return {
    id: `au-tfnsw-${id}`,
    name,
    country: "AU",
    keyEnv: "TFNSW_KEY",
    bounds,
    mode,
    vehicleName: vehicleName ?? (() => null),
    stableVehicleIds: Boolean(vehicleName),
    request: (key) => ({ url: `https://api.transport.nsw.gov.au/${path}`, headers: { Authorization: `apikey ${key}` } }),
  };
}

/**
 * Builds a Translink realtime feed of a mode other than bus, for the map.
 * @param path Mode name in the Translink URL, e.g. "Rail".
 * @param mode Kind of vehicle.
 * @returns The feed config.
 */
function translink(path: string, mode: Mode): FeedConfig {
  return {
    id: `au-translink-${mode}`,
    name: "Translink (South East Queensland)",
    country: "AU",
    keyEnv: null,
    bounds: [151.5, -28.5, 153.6, -25.8],
    mode,
    routesFrom: "au-translink",
    routeName: withoutVersion,
    vehicleName: (vp) => vp.label,
    request: () => ({ url: `https://gtfsrt.api.translink.com.au/api/realtime/SEQ/VehiclePositions/${path}` }),
  };
}

/**
 * Builds a PTV realtime feed of a mode other than bus, for the map.
 * @param path Mode name in the PTV URL, e.g. "metro".
 * @param mode Kind of vehicle.
 * @param bounds Area the feed covers.
 * @returns The feed config.
 */
function victoria(path: string, mode: Mode, bounds: Box): FeedConfig {
  return {
    id: `au-ptv-${mode}`,
    name: mode === "tram" ? "Yarra Trams (Melbourne)" : "Metro Trains Melbourne",
    country: "AU",
    keyEnv: "PTV_KEY",
    bounds,
    mode,
    vehicleName: (vp) => vp.vehicleId?.replace(/-+$/, "") ?? null,
    request: (key) => ({
      url: `https://api.opendata.transport.vic.gov.au/opendata/public-transport/gtfs/realtime/v1/${path}/vehicle-positions`,
      headers: { KeyId: key },
    }),
  };
}

/**
 * Builds an Auckland Transport feed that keeps only the vehicles the bus feed drops, for the map.
 * @param mode Kind of vehicle to keep.
 * @param keep Whether a position belongs to this feed.
 * @returns The feed config.
 */
function auckland(mode: Mode, keep: (vp: VehiclePosition) => boolean): FeedConfig {
  return {
    id: `nz-at-${mode}`,
    name: "Auckland Transport",
    country: "NZ",
    keyEnv: "AT_KEY",
    bounds: AUCKLAND,
    mode,
    routesFrom: "nz-at",
    routeName: withoutVersion,
    vehicleName: (vp) => vp.label?.replace(/\s+/g, " ").trim() || null,
    adjust: (vp) => (keep(vp) ? vp : null),
    request: (key) => ({
      url: "https://api.at.govt.nz/realtime/legacy/vehiclelocations",
      headers: { "Ocp-Apim-Subscription-Key": key, Accept: "application/json" },
    }),
  };
}

/** Trains, metros, trams and ferries. They appear only on the map and are never imported as buses. */
export const MAP_ONLY_FEEDS: FeedConfig[] = [
  nsw("trains", "Sydney Trains", "v2/gtfs/vehiclepos/sydneytrains", "train", SYDNEY),
  nsw("metro", "Sydney Metro", "v2/gtfs/vehiclepos/metro", "metro", SYDNEY),
  nsw("lightrail-cbd", "Sydney Light Rail", "v1/gtfs/vehiclepos/lightrail/cbdandsoutheast", "tram", SYDNEY),
  nsw("lightrail-innerwest", "Sydney Light Rail", "v2/gtfs/vehiclepos/lightrail/innerwest", "tram", SYDNEY),
  nsw("lightrail-newcastle", "Newcastle Light Rail", "v1/gtfs/vehiclepos/lightrail/newcastle", "tram", [151.6, -33.0, 151.85, -32.85]),
  nsw("ferries", "Sydney Ferries", "v1/gtfs/vehiclepos/ferries/sydneyferries", "ferry", SYDNEY, (vp) => vp.vehicleId),
  nsw("nswtrains", "NSW TrainLink", "v1/gtfs/vehiclepos/nswtrains", "train", [140.9, -37.6, 153.7, -28.1], (vp) => vp.vehicleId),
  translink("Rail", "train"),
  translink("Tram", "tram"),
  translink("Ferry", "ferry"),
  victoria("metro", "train", [144.3, -38.5, 145.7, -37.3]),
  victoria("tram", "tram", [144.8, -38.0, 145.3, -37.6]),
  auckland("train", (vp) => Boolean(vp.label?.startsWith("AMP"))),
  auckland("ferry", (vp) => /^\d{9}$/.test(vp.vehicleId ?? "") && Boolean(vp.routeId)),
];

/**
 * Looks up a feed by id.
 * @param id Feed id as stored on a bus.
 * @returns The feed config, or undefined for unknown ids.
 */
export function feedById(id: string | null | undefined): FeedConfig | undefined {
  return FEEDS.find((feed) => feed.id === id);
}

/**
 * Lists the feeds that can be called right now: keyless ones plus those whose key is set.
 * @returns Usable feeds.
 */
export function enabledFeeds(): FeedConfig[] {
  return FEEDS.filter((feed) => feed.keyEnv === null || Boolean(process.env[feed.keyEnv]));
}

/**
 * Looks up any feed the map can show, bus or not, by id.
 * @param id Feed id.
 * @returns The feed config, or undefined for unknown ids.
 */
export function mapFeedById(id: string | null | undefined): FeedConfig | undefined {
  return feedById(id) ?? MAP_ONLY_FEEDS.find((feed) => feed.id === id);
}

/**
 * Lists every feed the map can call right now, bus feeds first.
 * @returns Usable bus and map-only feeds.
 */
export function enabledMapFeeds(): FeedConfig[] {
  return [...FEEDS, ...MAP_ONLY_FEEDS].filter((feed) => feed.keyEnv === null || Boolean(process.env[feed.keyEnv]));
}

/**
 * Gives the route number shown on the bus for a feed's route id.
 * @param feed The feed the route id came from, if known.
 * @param routeId Route id from the feed.
 * @returns The route number, or null when there is no route id.
 */
export function routeName(feed: FeedConfig | undefined, routeId: string | null): string | null {
  if (!routeId) return null;
  return feed?.routeName?.(routeId) || routeId;
}

/**
 * Picks the identifier that stays the same for a vehicle in a given feed.
 * @param feed The feed the position came from, if known.
 * @param vp The vehicle position.
 * @returns The stable identifier, or null when the vehicle has none.
 */
export function vehicleKey(feed: FeedConfig | undefined, vp: VehiclePosition): string | null {
  for (const field of feed?.identity ?? ["vehicleId", "label", "plate"]) {
    if (vp[field]) return vp[field];
  }
  return null;
}

/**
 * Works out a bus's fleet number from a feed position: the label when the feed has one,
 * otherwise a guess from the vehicle id for feeds where that is known to work.
 * @param feed The feed the position came from, if known.
 * @param vp The vehicle position.
 * @returns The fleet number and whether it is a guess, or null when there is nothing to go on.
 */
export function fleetNumber(feed: FeedConfig | undefined, vp: VehiclePosition): { value: string; guessed: boolean } | null {
  if (vp.label) return { value: vp.label, guessed: false };
  return guessFleetFromId(feed, vp.vehicleId);
}

/**
 * Guesses a fleet number from a Samtrafiken vehicle id (9031 + region + 9 digits), using its last five digits.
 * Trafiklab doesn't document this, so the result is only a guess.
 * @param feed The feed the id came from, if known.
 * @param vehicleId The feed's vehicle id.
 * @returns The guess without leading zeros, or null when the feed or id doesn't fit the pattern.
 */
export function guessFleetFromId(feed: FeedConfig | undefined, vehicleId: string | null): { value: string; guessed: true } | null {
  if (!feed?.guessFleet || !vehicleId || !/^9031\d{12}$/.test(vehicleId)) return null;
  if (feed.noGuessGroups?.includes(vehicleId.slice(7, 11))) return null;
  const value = String(Number(vehicleId.slice(-5)));
  return value === "0" ? null : { value, guessed: true };
}
