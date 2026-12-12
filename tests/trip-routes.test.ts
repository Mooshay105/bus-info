import { describe, expect, test } from "bun:test";
import { decodePolyline, encodePolyline, pickLegPath, planTime, sameRoute, simplifyPath, type LatLon } from "../lib/trip-routes";

describe("polylines", () => {
  test("decodes Google's example", () => {
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
      [38.5, -120.2],
      [40.7, -120.95],
      [43.252, -126.453],
    ]);
  });

  test("round trips at precision 5 and 6", () => {
    const points: LatLon[] = [
      [59.85856, 17.64454],
      [-43.53321, 172.63702],
      [0, -0.00001],
    ];
    expect(decodePolyline(encodePolyline(points))).toEqual(points);
    expect(decodePolyline(encodePolyline(points, 6), 6)).toEqual(points);
  });
});

describe("simplifyPath", () => {
  test("drops points on a straight line and keeps corners", () => {
    const line: LatLon[] = [
      [59, 18],
      [59.001, 18],
      [59.002, 18],
      [59.002, 18.002],
    ];
    expect(simplifyPath(line, 5)).toEqual([
      [59, 18],
      [59.002, 18],
      [59.002, 18.002],
    ]);
  });
});

describe("sameRoute", () => {
  test("matches route numbers with or without extra words", () => {
    expect(sameRoute("3", "3")).toBe(true);
    expect(sameRoute("Bus 3", "3")).toBe(true);
    expect(sameRoute("t 1", "T1")).toBe(true);
    expect(sameRoute("13", "3")).toBe(false);
    expect(sameRoute("3", undefined)).toBe(false);
  });
});

describe("pickLegPath", () => {
  const leg = (mode: string, route: string, points: LatLon[]) => ({
    mode,
    routeShortName: route,
    legGeometry: { points: encodePolyline(points, 6), precision: 6 },
  });
  const short: LatLon[] = [
    [1, 1],
    [2, 2],
  ];
  const detailed: LatLon[] = [
    [1, 1],
    [1.5, 1.2],
    [2, 2],
  ];

  test("prefers the logged route, then the most detailed shape", () => {
    const itineraries = [
      { legs: [leg("WALK", "", detailed), leg("BUS", "3", short)] },
      { legs: [leg("BUS", "5", detailed)] },
    ];
    expect(pickLegPath(itineraries, "bus", "3")).toEqual(short);
    expect(pickLegPath(itineraries, "bus", "99")).toEqual(detailed);
    expect(pickLegPath(itineraries, "bus", null)).toEqual(detailed);
  });

  test("ignores legs of other kinds of vehicle", () => {
    expect(pickLegPath([{ legs: [leg("BUS", "3", short)] }], "train", "3")).toBeNull();
    expect(pickLegPath([{ legs: [leg("REGIONAL_RAIL", "S-C", short)] }], "train", null)).toEqual(short);
  });
});

describe("planTime", () => {
  test("plans on the next matching weekday in the guessed time zone", () => {
    const now = new Date("2026-12-12T08:00:00Z");
    expect(planTime(0, "07:30", 172.6, now)).toBe("2026-12-14T07:30:00+12:00");
    expect(planTime(5, "07:30", 18, now)).toBe("2026-12-19T07:30:00+01:00");
    expect(planTime(4, "23:05", -0.1, now)).toBe("2026-12-18T23:05:00+00:00");
  });
});
