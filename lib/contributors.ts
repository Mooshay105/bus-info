import { and, eq, not, like } from "drizzle-orm";
import type { Queryable } from "@/db/client";
import { edits, photos } from "@/db/schema";

/** One person who has had an edit or photo approved for a bus. */
export type Contributor = {
  /** Clerk id of the contributor. */
  userId: string;
  /** Their most recent display name, or null when none was recorded. */
  name: string | null;
  /** How many of their edits to this bus were approved. */
  edits: number;
  /** How many of their photos of this bus were approved. */
  photos: number;
};

/**
 * Lists the people whose approved edits or photos make up a bus's record. Imported suggestions from agents are left out.
 * @param db Database to read.
 * @param busId Bus to list contributors for.
 * @returns Contributors with the most approved contributions first, then by who contributed first.
 */
export async function busContributors(db: Queryable, busId: number): Promise<Contributor[]> {
  const human = (column: typeof edits.user_id | typeof photos.user_id) => not(like(column, "agent:%"));
  const edited = await db
    .select({ userId: edits.user_id, name: edits.author, at: edits.created_at })
    .from(edits)
    .where(and(eq(edits.bus_id, busId), eq(edits.status, "approved"), human(edits.user_id)));
  const uploaded = await db
    .select({ userId: photos.user_id, name: photos.author, at: photos.created_at })
    .from(photos)
    .where(and(eq(photos.bus_id, busId), eq(photos.status, "approved"), human(photos.user_id)));

  const people = new Map<string, Contributor & { first: string; last: string }>();
  const add = (rows: typeof edited, kind: "edits" | "photos") => {
    for (const row of rows) {
      const person = people.get(row.userId) ?? { userId: row.userId, name: null, edits: 0, photos: 0, first: row.at, last: "" };
      person[kind]++;
      if (row.at < person.first) person.first = row.at;
      if (row.name && row.at >= person.last) {
        person.name = row.name;
        person.last = row.at;
      }
      people.set(row.userId, person);
    }
  };
  add(edited, "edits");
  add(uploaded, "photos");
  return [...people.values()]
    .sort((x, y) => y.edits + y.photos - (x.edits + x.photos) || x.first.localeCompare(y.first))
    .map(({ userId, name, edits, photos }) => ({ userId, name, edits, photos }));
}
