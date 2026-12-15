import { describe, expect, test } from "bun:test";
import { busAge } from "../lib/age";
import { FEEDS, MAP_ONLY_FEEDS, feedById, mapFeedById, routeName } from "../lib/feeds/registry";
import { boxesOverlap, contrastRatio, inBox, MAP_PLACES, MIN_TEXT_CONTRAST, modeFromRouteType, parseBox, readableText } from "../lib/map";
import { routeStyle } from "../lib/feeds/routes";
import { parseCsv } from "../lib/csv";
import { formatPlate, normalizeKey, plateCountries } from "../lib/normalize";

describe("parseCsv", () => {
  test("reads quoted fields, escaped quotes and CRLF line endings", () => {
    const rows = parseCsv('Feed_ID,model\r\nse-ul,"Lion\'s City, 18G"\r\n\r\nse-sl,"Say ""hi"""\r\n');
    expect(rows).toEqual([
      { line: 2, values: { feed_id: "se-ul", model: "Lion's City, 18G" } },
      { line: 4, values: { feed_id: "se-sl", model: 'Say "hi"' } },
    ]);
  });

  test("reads a row under the committed changes file header", async () => {
    const text = await Bun.file(new URL("../data/changes.csv", import.meta.url)).text();
    const [row] = parseCsv(`${text.trimEnd()}\nse-ul,452`).slice(-1);
    expect(row.values.feed_id).toBe("se-ul");
    expect(row.values.match_fleet).toBe("452");
    expect(row.values.status).toBe("");
  });
});

describe("plates", () => {
  test("normalises and formats plates per country", () => {
    expect(normalizeKey(" abc-12d ")).toBe("ABC12D");
    expect(plateCountries(normalizeKey("AB12 CDE"))).toContain("GB");
    expect(formatPlate("ab12cde", "GB")).toBe("AB12 CDE");
    expect(formatPlate("abc12d", "SE")).toBe("ABC 12D");
  });
});

describe("busAge", () => {
  test("prefers the registration date and falls back to the build year", () => {
    const now = new Date(2026, 10, 23);
    expect(busAge("2020-03", 2019, now)).toEqual({ years: 6, months: 8, approximate: false });
    expect(busAge(null, 2019, now)).toEqual({ years: 7, months: 0, approximate: true });
    expect(busAge(null, null, now)).toBeNull();
  });
});

