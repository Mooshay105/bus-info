import { MODES, type Mode } from "./map";

/** Where seats can be on a trip, plus standing. */
export const SEATS = ["window", "aisle", "standing"] as const;

/** Where the traveller sat or stood. */
export type Seat = (typeof SEATS)[number];

/** Why a trip was made. */
export const REASONS = ["commute", "leisure", "business", "other"] as const;

/** Reason for a trip. */
export type Reason = (typeof REASONS)[number];

/** A stop or station at one end of a trip. */
export interface TripStop {
  /** Stop or station name. */
  name: string;
  /** Latitude in degrees. */
  lat: number;
  /** Longitude in degrees. */
  lon: number;
}

/** One logged ride on a bus, train, metro, tram or ferry. */
export interface Trip {
  /** Random id, unique within the log. */
  id: string;
  /** Kind of vehicle. */
  mode: Mode;
  /** Travel date as "YYYY-MM-DD". */
  date: string;
  /** Departure time as "HH:MM", if known. */
  departure: string | null;
  /** Arrival time as "HH:MM", if known. Earlier than departure means the next day. */
  arrival: string | null;
  /** Where the trip started. */
  from: TripStop;
  /** Where the trip ended. */
  to: TripStop;
  /** Route or line number. */
  route: string | null;
  /** Operator name. */
  operator: string | null;
  /** Fleet number, plate or vessel name. */
  vehicle: string | null;
  /** Where the traveller sat. */
  seat: Seat | null;
  /** Why the trip was made. */
  reason: Reason | null;
}

/** Grams of CO2e per passenger-kilometre for each kind of vehicle, from the UK government's 2024 conversion factors (local bus, national rail, London Underground, light rail and tram, ferry foot passenger). */
export const CO2_GRAMS_PER_KM: Record<Mode, number> = {
  bus: 102,
  train: 35,
  metro: 28,
  tram: 29,
  ferry: 19,
};

/** Line and marker colour for each kind of vehicle on the trip map and charts. */
export const MODE_COLOURS: Record<Mode, string> = {
  bus: "#e8590c",
  train: "#1d5ba6",
  metro: "#2b8a3e",
  tram: "#ae3ec9",
  ferry: "#0c8599",
};

/** Mean radius of the Earth in kilometres. */
const EARTH_RADIUS_KM = 6371;

/** Distance around the Earth at the equator in kilometres, for the "times around the Earth" figure. */
export const EARTH_CIRCUMFERENCE_KM = 40075;

/** localStorage key the trip log is saved under. */
export const TRIPS_STORAGE_KEY = "bus-info:trips:v1";

/**
 * Works out the great-circle distance between two points.
 * @param a First point.
 * @param b Second point.
 * @returns Distance in kilometres.
 */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Works out how long a trip took from its departure and arrival times.
 * @param trip The trip.
 * @returns Minutes on board, counting an arrival before the departure as the next day, or null when either time is missing.
 */
export function tripMinutes(trip: Pick<Trip, "departure" | "arrival">): number | null {
  if (!trip.departure || !trip.arrival) return null;
  const toMinutes = (time: string) => {
    const [h, m] = time.split(":").map(Number);
    return h * 60 + m;
  };
  const diff = toMinutes(trip.arrival) - toMinutes(trip.departure);
  return diff < 0 ? diff + 24 * 60 : diff;
}

/**
 * Finds the day of the week of a date.
 * @param date Date as "YYYY-MM-DD".
 * @returns 0 for Monday through 6 for Sunday.
 */
export function weekday(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const day = new Date(0);
  day.setUTCFullYear(y, m - 1, d);
  return (day.getUTCDay() + 6) % 7;
}

/** One row of a top list. */
export interface TopEntry {
  /** What is counted, e.g. a stop name. */
  name: string;
  /** Number of trips. */
  trips: number;
  /** Kilometres travelled. */
  km: number;
}

/** A top list with the number of distinct entries it was cut from. */
export interface TopList {
  /** Entries, largest first. */
  entries: TopEntry[];
  /** How many distinct entries there are in total. */
  total: number;
}

/** The same top list ranked two ways. */
export interface Ranking {
  /** Ranked by number of trips. */
  trips: TopList;
  /** Ranked by kilometres travelled. */
  km: TopList;
}

