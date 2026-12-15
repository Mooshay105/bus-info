import { describe, expect, test } from "bun:test";
import { distanceKm, greatCircle, mergeTrips, parseTrips, readTrip, rebaseTrips, tripMinutes, tripStats, weekday, type Trip } from "../lib/trips";

const uppsala = { name: "Uppsala C", lat: 59.8586, lon: 17.6454 };
const stockholm = { name: "Stockholm C", lat: 59.3301, lon: 18.0586 };
const brisbane = { name: "Brisbane", lat: -27.4698, lon: 153.0251 };
const sanFrancisco = { name: "San Francisco", lat: 37.7749, lon: -122.4194 };

function trip(overrides: Partial<Trip>): Trip {
  return {
    id: crypto.randomUUID(),
    mode: "train",
    date: "2026-03-05",
    departure: "07:40",
    arrival: "08:18",
    from: uppsala,
    to: stockholm,
    route: "40",
    operator: "SL",
    vehicle: null,
    seat: "window",
    reason: "commute",
    ...overrides,
  };
}

describe("trip maths", () => {
  test("rejects non-finite coordinates", () => {
    expect(readTrip(trip({ from: { ...uppsala, lat: NaN } }))).toBeNull();
  });

  test("measures great-circle distance", () => {
    expect(distanceKm(uppsala, stockholm)).toBeCloseTo(63.2, 0);
    expect(distanceKm(uppsala, uppsala)).toBe(0);
  });

  test("counts minutes on board, wrapping past midnight", () => {
    expect(tripMinutes({ departure: "07:40", arrival: "08:18" })).toBe(38);
    expect(tripMinutes({ departure: "23:50", arrival: "00:10" })).toBe(20);
    expect(tripMinutes({ departure: "07:40", arrival: null })).toBeNull();
  });

  test("numbers weekdays from Monday", () => {
    expect(weekday("2026-12-14")).toBe(0);
    expect(weekday("2026-12-12")).toBe(5);
    expect(weekday("2026-12-13")).toBe(6);
    expect(weekday("0050-01-01")).toBe(5);
    expect(weekday("2025-02-30")).toBe(6);
  });

  test("draws long trips along a continuous great circle", () => {
    const points = greatCircle(brisbane, sanFrancisco, 16);
    expect(points).toHaveLength(17);
    expect(points[0].lat).toBeCloseTo(brisbane.lat, 6);
    expect(points[16].lat).toBeCloseTo(sanFrancisco.lat, 6);
    expect(points[16].lon).toBeCloseTo(sanFrancisco.lon + 360, 6);
    for (let i = 1; i < points.length; i++) expect(Math.abs(points[i].lon - points[i - 1].lon)).toBeLessThan(30);
  });
});

describe("tripStats", () => {
  test("adds up totals, breakdowns, top lists and calendars", () => {
    const trips = [
      trip({ date: "2024-03-05" }),
      trip({ date: "2026-03-06", from: stockholm, to: uppsala, departure: "17:10", arrival: "17:48", seat: null }),
      trip({ date: "2026-07-11", mode: "bus", route: "801", operator: "UL", vehicle: "7234", from: uppsala, to: { name: "Arlanda", lat: 59.6498, lon: 17.9238 }, departure: null, reason: "leisure" }),
    ];
    const stats = tripStats(trips, (mode, route) => `${mode}:${route}`);
    expect(stats.trips).toBe(3);
    expect(stats.minutes).toBe(76);
    expect(stats.km).toBeCloseTo(2 * 63.2 + distanceKm(uppsala, { lat: 59.6498, lon: 17.9238 }), 0);
    expect(stats.co2Kg).toBeCloseTo((2 * distanceKm(uppsala, stockholm) * 35 + distanceKm(uppsala, { lat: 59.6498, lon: 17.9238 }) * 102) / 1000, 6);
    expect(stats.modes).toEqual({ bus: 1, train: 2, metro: 0, tram: 0, ferry: 0 });
    expect(stats.seats).toEqual({ window: 2, aisle: 0, standing: 0, unknown: 1 });
    expect(stats.reasons.commute).toBe(2);
    expect(stats.reasons.leisure).toBe(1);
    expect(stats.stops.trips.entries[0]).toMatchObject({ name: "Uppsala C", trips: 3 });
    expect(stats.stops.trips.total).toBe(3);
    expect(stats.routes.trips.entries.map((e) => e.name)).toEqual(["train:40", "bus:801"]);
    expect(stats.journeys.km.entries[0].name).toBe("Stockholm C – Uppsala C");
    expect(stats.vehicles.trips.entries).toEqual([expect.objectContaining({ name: "7234", trips: 1 })]);
    expect(stats.years).toEqual([
      { year: 2024, trips: 1 },
      { year: 2025, trips: 0 },
      { year: 2026, trips: 2 },
    ]);
    expect(stats.months[2]).toBe(2);
    expect(stats.months[6]).toBe(1);
    expect(stats.weekdays[5]).toBe(1);
  });

  test("handles an empty log", () => {
    const stats = tripStats([]);
    expect(stats.trips).toBe(0);
    expect(stats.km).toBe(0);
    expect(stats.years).toEqual([]);
    expect(stats.stops.trips.entries).toEqual([]);
  });
});

