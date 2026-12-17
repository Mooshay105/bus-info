import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const calls: string[] = [];
const deleted: string[][] = [];

process.env.TURSO_DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "buss-review-")), "test.db")}`;
process.env.ADMIN_USER_IDS = "admin_1";
process.env.UPLOADTHING_TOKEN = "test";

mock.module("server-only", () => ({}));
mock.module("@/lib/auth", () => ({ getUserId: async () => "admin_1", getAuthorName: async () => "Admin" }));
mock.module("next/cache", () => ({ cacheLife: () => {}, revalidatePath: () => {} }));
mock.module("next/navigation", () => ({ redirect: (to: string) => calls.push(`redirect ${to}`) }));
mock.module("next/server", () => ({ after: () => {} }));
mock.module("uploadthing/server", () => ({
  UTApi: class {
    async deleteFiles(keys: string[]) {
      deleted.push(keys);
      return { success: true, deletedCount: keys.length };
    }
  },
}));
mock.module("@clerk/nextjs/server", () => ({
  clerkClient: async () => ({
    users: {
      banUser: async (id: string) => calls.push(`ban ${id}`),
      unbanUser: async (id: string) => calls.push(`unban ${id}`),
      updateUserMetadata: async (id: string, data: { privateMetadata: { bannedAt: string | null } }) =>
        calls.push(`metadata ${id} ${data.privateMetadata.bannedAt === null ? "cleared" : "set"}`),
    },
  }),
}));

const { getDb } = await import("../lib/db");
const schema = await import("../db/schema");
const actions = await import("../app/[lang]/actions");

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

async function photoStatus(id: number) {
  const { eq } = await import("drizzle-orm");
  return (await (await getDb()).select().from(schema.photos).where(eq(schema.photos.id, id)).get())?.status;
}

let busId = 0;

beforeAll(async () => {
  const [bus] = await (await getDb()).insert(schema.buses).values({ country: "SE" }).returning({ id: schema.buses.id });
  busId = bus.id;
});

beforeEach(() => {
  calls.length = 0;
  deleted.length = 0;
});

describe("review actions", () => {
  test("rejecting a photo deletes its file, approving keeps it", async () => {
    const db = await getDb();
    const [a, b] = await db
      .insert(schema.photos)
      .values([
        { bus_id: busId, url: "u", file_key: "key_a", user_id: "user_1" },
        { bus_id: busId, url: "u", file_key: "key_b", user_id: "user_1" },
      ])
      .returning({ id: schema.photos.id });
    await actions.reviewPhoto(form({ id: String(a.id), decision: "reject" }));
    await actions.reviewPhoto(form({ id: String(b.id), decision: "approve" }));
    expect(await photoStatus(a.id)).toBe("rejected");
    expect(await photoStatus(b.id)).toBe("approved");
    expect(deleted).toEqual([["key_a"]]);
  });

  test("banning rejects only that user's pending work and deletes their photos", async () => {
    const db = await getDb();
    const [mine, theirs] = await db
      .insert(schema.photos)
      .values([
        { bus_id: busId, url: "u", file_key: "key_c", user_id: "user_2" },
        { bus_id: busId, url: "u", file_key: "key_d", user_id: "user_3" },
      ])
      .returning({ id: schema.photos.id });
    const [edit] = await db.insert(schema.edits).values({ bus_id: busId, user_id: "user_2", changes: "{}" }).returning({ id: schema.edits.id });
    await actions.banUser(form({ user_id: "user_2", lang: "sv" }));
    expect(calls).toEqual(["ban user_2", "metadata user_2 set", "redirect /sv/admin/ban/user_2"]);
    expect(await photoStatus(mine.id)).toBe("rejected");
    expect(await photoStatus(theirs.id)).toBe("pending");
    const { eq } = await import("drizzle-orm");
    expect((await db.select().from(schema.edits).where(eq(schema.edits.id, edit.id)).get())?.status).toBe("rejected");
    expect(deleted).toEqual([["key_c"]]);
  });

  test("approving a proposed bus twice at once creates it only once", async () => {
    const db = await getDb();
    const { count, eq } = await import("drizzle-orm");
    const buses = async () => (await db.select({ n: count() }).from(schema.buses).get())!.n;
    const before = await buses();
    const [edit] = await db
      .insert(schema.edits)
      .values({ bus_id: null, user_id: "user_4", changes: JSON.stringify({ country: "SE", plate: "ABC123" }) })
      .returning({ id: schema.edits.id });
    const approve = form({ id: String(edit.id), decision: "approve" });
    await Promise.all([actions.reviewEdit(approve), actions.reviewEdit(approve)]);
    expect(await buses()).toBe(before + 1);
    expect((await db.select().from(schema.edits).where(eq(schema.edits.id, edit.id)).get())?.status).toBe("approved");
  });

  test("an approval that fails to apply leaves the edit pending", async () => {
    const db = await getDb();
    const { eq } = await import("drizzle-orm");
    const [edit] = await db.insert(schema.edits).values({ bus_id: busId, user_id: "user_5", changes: "not json" }).returning({ id: schema.edits.id });
    await expect(actions.reviewEdit(form({ id: String(edit.id), decision: "approve" }))).rejects.toThrow();
    expect((await db.select().from(schema.edits).where(eq(schema.edits.id, edit.id)).get())?.status).toBe("pending");
  });

  test("admins cannot be banned", async () => {
    await expect(actions.banUser(form({ user_id: "admin_1" }))).rejects.toThrow("Not allowed");
    expect(calls).toEqual([]);
  });

  test("unbanning lifts the ban and clears the ban date", async () => {
    await actions.unbanUser(form({ user_id: "user_2" }));
    expect(calls).toEqual(["unban user_2", "metadata user_2 cleared"]);
  });
});

describe("missing bus details", () => {
  test("lists incomplete buses by country and field, showing plates first and flagging pending edits once", async () => {
    const { incompleteBuses, missingFields } = await import("../lib/missing");
    const db = await getDb();
    const [operator] = await db.insert(schema.operators).values({ name: "Example", country: "NZ" }).returning();
    const complete = {
      country: "NZ" as const, plate: "ABC123", operator_id: operator.id, fleet_number: "456",
      make: "Volvo", model: "B7R", body: "Example", year_built: 2012, first_registered: "2012-08",
      fuel: "Diesel", colour: "Blue",
    };
    const [, noPlate, pending, open] = await db.insert(schema.buses).values([
      complete,
      { ...complete, plate: null },
      { ...complete, plate: "DEF123", body: " \t\n " },
      { ...complete, plate: "GHI123", operator_id: null },
    ]).returning();
    await db.insert(schema.edits).values([pending.id, pending.id, null].map((bus_id) => ({
      bus_id, user_id: "user_6", changes: '{"body":"Coach"}',
    })));
    const { rows } = await incompleteBuses(db, { country: "NZ" });
    expect(rows.map((row) => [row.id, row.pending, missingFields(row)])).toEqual([
      [pending.id, true, ["body"]],
      [open.id, false, ["operator_name"]],
      [noPlate.id, false, ["plate"]],
    ]);
    const bodies = await incompleteBuses(db, { country: "NZ", field: "body" });
    expect(bodies.rows.map((row) => row.id)).toEqual([pending.id]);
  });

  test("continues from the last bus even when approval removes a row from the filter", async () => {
    const { incompleteBuses, PAGE_SIZE } = await import("../lib/missing");
    const db = await getDb();
    const inserted = await db.insert(schema.buses).values(
      Array.from({ length: PAGE_SIZE + 2 }, () => ({ country: "AU" as const })),
    ).returning();
    const filters = { country: "AU", field: "make" } as const;
    const first = await incompleteBuses(db, filters);
    const [edit] = await db.insert(schema.edits).values({
      bus_id: first.rows[0].id, user_id: "user_7", changes: '{"make":"Volvo"}',
    }).returning();
    await actions.reviewEdit(form({ id: String(edit.id), decision: "approve" }));
    const second = await incompleteBuses(db, { ...filters, after: first.next });
    expect(first.rows).toHaveLength(PAGE_SIZE);
    expect([...first.rows, ...second.rows].map((row) => row.id)).toEqual(inserted.map((row) => row.id));
    const back = await incompleteBuses(db, { ...filters, before: second.previous });
    expect(back.rows).toEqual(first.rows.slice(1));
    expect(back.previous).toBeUndefined();
  });

  test("only submits missing details and keeps the bus unchanged until approval", async () => {
    const { eq } = await import("drizzle-orm");
    const db = await getDb();
    const [bus] = await db.insert(schema.buses).values({ country: "GB", plate: "AB12 CDE" }).returning();
    const submit = (data: Record<string, string>) => actions.suggestMissing(bus.id, { ok: false }, form(data));
    expect((await submit({ plate: "", make: "  ", year_built: "abc" })).ok).toBe(false);
    expect((await submit({ plate: "stale", make: "  Volvo ", model: "", country: "NZ" })).ok).toBe(true);
    const edits = await db.select().from(schema.edits).where(eq(schema.edits.bus_id, bus.id));
    expect(edits).toHaveLength(1);
    expect(edits[0].status).toBe("pending");
    expect(JSON.parse(edits[0].changes)).toEqual({ make: "Volvo" });
    const read = () => db.select().from(schema.buses).where(eq(schema.buses.id, bus.id)).get();
    expect((await read())?.make).toBeNull();
    await actions.reviewEdit(form({ id: String(edits[0].id), decision: "approve" }));
    expect((await read())?.make).toBe("Volvo");
    expect((await submit({ make: "Other" })).ok).toBe(false);
  });

  test("a competing approval cannot overwrite a filled detail, but ordinary corrections still can", async () => {
    const { eq } = await import("drizzle-orm");
    const db = await getDb();
    const [bus] = await db.insert(schema.buses).values({ country: "GB", plate: "AB23 XYZ" }).returning();
    const approve = (id: number) => actions.reviewEdit(form({ id: String(id), decision: "approve" }));
    const list = () => db.select().from(schema.edits).where(eq(schema.edits.bus_id, bus.id)).orderBy(schema.edits.id);
    const read = () => db.select().from(schema.buses).where(eq(schema.buses.id, bus.id)).get();
    await actions.suggestMissing(bus.id, { ok: false }, form({ make: "Volvo" }));
    await actions.suggestMissing(bus.id, { ok: false }, form({ make: "Scania" }));
    const [first, second] = await list();
    await approve(first.id);
    await approve(second.id);
    expect((await read())?.make).toBe("Volvo");
    expect((await list())[1].status).toBe("pending");
    await actions.suggestEdit(bus.id, { ok: false }, form({ make: "Scania" }));
    await approve((await list())[2].id);
    expect((await read())?.make).toBe("Scania");
  });

  test("imported suggestions can replace the GB feed label but cannot replace a confirmed operator", async () => {
    const { eq } = await import("drizzle-orm");
    const { selectBuses } = await import("../db/queries");
    const db = await getDb();
    const [feed] = await db.insert(schema.operators).values({ country: "GB", name: "Bus Open Data Service (England)" }).returning();
    const [bus] = await db.insert(schema.buses).values({ country: "GB", operator_id: feed.id }).returning();
    for (const operator_name of ["First operator", "Second operator"]) {
      const [edit] = await db.insert(schema.edits).values({
        bus_id: bus.id, user_id: "agent:sonnet-5-5", changes: JSON.stringify({ operator_name }),
      }).returning();
      await actions.reviewEdit(form({ id: String(edit.id), decision: "approve" }));
      expect((await selectBuses(db).where(eq(schema.buses.id, bus.id)).get())?.operator_name).toBe("First operator");
    }
  });
});