describe("map", () => {
  test("reads a bbox and rejects malformed, inverted or oversized ones", () => {
    expect(parseBox("17.9,59.2,18.2,59.4")).toEqual([17.9, 59.2, 18.2, 59.4]);
    expect(parseBox(" ,1,2,3")).toBeNull();
    expect(parseBox(null)).toBeNull();
    expect(parseBox("17.9,59.2,18.2")).toBeNull();
    expect(parseBox("18.2,59.2,17.9,59.4")).toBeNull();
    expect(parseBox("10,50,20,55")).toBeNull();
    expect(parseBox("a,b,c,d")).toBeNull();
  });

  test("finds overlapping feeds and points inside a box", () => {
    const stockholm = parseBox("17.9,59.2,18.2,59.4")!;
    expect(FEEDS.filter((feed) => boxesOverlap(feed.bounds, stockholm)).map((feed) => feed.id)).toContain("se-sl");
    expect(FEEDS.filter((feed) => boxesOverlap(feed.bounds, stockholm)).map((feed) => feed.id)).not.toContain("gb-bods");
    expect(inBox(stockholm, 59.33, 18.06)).toBe(true);
    expect(inBox(stockholm, 51.5, -0.12)).toBe(false);
  });

  test("gives every feed a valid area that holds its map places", () => {
    for (const feed of FEEDS) {
      const [west, south, east, north] = feed.bounds;
      expect(west < east && south < north).toBe(true);
    }
    for (const place of MAP_PLACES) {
      const feed = feedById(place.feedId);
      expect(feed).toBeDefined();
      expect(inBox(feed!.bounds, place.lat, place.lon)).toBe(true);
    }
  });

  test("turns feed route ids into the number on the bus", () => {
    expect(routeName(feedById("au-tfnsw"), "2459_303")).toBe("303");
    expect(routeName(feedById("nz-at"), "11T-207")).toBe("11T");
    expect(routeName(feedById("au-translink"), "270-11")).toBe("270");
    expect(routeName(feedById("nz-metro-chc"), "100_0432_1_3")).toBe("100");
    expect(routeName(feedById("gb-bods"), "X5")).toBe("X5");
    expect(routeName(feedById("gb-bods"), null)).toBeNull();
  });

  test("reads the kind of vehicle from basic and extended GTFS route types", () => {
    expect(modeFromRouteType(3)).toBe("bus");
    expect(modeFromRouteType(700)).toBe("bus");
    expect(modeFromRouteType(2)).toBe("train");
    expect(modeFromRouteType(109)).toBe("train");
    expect(modeFromRouteType(1)).toBe("metro");
    expect(modeFromRouteType(401)).toBe("metro");
    expect(modeFromRouteType(400)).toBe("train");
    expect(modeFromRouteType(0)).toBe("tram");
    expect(modeFromRouteType(900)).toBe("tram");
    expect(modeFromRouteType(4)).toBe("ferry");
    expect(modeFromRouteType(1200)).toBe("ferry");
  });

  test("keeps map-only feeds out of the bus feeds the sync imports", () => {
    for (const feed of MAP_ONLY_FEEDS) {
      expect(feedById(feed.id)).toBeUndefined();
      expect(mapFeedById(feed.id)).toBe(feed);
      expect(feed.mode).toBeDefined();
    }
    expect(new Set([...FEEDS, ...MAP_ONLY_FEEDS].map((feed) => feed.id)).size).toBe(FEEDS.length + MAP_ONLY_FEEDS.length);
  });

  test("gives official route numbers, colours and kinds from the timetable data", () => {
    const wellington = routeStyle(feedById("nz-metlink"), "2");
    expect(wellington?.mode).toBe("train");
    expect(wellington?.colour).toMatch(/^#[0-9A-F]{6}$/);
    expect(routeStyle(mapFeedById("au-translink-ferry"), "F1-18")?.mode).toBe("ferry");
    expect(routeStyle(feedById("se-sl"), "123")).toEqual({ name: "123", colour: null, textColour: null, mode: null });
  });

  test("swaps unreadable operator text colours for black or white", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21);
    expect(readableText("#554588", "#3B3C1D")).toBe("#FFFFFF");
    expect(readableText("#FFD51F", "#1D1D1D")).toBe("#1D1D1D");
    expect(readableText("#00B1BF", null)).toBe("#000000");
    const christchurch = routeStyle(feedById("nz-metro-chc"), "3_1234_1_3");
    expect(christchurch?.colour).toBe("#554588");
    expect(contrastRatio(christchurch!.colour!, christchurch!.textColour!)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  test("gives map-only vehicles with stable ids a page and per-trip ids none", () => {
    expect(mapFeedById("au-tfnsw-ferries")?.stableVehicleIds).toBe(true);
    expect(mapFeedById("au-tfnsw-trains")?.stableVehicleIds).toBe(false);
    expect(mapFeedById("nz-at-ferry")?.stableVehicleIds).toBeUndefined();
  });
});

describe("routeStyle", () => {
  test("treats route ids named like object properties as unknown routes", () => {
    for (const id of ["constructor", "toString", "__proto__"]) {
      expect(routeStyle(mapFeedById("au-translink"), id)?.colour ?? null).toBeNull();
    }
  });
});

describe("vehiclePositionsFromSiri", () => {
  test("reads each vehicle, decoding entities and skipping ones without a position", async () => {
    const { vehiclePositionsFromSiri } = await import("../lib/feeds/siri");
    const activity = (ref: string, extra: string) =>
      `<VehicleActivity><RecordedAtTime>2026-12-16T08:00:00Z</RecordedAtTime><OperatorRef>OP</OperatorRef><VehicleRef>${ref}</VehicleRef>${extra}</VehicleActivity>`;
    const xml = `<Siri>${activity("A&amp;1", "<Latitude>51.5</Latitude><Longitude>-0.1</Longitude><LineRef>N8</LineRef>")}${activity("B2", "<Latitude>0</Latitude><Longitude>0</Longitude>")}</Siri>`;
    expect(vehiclePositionsFromSiri(xml, "gb-bods")).toEqual([
      {
        feedId: "gb-bods",
        vehicleId: "OP:A&1",
        label: "A&1",
        plate: null,
        lat: 51.5,
        lon: -0.1,
        bearing: null,
        speed: null,
        routeId: "N8",
        timestamp: Date.parse("2026-12-16T08:00:00Z") / 1000,
      },
    ]);
  });
});