/** Everything the trip overview shows. */
export interface TripStats {
  /** Number of trips. */
  trips: number;
  /** Straight-line kilometres travelled. */
  km: number;
  /** Minutes on board, over trips with both times. */
  minutes: number;
  /** Kilograms of CO2e. */
  co2Kg: number;
  /** Trips per kind of vehicle. */
  modes: Record<Mode, number>;
  /** Trips per seat, with trips that give none under "unknown". */
  seats: Record<Seat | "unknown", number>;
  /** Trips per reason, with trips that give none under "unknown". */
  reasons: Record<Reason | "unknown", number>;
  /** Stops, counting both ends of every trip. */
  stops: Ranking;
  /** Routes, labelled by kind and route number. */
  routes: Ranking;
  /** Operators. */
  operators: Ranking;
  /** Vehicles. */
  vehicles: Ranking;
  /** Journeys from one stop to another. */
  journeys: Ranking;
  /** Trips per calendar year from the first year to the last. */
  years: { year: number; trips: number }[];
  /** Trips per month, January first. */
  months: number[];
  /** Trips per weekday, Monday first. */
  weekdays: number[];
}

/**
 * Turns per-name tallies into a top list.
 * @param tally Trips and kilometres per name.
 * @param limit Most entries to keep.
 * @param by What to rank by.
 * @returns The list, largest first, ties broken by name.
 */
export function topList(tally: Map<string, { trips: number; km: number }>, limit: number, by: "trips" | "km" = "trips"): TopList {
  const entries = [...tally].map(([name, value]) => ({ name, ...value }));
  entries.sort((a, b) => b[by] - a[by] || b.trips - a.trips || a.name.localeCompare(b.name));
  return { entries: entries.slice(0, limit), total: entries.length };
}

/**
 * Counts trips and kilometres per name.
 * @param trips Trips to count.
 * @param keys Names each trip counts towards; an empty or null name is skipped.
 * @returns Trips and kilometres per name.
 */
export function tally(trips: Trip[], keys: (trip: Trip) => (string | null)[]): Map<string, { trips: number; km: number }> {
  const out = new Map<string, { trips: number; km: number }>();
  for (const trip of trips) {
    const km = distanceKm(trip.from, trip.to);
    for (const key of new Set(keys(trip))) {
      const name = key?.trim();
      if (!name) continue;
      const row = out.get(name) ?? { trips: 0, km: 0 };
      row.trips += 1;
      row.km += km;
      out.set(name, row);
    }
  }
  return out;
}

/**
 * Ranks per-name tallies by trips and by kilometres.
 * @param counts Trips and kilometres per name.
 * @param limit Most entries to keep in each list.
 * @returns Both rankings.
 */
export function rank(counts: Map<string, { trips: number; km: number }>, limit: number): Ranking {
  return { trips: topList(counts, limit, "trips"), km: topList(counts, limit, "km") };
}

/** How many entries each top list keeps. */
export const TOP_LIMIT = 7;

/**
 * Works out every figure the trip overview shows.
 * @param trips The trip log.
 * @param routeLabel Turns a kind of vehicle and route number into a route label, e.g. "Bus 801".
 * @returns The figures.
 */