describe("reading trips", () => {
  test("keeps valid trips, drops invalid ones and sorts newest first", () => {
    const text = JSON.stringify({
      trips: [
        trip({ id: "a", date: "2025-01-01" }),
        { ...trip({ id: "b" }), date: "2025-13-01" },
        { ...trip({ id: "c", date: "2026-01-01" }), seat: "roof", route: "  " },
        { id: "d", mode: "rocket", date: "2026-01-01", from: uppsala, to: stockholm },
      ],
    });
    const parsed = parseTrips(text)!;
    expect(parsed.skipped).toBe(2);
    expect(parsed.trips.map((t) => t.id)).toEqual(["c", "a"]);
    expect(parsed.trips[0].seat).toBeNull();
    expect(parsed.trips[0].route).toBeNull();
    expect(parseTrips("not json")).toBeNull();
    expect(parseTrips('{"nope":1}')).toBeNull();
  });

  test("rejects stops without usable coordinates", () => {
    expect(readTrip({ ...trip({}), from: { name: "X", lat: 120, lon: 0 } })).toBeNull();
    expect(readTrip({ ...trip({}), to: { name: " ", lat: 1, lon: 1 } })).toBeNull();
  });

  test("merges by id so re-importing does not duplicate", () => {
    const a = trip({ id: "a", date: "2025-01-01" });
    const b = trip({ id: "b", date: "2026-01-01" });
    const merged = mergeTrips([a], [b, { ...a, route: "41" }]);
    expect(merged.map((t) => t.id)).toEqual(["b", "a"]);
    expect(merged[1].route).toBe("41");
  });

  test("combines two devices' edits to the same saved log trip by trip", () => {
    const x = trip({ id: "x", date: "2026-01-01" });
    const y = trip({ id: "y", date: "2026-01-02" });
    const z = trip({ id: "z", date: "2026-01-03" });
    const base = [z, y, x];
    const ids = (list: Trip[]) => list.map((t) => `${t.id}:${t.route ?? ""}`);

    const otherEditedX = [z, y, { ...x, route: "8" }];
    expect(ids(rebaseTrips(base, [z, { ...y, route: "2" }, x], otherEditedX))).toEqual(["z:40", "y:2", "x:8"]);

    expect(ids(rebaseTrips(base, [z, { ...y, route: "2" }, x], [y, x]))).toEqual(["y:2", "x:40"]);
    expect(ids(rebaseTrips(base, [z, y], [z, y, { ...x, departure: "07:00" }]))).toEqual(["z:40", "y:40", "x:40"]);
    expect(rebaseTrips(base, [z, y], [z, y, { ...x, departure: "07:00" }])[2].departure).toBe("07:00");
    expect(ids(rebaseTrips(base, [z, y], [z, y, x]))).toEqual(["z:40", "y:40"]);

    const w = trip({ id: "w", date: "2026-01-04" });
    expect(ids(rebaseTrips(base, [w, ...base], [{ ...z, route: "5" }, y, x]))).toEqual(["w:40", "z:5", "y:40", "x:40"]);
    const reordered = Object.fromEntries(Object.entries(x).reverse()) as Trip;
    expect(ids(rebaseTrips(base, [z, y, reordered], [z, y, { ...x, route: "8" }]))).toEqual(["z:40", "y:40", "x:8"]);
  });

  test("treats trips from a save whose answer was lost as this device's own", () => {
    const x = trip({ id: "x", date: "2026-01-01" });
    const y = trip({ id: "y", date: "2026-01-02" });
    const added = trip({ id: "new", date: "2026-01-03" });
    const base = [y, x];
    const sent = [added, y, x];
    expect(rebaseTrips(base, base, sent, [sent]).map((t) => t.id)).toEqual(["y", "x"]);
    const otherTabEditedX = [added, y, { ...x, route: "8" }];
    const merged = rebaseTrips(base, base, otherTabEditedX, [sent]);
    expect(merged.map((t) => `${t.id}:${t.route}`)).toEqual(["y:40", "x:8"]);
  });

  test("keeps a trip added back after a deletion whose answer was lost", () => {
    const x = trip({ id: "x", date: "2026-01-01" });
    const y = trip({ id: "y", date: "2026-01-02" });
    const deleted = [y];
    const otherTabEditedY = [{ ...y, route: "3" }];
    const merged = rebaseTrips([y, x], [y, x], otherTabEditedY, [deleted]);
    expect(merged.map((t) => `${t.id}:${t.route}`)).toEqual(["y:3", "x:40"]);
  });
});
