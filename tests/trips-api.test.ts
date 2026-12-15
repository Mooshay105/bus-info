import { describe, expect, mock, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let user: string | null = "user_a";

process.env.TURSO_DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "buss-trips-")), "test.db")}`;

mock.module("server-only", () => ({}));
mock.module("@/lib/auth", () => ({ getUserId: async () => user, getAuthorName: async () => null }));

const route = await import("../app/api/trips/route");

function trip(id: string, date: string) {
  return {
    id,
    mode: "bus",
    date,
    departure: "08:10",
    arrival: null,
    from: { name: "Bus Interchange", lat: -43.53476, lon: 172.63694 },
    to: { name: "Shirley Rd near Slater St", lat: -43.50803, lon: 172.65313 },
    route: "7",
    operator: null,
    vehicle: null,
    seat: null,
    reason: null,
  };
}

function put(body: unknown, version?: string) {
  return route.PUT(new Request("http://test/api/trips", { method: "PUT", headers: version ? { "If-Match": version } : {}, body: JSON.stringify(body) }));
}

async function list() {
  return ((await (await route.GET()).json()) as { trips: { id: string }[] }).trips.map((t) => t.id);
}

describe("trips API", () => {
  test("refuses signed-out visitors", async () => {
    user = null;
    expect((await route.GET()).status).toBe(401);
    expect((await put({ trips: [] })).status).toBe(401);
    user = "user_a";
  });

  test("saves, replaces and reads a user's log, newest first", async () => {
    expect((await put({ trips: [trip("a", "2026-10-01"), trip("b", "2026-10-02")] })).status).toBe(200);
    expect(await list()).toEqual(["b", "a"]);
    expect((await put({ trips: [trip("b", "2026-10-02"), trip("c", "2026-10-03")] })).status).toBe(200);
    expect(await list()).toEqual(["c", "b"]);
  });

  test("keeps each user's trips apart", async () => {
    user = "user_b";
    expect(await list()).toEqual([]);
    await put({ trips: [trip("a", "2026-11-01")] });
    expect(await list()).toEqual(["a"]);
    user = "user_a";
    expect(await list()).toEqual(["c", "b"]);
  });

  test("protects newer edits from stale tabs and account changes", async () => {
    const version = (await route.GET()).headers.get("etag")!;
    user = "other";
    expect((await put({ trips: [trip("x", "2026-03-01")] }, version)).status).toBe(412);
    user = "user_a";
    const update = { trips: [trip("c", "2026-12-10"), trip("b", "2026-10-02")] };
    const saved = await put(update, version);
    expect(saved.status).toBe(200);
    expect(saved.headers.get("etag")).toEqual((await route.GET()).headers.get("etag"));
    expect((await put(update, version)).status).toBe(200);
    expect((await put({ trips: [] }, version)).status).toBe(412);
    expect(await list()).toEqual(["c", "b"]);
  });

  test("never accepts one account's version for another, even when both logs are empty", async () => {
    user = "empty_a";
    const version = (await route.GET()).headers.get("etag")!;
    user = "empty_b";
    expect((await put({ trips: [] }, version)).status).toBe(412);
    user = "user_a";
  });

  test("saves arriving at the same moment never fail with a locked database", async () => {
    user = "racer";
    const version = (await route.GET()).headers.get("etag")!;
    const statuses = await Promise.all(
      ["r1", "r2", "r3", "r4"].map(async (id) => (await put({ trips: [trip(id, "2026-05-01")] }, version)).status),
    );
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect(statuses.filter((status) => status === 412)).toHaveLength(3);
    user = "user_a";
  });

  test("rejects malformed logs without changing the saved one", async () => {
    expect((await put({ trips: [{ id: "x" }] })).status).toBe(400);
    expect((await put({ nope: true })).status).toBe(400);
    expect(await list()).toEqual(["c", "b"]);
  });
});

describe("databaseHost", () => {
  test("shows the Turso host without the token, or the file path", async () => {
    const { databaseHost } = await import("../lib/db");
    const saved = process.env.TURSO_DATABASE_URL;
    process.env.TURSO_DATABASE_URL = "libsql://buss-info-example.turso.io?authToken=secret";
    expect(databaseHost()).toBe("buss-info-example.turso.io");
    process.env.TURSO_DATABASE_URL = saved;
    expect(databaseHost()).toBe(saved!);
  });
});
