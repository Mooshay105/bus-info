import { and, eq, inArray } from "drizzle-orm";
import { trips } from "@/db/schema";
import { getUserId } from "@/lib/auth";
import { getDb, writeTransaction } from "@/lib/db";
import { tripAccount, tripVersion as version } from "@/lib/trip-version";
import { readTrip, sortTrips, type Trip } from "@/lib/trips";

const MAX_TRIPS = 10_000;

const MAX_BODY_BYTES = 5_000_000;

const INSERT_CHUNK = 250;

const NO_STORE = { "Cache-Control": "no-store" };

function signedOut() {
  return Response.json({ error: "Sign in to save trips to your account" }, { status: 401, headers: NO_STORE });
}

export async function GET() {
  const userId = await getUserId();
  if (!userId) return signedOut();
  const db = await getDb();
  const rows = await db.select({ data: trips.data }).from(trips).where(eq(trips.user_id, userId));
  const list = rows.map((row) => readTrip(JSON.parse(row.data))).filter((trip): trip is Trip => trip !== null);
  return Response.json({ trips: sortTrips(list) }, {
    headers: { ...NO_STORE, ETag: version(userId, rows.map((row) => row.data)) },
  });
}

export async function PUT(req: Request) {
  const userId = await getUserId();
  if (!userId) return signedOut();
  const body = await req.arrayBuffer();
  if (body.byteLength > MAX_BODY_BYTES) return Response.json({ error: "Too many trips" }, { status: 413, headers: NO_STORE });
  let list: unknown;
  try {
    list = (JSON.parse(new TextDecoder().decode(body)) as { trips?: unknown }).trips;
  } catch {
    list = null;
  }
  if (!Array.isArray(list) || list.length > MAX_TRIPS) {
    return Response.json({ error: `Send {"trips": [...]} with at most ${MAX_TRIPS} trips` }, { status: 400, headers: NO_STORE });
  }
  const valid = list.map(readTrip);
  if (valid.some((trip) => trip === null)) return Response.json({ error: "Some trips are not valid" }, { status: 400, headers: NO_STORE });
  const unique = [...new Map((valid as Trip[]).map((trip) => [trip.id, trip])).values()];

  const rows = unique.map((trip) => ({ user_id: userId, id: trip.id, data: JSON.stringify(trip) }));
  const expected = req.headers.get("If-Match")?.replace(/^W\//, "") ?? null;
  const conflict = () => Response.json({ error: "Trip log has changed" }, { status: 412, headers: NO_STORE });
  if (expected !== null && !expected.startsWith(`"${tripAccount(userId)}:`)) return conflict();
  const next = version(userId, rows.map((row) => row.data));
  return writeTransaction(async (tx) => {
    const current = await tx.select({ id: trips.id, data: trips.data }).from(trips).where(eq(trips.user_id, userId));
    const previous = version(userId, current.map((row) => row.data));
    if (next === previous) return Response.json({ saved: unique.length }, { headers: { ...NO_STORE, ETag: next } });
    if (expected !== null && expected !== previous) return conflict();
    const old = new Map(current.map((row) => [row.id, row.data]));
    const changed = rows.filter((row) => old.get(row.id) !== row.data);
    for (const row of rows) if (old.get(row.id) === row.data) old.delete(row.id);
    const removed = [...old.keys()];
    for (let i = 0; i < removed.length; i += INSERT_CHUNK) {
      await tx.delete(trips).where(and(eq(trips.user_id, userId), inArray(trips.id, removed.slice(i, i + INSERT_CHUNK))));
    }
    for (let i = 0; i < changed.length; i += INSERT_CHUNK) {
      await tx.insert(trips).values(changed.slice(i, i + INSERT_CHUNK));
    }
    return Response.json({ saved: unique.length }, { headers: { ...NO_STORE, ETag: next } });
  });
}
