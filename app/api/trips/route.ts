import { eq } from "drizzle-orm";
import { trips } from "@/db/schema";
import { getUserId } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { readTrip, sortTrips, type Trip } from "@/lib/trips";

const MAX_TRIPS = 10_000;

const MAX_BODY_BYTES = 5_000_000;

const INSERT_CHUNK = 500;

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
  return Response.json({ trips: sortTrips(list) }, { headers: NO_STORE });
}

export async function PUT(req: Request) {
  const userId = await getUserId();
  if (!userId) return signedOut();
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return Response.json({ error: "Too many trips" }, { status: 413, headers: NO_STORE });
  let list: unknown;
  try {
    list = (JSON.parse(text) as { trips?: unknown }).trips;
  } catch {
    list = null;
  }
  if (!Array.isArray(list) || list.length > MAX_TRIPS) {
    return Response.json({ error: `Send {"trips": [...]} with at most ${MAX_TRIPS} trips` }, { status: 400, headers: NO_STORE });
  }
  const valid = list.map(readTrip);
  if (valid.some((trip) => trip === null)) return Response.json({ error: "Some trips are not valid" }, { status: 400, headers: NO_STORE });
  const unique = [...new Map((valid as Trip[]).map((trip) => [trip.id, trip])).values()];

  const db = await getDb();
  const rows = unique.map((trip) => ({ user_id: userId, id: trip.id, data: JSON.stringify(trip) }));
  const inserts = [];
  for (let i = 0; i < rows.length; i += INSERT_CHUNK) inserts.push(db.insert(trips).values(rows.slice(i, i + INSERT_CHUNK)));
  await db.batch([db.delete(trips).where(eq(trips.user_id, userId)), ...inserts]);
  return Response.json({ saved: unique.length }, { headers: NO_STORE });
}