export function tripStats(trips: Trip[], routeLabel: (mode: Mode, route: string) => string = (mode, route) => `${mode} ${route}`): TripStats {
  const modes = Object.fromEntries(MODES.map((mode) => [mode, 0])) as Record<Mode, number>;
  const seats = { window: 0, aisle: 0, standing: 0, unknown: 0 };
  const reasons = { commute: 0, leisure: 0, business: 0, other: 0, unknown: 0 };
  const months = Array<number>(12).fill(0);
  const weekdays = Array<number>(7).fill(0);
  const perYear = new Map<number, number>();
  let km = 0;
  let minutes = 0;
  let co2 = 0;

  for (const trip of trips) {
    const d = distanceKm(trip.from, trip.to);
    km += d;
    co2 += (d * CO2_GRAMS_PER_KM[trip.mode]) / 1000;
    minutes += tripMinutes(trip) ?? 0;
    modes[trip.mode] += 1;
    seats[trip.seat ?? "unknown"] += 1;
    reasons[trip.reason ?? "unknown"] += 1;
    const [year, month] = trip.date.split("-").map(Number);
    months[month - 1] += 1;
    weekdays[weekday(trip.date)] += 1;
    perYear.set(year, (perYear.get(year) ?? 0) + 1);
  }

  const known = [...perYear.keys()];
  const years = [];
  if (known.length) {
    for (let year = Math.min(...known); year <= Math.max(...known); year++) years.push({ year, trips: perYear.get(year) ?? 0 });
  }

  return {
    trips: trips.length,
    km,
    minutes,
    co2Kg: co2,
    modes,
    seats,
    reasons,
    stops: rank(tally(trips, (t) => [t.from.name, t.to.name]), TOP_LIMIT),
    routes: rank(tally(trips, (t) => [t.route ? routeLabel(t.mode, t.route) : null]), TOP_LIMIT),
    operators: rank(tally(trips, (t) => [t.operator]), TOP_LIMIT),
    vehicles: rank(tally(trips, (t) => [t.vehicle]), TOP_LIMIT),
    journeys: rank(tally(trips, (t) => [`${t.from.name} – ${t.to.name}`]), TOP_LIMIT),
    years,
    months,
    weekdays,
  };
}

/** Shape of a trip date, "YYYY-MM-DD". */
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Shape of a trip time, "HH:MM" on a 24-hour clock. */
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Checks a stop read from JSON.
 * @param value Anything parsed from JSON.
 * @returns The stop with its name trimmed, or null when the name or coordinates are missing or out of range.
 */
function readStop(value: unknown): TripStop | null {
  if (!value || typeof value !== "object") return null;
  const { name, lat, lon } = value as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim()) return null;
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { name: name.trim(), lat, lon };
}

/**
 * Reads optional text.
 * @param value Anything parsed from JSON.
 * @returns The trimmed text, or null when it is not a non-empty string.
 */
function readText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Reads one of a fixed set of values.
 * @param value Anything parsed from JSON.
 * @param choices The allowed values.
 * @returns The value when it is allowed, otherwise null.
 */
function readChoice<T extends string>(value: unknown, choices: readonly T[]): T | null {
  return choices.includes(value as T) ? (value as T) : null;
}

/**
 * Checks one trip read from storage or an import file.
 * @param value Anything parsed from JSON.
 * @returns The trip with text trimmed and unknown choices dropped, or null when a required field is missing or malformed.
 */
export function readTrip(value: unknown): Trip | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const mode = readChoice(raw.mode, MODES);
  const from = readStop(raw.from);
  const to = readStop(raw.to);
  if (!mode || !from || !to || typeof raw.date !== "string" || !DATE.test(raw.date)) return null;
  const time = (v: unknown) => (typeof v === "string" && TIME.test(v) ? v : null);
  return {
    id: readText(raw.id) ?? crypto.randomUUID(),
    mode,
    date: raw.date,
    departure: time(raw.departure),
    arrival: time(raw.arrival),
    from,
    to,
    route: readText(raw.route),
    operator: readText(raw.operator),
    vehicle: readText(raw.vehicle),
    seat: readChoice(raw.seat, SEATS),
    reason: readChoice(raw.reason, REASONS),
  };
}

/**
 * Reads a trip log from JSON, keeping the trips that are valid.
 * @param text JSON holding an array of trips, or an object with a "trips" array.
 * @returns Valid trips, newest first, and how many entries were skipped; null when the text is not such JSON.
 */
export function parseTrips(text: string): { trips: Trip[]; skipped: number } | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const list = Array.isArray(data) ? data : (data as { trips?: unknown })?.trips;
  if (!Array.isArray(list)) return null;
  const trips = list.map(readTrip).filter((trip): trip is Trip => trip !== null);
  return { trips: sortTrips(trips), skipped: list.length - trips.length };
}

/**
 * Sorts trips newest first, by date and then departure time.
 * @param trips Trips to sort.
 * @returns A new sorted array.
 */
export function sortTrips(trips: Trip[]): Trip[] {
  return [...trips].sort((a, b) => b.date.localeCompare(a.date) || (b.departure ?? "").localeCompare(a.departure ?? ""));
}

/**
 * Adds trips to a log, replacing any with the same id.
 * @param log The current log.
 * @param incoming Trips to add.
 * @returns The merged log, newest first.
 */
