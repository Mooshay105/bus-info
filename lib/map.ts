/** A map area as [west, south, east, north] in degrees. */
export type Box = [west: number, south: number, east: number, north: number];

/** Lowest map zoom that loads vehicles. Further out, a view covers too many vehicles to draw. */
export const MAP_MIN_ZOOM = 10;

/** Zoom from which markers grow and show their route number. */
export const MAP_LABEL_ZOOM = 14;

/** Largest area the map API serves, in degrees of longitude and latitude. */
export const MAX_BOX_DEGREES = 4;

/** Most vehicles one map request returns. */
export const MAX_MAP_VEHICLES = 1500;

/** Kinds of vehicle the map shows. */
export const MODES = ["bus", "train", "metro", "tram", "ferry"] as const;

/** A kind of vehicle on the map. */
export type Mode = (typeof MODES)[number];

/**
 * Checks whether a URL segment names a kind of vehicle.
 * @param value Segment from the URL, e.g. "ferry".
 * @returns True for bus, train, metro, tram and ferry.
 */
export function isMode(value: string): value is Mode {
  return (MODES as readonly string[]).includes(value);
}

/**
 * Builds the path of a vehicle's page, named after the kind of vehicle.
 * @param lang UI language.
 * @param mode Kind of vehicle.
 * @param id Bus id in the database.
 * @returns A path like "/en/ferry/57339".
 */
export function vehiclePath(lang: string, mode: Mode, id: number): string {
  return `/${lang}/${mode}/${id}`;
}

/**
 * Works out the kind of vehicle from a GTFS route type, basic or extended.
 * @param type The route_type value from routes.txt.
 * @returns The kind of vehicle; anything without its own kind counts as a bus.
 */
export function modeFromRouteType(type: number): Mode {
  if (type === 0 || type === 5 || (type >= 900 && type < 1000)) return "tram";
  if (type === 1 || type === 12 || type === 401 || type === 402 || type === 405) return "metro";
  if (type === 2 || (type >= 100 && type < 200) || (type >= 400 && type < 500)) return "train";
  if (type === 4 || (type >= 1000 && type < 1100) || (type >= 1200 && type < 1300)) return "ferry";
  return "bus";
}

/** One vehicle on the live map, as the map API sends it. */
export interface MapVehicle {
  /** Feed id and vehicle id, unique across feeds. */
  id: string;
  /** Feed the vehicle comes from. */
  feedId: string;
  /** Latitude in degrees. */
  lat: number;
  /** Longitude in degrees. */
  lon: number;
  /** Kind of vehicle. */
  mode: Mode;
  /** Route number as shown on the vehicle. */
  route: string | null;
  /** Official route colour as a CSS colour, when the operator publishes one. */
  colour: string | null;
  /** Official colour for text on the route colour, when known. */
  textColour: string | null;
  /** Fleet number, plate, vessel name or vehicle id, whichever is best known; null when the feed gives nothing useful. */
  name: string | null;
  /** Feed vehicle id, used to open a page for vehicles not yet in the database; null when the feed's ids change per trip. */
  vehicleId: string | null;
  /** Operator or feed name. */
  operator: string;
  /** Id in the database, when the vehicle already has a page. */
  busId: number | null;
  /** Speed in metres per second, if known. */
  speed: number | null;
  /** Unix time in seconds of the position, if known. */
  seen: number | null;
}

/** What the map API returns for one area. */
export interface MapResponse {
  /** Vehicles in the area, at most MAX_MAP_VEHICLES. */
  vehicles: MapVehicle[];
  /** How many vehicles the area holds, which can be more than were sent. */
  total: number;
}

/** A place the map can jump to, one per covered area. */
export interface MapPlace {
  /** Place name. */
  name: string;
  /** Feed that covers the place. */
  feedId: string;
  /** Latitude in degrees. */
  lat: number;
  /** Longitude in degrees. */
  lon: number;
}

/** Places the map offers to jump to, grouped by country in display order. */
export const MAP_PLACES: MapPlace[] = [
  { name: "Stockholm", feedId: "se-sl", lat: 59.3326, lon: 18.0649 },
  { name: "Uppsala", feedId: "se-ul", lat: 59.8586, lon: 17.6389 },
  { name: "Linköping", feedId: "se-otraf", lat: 58.4108, lon: 15.6214 },
  { name: "Malmö", feedId: "se-skane", lat: 55.605, lon: 13.0038 },
  { name: "Kalmar", feedId: "se-klt", lat: 56.6634, lon: 16.3568 },
  { name: "Karlstad", feedId: "se-varm", lat: 59.3793, lon: 13.5036 },
  { name: "Gävle", feedId: "se-xt", lat: 60.6749, lon: 17.1413 },
  { name: "Falun", feedId: "se-dt", lat: 60.6065, lon: 15.6355 },
  { name: "Örebro", feedId: "se-orebro", lat: 59.2753, lon: 15.2134 },
  { name: "Jönköping", feedId: "se-jlt", lat: 57.7826, lon: 14.1618 },
  { name: "London", feedId: "gb-bods", lat: 51.5074, lon: -0.1278 },
  { name: "Manchester", feedId: "gb-bods", lat: 53.4808, lon: -2.2426 },
  { name: "Birmingham", feedId: "gb-bods", lat: 52.4862, lon: -1.8904 },
  { name: "Sydney", feedId: "au-tfnsw", lat: -33.8688, lon: 151.2093 },
  { name: "Brisbane", feedId: "au-translink", lat: -27.4698, lon: 153.0251 },
  { name: "Melbourne", feedId: "au-ptv", lat: -37.8136, lon: 144.9631 },
  { name: "Auckland", feedId: "nz-at", lat: -36.8485, lon: 174.7633 },
  { name: "Wellington", feedId: "nz-metlink", lat: -41.2865, lon: 174.7762 },
  { name: "Christchurch", feedId: "nz-metro-chc", lat: -43.5321, lon: 172.6362 },
];

