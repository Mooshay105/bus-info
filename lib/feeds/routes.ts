import data from "../../data/route-colours.json";
import { readableText, vehiclePath, type Mode } from "../map";
import { mapFeedById, routeName, type FeedConfig } from "./registry";
import type { LastSeen, Sighting } from "../types";

/** Official routes of one feed, keyed by route number or cleaned route id: [route number, colour, text colour, kind of vehicle]. Colours are hex without "#", or null when the operator gives none. */
export type RouteTable = Record<string, [name: string, colour: string | null, text: string | null, mode: Mode]>;

/** Official routes per feed id, built from operators' timetables by scripts/route-colours.ts. */
const ROUTES = data as unknown as Record<string, RouteTable>;

/** How a route is shown: its number, official colours and kind of vehicle. */
export interface RouteStyle {
  /** Route number as shown on the vehicle. */
  name: string;
  /** Official route colour as a CSS colour, or null when the operator gives none. */
  colour: string | null;
  /** Text colour on the route colour: the operator's when readable, otherwise black or white. Null when there is no route colour. */
  textColour: string | null;
  /** Kind of vehicle, when the timetable says. */
  mode: Mode | null;
}

/**
 * Looks up the official number, colours and kind of vehicle for a route in a feed.
 * @param feed The feed the route id came from, if known.
 * @param routeId Route id from the feed.
 * @returns The route's style, with only the cleaned number when the timetable doesn't list it, or null when there is no route id.
 */
export function routeStyle(feed: FeedConfig | undefined, routeId: string | null): RouteStyle | null {
  const key = routeName(feed, routeId);
  if (!key) return null;
  const table = feed && Object.hasOwn(ROUTES, feed.routesFrom ?? feed.id) ? ROUTES[feed.routesFrom ?? feed.id] : undefined;
  const known = table && Object.hasOwn(table, key) ? table[key] : undefined;
  if (!known) return { name: key, colour: null, textColour: null, mode: null };
  const [name, colour, text, mode] = known;
  if (!colour) return { name, colour: null, textColour: null, mode };
  return { name, colour: `#${colour}`, textColour: readableText(`#${colour}`, text && `#${text}`), mode };
}

/**
 * Works out what kind of vehicle is running a route: from the timetable when it lists the route, otherwise the feed's own kind.
 * @param feed The feed the vehicle comes from, if known.
 * @param routeId Route id from the feed, if any.
 * @returns The kind of vehicle, bus when nothing says otherwise.
 */
export function vehicleMode(feed: FeedConfig | undefined, routeId: string | null): Mode {
  return routeStyle(feed, routeId)?.mode ?? feed?.mode ?? "bus";
}

/**
 * Describes a stored position the way maps show it: route number, colours and kind of vehicle.
 * @param feed The feed the bus comes from, if known.
 * @param stored The bus's last known position.
 * @returns The position with the cleaned route number, its colours and the kind of vehicle.
 */
export function sighting(feed: FeedConfig | undefined, stored: LastSeen): Sighting {
  const route = routeStyle(feed, stored.route_id);
  return {
    ...stored,
    route_id: route?.name ?? null,
    mode: vehicleMode(feed, stored.route_id),
    colour: route?.colour ?? null,
    textColour: route?.textColour ?? null,
  };
}

/**
 * Builds a vehicle page path from what a list of buses knows: the feed's own kind of vehicle.
 * The page itself redirects when the vehicle's current route says it is something else.
 * @param lang UI language.
 * @param bus The bus's id and feed id.
 * @returns A path like "/en/ferry/57339".
 */
export function busPath(lang: string, bus: { id: number; feed_id: string | null }): string {
  return vehiclePath(lang, vehicleMode(mapFeedById(bus.feed_id), null), bus.id);
}
