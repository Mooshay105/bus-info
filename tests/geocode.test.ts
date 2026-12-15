import { afterEach, describe, expect, mock, test } from "bun:test";
import { GEOCODE_URL, searchStops, toStops, type GeocodeMatch } from "../lib/geocode";

const addington: GeocodeMatch = {
  type: "STOP",
  name: "Addington Village",
  lat: -43.54294,
  lon: 172.61298,
  areas: [
    { name: "New Zealand", adminLevel: 2 },
    { name: "Christchurch City", adminLevel: 6 },
    { name: "Canterbury", adminLevel: 4 },
  ],
};

describe("toStops", () => {
  test("skips unusable results before limiting the list", () => {
    const invalid = Array(6).fill({ ...addington, lon: 200 });
    expect(toStops([...invalid, addington])).toHaveLength(1);
  });

  test("labels a match with its areas, smallest first", () => {
    expect(toStops([addington])).toEqual([
      {
        name: "Addington Village",
        label: "Christchurch City, Canterbury, New Zealand",
        lat: -43.54294,
        lon: 172.61298,
      },
    ]);
  });

  test("copes with no areas and keeps at most six", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ type: "PLACE", name: `P${i}`, lat: i, lon: i }));
    const stops = toStops(many);
    expect(stops).toHaveLength(6);
    expect(stops[0].label).toBe("P0");
  });
});

describe("searchStops", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test("asks Transitous and favours the stop it is given", async () => {
    const calls: string[] = [];
    globalThis.fetch = mock(async (url: string | URL | Request) => {
      calls.push(String(url));
      return Response.json([addington]);
    }) as unknown as typeof fetch;
    const stops = await searchStops("Addington Village", "en", { name: "Westfield Riccarton", lat: -43.53, lon: 172.6 });
    const url = new URL(calls[0]);
    expect(`${url.origin}${url.pathname}`).toBe(GEOCODE_URL);
    expect(url.searchParams.get("text")).toBe("Addington Village");
    expect(url.searchParams.get("place")).toBe("-43.53,172.6");
    expect(stops[0].name).toBe("Addington Village");
  });

  test("leaves out the bias when there is no stop to favour", async () => {
    const calls: string[] = [];
    globalThis.fetch = mock(async (url: string | URL | Request) => {
      calls.push(String(url));
      return Response.json([]);
    }) as unknown as typeof fetch;
    expect(await searchStops("Apsley Drive", "en")).toEqual([]);
    expect(new URL(calls[0]).searchParams.has("place")).toBe(false);
  });
});