/**
 * Reads a "west,south,east,north" query value into a box, rejecting anything malformed or too large.
 * @param value The bbox query parameter.
 * @returns The box, or null when the value is missing, malformed, crosses the antimeridian or spans more than MAX_BOX_DEGREES.
 */
export function parseBox(value: string | null): Box | null {
  const parts = value?.split(",").map((part) => part.trim() ? Number(part) : NaN);
  if (parts?.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [west, south, east, north] = parts;
  if (west < -180 || east > 180 || south < -90 || north > 90) return null;
  if (west >= east || south >= north) return null;
  if (east - west > MAX_BOX_DEGREES || north - south > MAX_BOX_DEGREES) return null;
  return [west, south, east, north];
}

/**
 * Checks whether two boxes share any area.
 * @param a First box.
 * @param b Second box.
 * @returns True when they overlap or touch.
 */
export function boxesOverlap(a: Box, b: Box): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

/**
 * Checks whether a point lies inside a box.
 * @param box The box.
 * @param lat Latitude in degrees.
 * @param lon Longitude in degrees.
 * @returns True when the point is inside or on the edge.
 */
export function inBox(box: Box, lat: number, lon: number): boolean {
  return lon >= box[0] && lon <= box[2] && lat >= box[1] && lat <= box[3];
}

/** Marker colour for routes whose operator publishes no official colour. */
export const NO_COLOUR = "#6b7480";

/** Marker outline for routes without an official text colour. */
export const NO_TEXT_COLOUR = "#ffffff";

/** Marker shape for each kind of vehicle, as an SVG path around 0,0 about two units across; null draws a circle. */
export const MODE_SHAPES: Record<Mode, string | null> = {
  bus: null,
  train: "M -1 -1 L 1 -1 L 1 1 L -1 1 Z",
  metro: "M -1.1 0 L -0.55 -0.95 L 0.55 -0.95 L 1.1 0 L 0.55 0.95 L -0.55 0.95 Z",
  tram: "M 0 -1.3 L 1.3 0 L 0 1.3 L -1.3 0 Z",
  ferry: "M -1.3 -0.9 L 1.3 -0.9 L 0 1.3 Z",
};

/**
 * Builds the Google Maps symbol that marks a vehicle, so every map draws vehicles the same way.
 * @param mode Kind of vehicle, which picks the shape.
 * @param colour Route colour, or null for the neutral grey.
 * @param textColour Outline colour, or null for white.
 * @param close Whether the map is zoomed in far enough for the large marker.
 * @param circle The API's built-in circle path, used for buses.
 * @returns Icon options for a marker or data layer feature.
 */
export function vehicleIcon(mode: Mode, colour: string | null, textColour: string | null, close: boolean, circle: number) {
  return {
    path: MODE_SHAPES[mode] ?? circle,
    scale: close ? 12 : 6,
    fillColor: colour ?? NO_COLOUR,
    fillOpacity: 1,
    strokeColor: textColour ?? NO_TEXT_COLOUR,
    strokeWeight: close ? 2 : 1.5,
  };
}

/**
 * Works out the relative luminance of a colour, as WCAG defines it.
 * @param hex Colour as "#RRGGBB" or "RRGGBB".
 * @returns Luminance from 0 (black) to 1 (white).
 */
export function luminance(hex: string): number {
  const value = hex.replace(/^#/, "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(value.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Works out the WCAG contrast ratio between two colours.
 * @param a First colour as "#RRGGBB".
 * @param b Second colour as "#RRGGBB".
 * @returns The ratio, from 1 (no contrast) to 21 (black on white).
 */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Lowest contrast ratio allowed for text on a route colour, the WCAG AA level for normal text. */
export const MIN_TEXT_CONTRAST = 4.5;

/**
 * Picks a text colour for a background: the preferred one when it is readable enough, otherwise black or white, whichever contrasts more.
 * @param background Background colour as "#RRGGBB".
 * @param preferred Text colour the operator gives, if any.
 * @returns A text colour as "#RRGGBB" with at least MIN_TEXT_CONTRAST against the background when the preferred one has it, or the best of black and white.
 */
export function readableText(background: string, preferred: string | null): string {
  if (preferred && contrastRatio(background, preferred) >= MIN_TEXT_CONTRAST) return preferred;
  return contrastRatio(background, "#000000") >= contrastRatio(background, "#FFFFFF") ? "#000000" : "#FFFFFF";
}

/** Cache-Control for live position responses: the CDN answers repeats of the same request for 15 seconds, browsers always ask again. */
export const LIVE_CACHE_CONTROL = "public, max-age=0, s-maxage=15, stale-while-revalidate=15";