export function mergeTrips(log: Trip[], incoming: Trip[]): Trip[] {
  const byId = new Map(log.map((trip) => [trip.id, trip]));
  for (const trip of incoming) byId.set(trip.id, trip);
  return sortTrips([...byId.values()]);
}

/** Trip fields that hold plain values, compared one by one to tell whether a trip changed. */
const TRIP_FIELDS = ["id", "mode", "date", "departure", "arrival", "route", "operator", "vehicle", "seat", "reason"] as const;

/**
 * Checks whether two copies of a trip hold the same values, whatever order their fields were set in.
 * @param a One copy, or undefined when the trip is missing.
 * @param b The other copy, or undefined when the trip is missing.
 * @returns True when both are missing or every field matches.
 */
export function sameTrip(a: Trip | undefined, b: Trip | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const sameStop = (x: TripStop, y: TripStop) => x.name === y.name && x.lat === y.lat && x.lon === y.lon;
  return TRIP_FIELDS.every((field) => (a[field] ?? null) === (b[field] ?? null)) && sameStop(a.from, b.from) && sameStop(a.to, b.to);
}

/**
 * Combines two edited copies of a log that both started from the same saved version, trip by trip.
 * A trip changed or deleted on only one side takes that side's version. When both sides changed it, the local copy wins, except that an edit beats a deletion.
 * A remote trip that matches what this device sent in a save it never heard back about, including being absent from it, counts as this device's own change, so later local edits, deletions and re-adds of it win.
 * @param base The log both copies started from.
 * @param local This device's copy.
 * @param remote The copy saved elsewhere since.
 * @param sent Logs this device sent that the server may have stored without answering.
 * @returns The combined log, newest first.
 */
export function rebaseTrips(base: Trip[], local: Trip[], remote: Trip[], sent: Trip[][] = []): Trip[] {
  const before = new Map(base.map((trip) => [trip.id, trip]));
  const attempts = sent.map((list) => new Map(list.map((trip) => [trip.id, trip])));
  const mine = new Map(local.map((trip) => [trip.id, trip]));
  const theirs = new Map(remote.map((trip) => [trip.id, trip]));
  const result: Trip[] = [];
  for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
    const l = mine.get(id);
    const r = theirs.get(id);
    const original = attempts.some((attempt) => sameTrip(attempt.get(id), r)) ? r : before.get(id);
    const localChanged = !sameTrip(l, original);
    const remoteChanged = !sameTrip(r, original);
    const pick = localChanged && (l || !remoteChanged) ? l : remoteChanged ? r : (l ?? r);
    if (pick) result.push(pick);
  }
  return sortTrips(result);
}

/**
 * Plots points along the great circle between two stops, so long trips draw as curves like on a globe.
 * @param a Start.
 * @param b End.
 * @param steps Number of segments.
 * @returns Points from a to b inclusive, with longitudes kept continuous across the antimeridian.
 */
export function greatCircle(a: { lat: number; lon: number }, b: { lat: number; lon: number }, steps = 32): { lat: number; lon: number }[] {
  const rad = Math.PI / 180;
  const d = distanceKm(a, b) / EARTH_RADIUS_KM;
  if (d < 1e-6) return [a, b];
  const [lat1, lon1, lat2, lon2] = [a.lat * rad, a.lon * rad, b.lat * rad, b.lon * rad];
  const points = [];
  let previous = a.lon;
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const s1 = Math.sin((1 - f) * d) / Math.sin(d);
    const s2 = Math.sin(f * d) / Math.sin(d);
    const x = s1 * Math.cos(lat1) * Math.cos(lon1) + s2 * Math.cos(lat2) * Math.cos(lon2);
    const y = s1 * Math.cos(lat1) * Math.sin(lon1) + s2 * Math.cos(lat2) * Math.sin(lon2);
    const z = s1 * Math.sin(lat1) + s2 * Math.sin(lat2);
    let lon = Math.atan2(y, x) / rad;
    while (lon - previous > 180) lon -= 360;
    while (lon - previous < -180) lon += 360;
    previous = lon;
    points.push({ lat: Math.atan2(z, Math.hypot(x, y)) / rad, lon });
  }
  return points;
}
