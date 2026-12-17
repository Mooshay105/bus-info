"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { clerkClient } from "@clerk/nextjs/server";
import { after } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb, writeTransaction } from "@/lib/db";
import { selectBuses } from "@/db/queries";
import { buses, edits, photos } from "@/db/schema";
import { applyChanges, getBus } from "@/lib/buses";
import { filledConflicts, missingChanges } from "@/lib/missing";
import { isAdmin } from "@/lib/admin";
import { getAuthorName, getUserId } from "@/lib/auth";
import { notifyAdmin, siteUrl } from "@/lib/notify";
import { fieldLabel, type EmailField } from "@/lib/email";
import { deleteUploads } from "@/lib/uploads";
import { COUNTRIES, EDITABLE_FIELDS, FIRST_REGISTERED_PATTERN, STATUSES, type BusChanges, type Country } from "@/lib/types";

export type FormState = { ok: boolean; error?: string };

function describe(changes: BusChanges, before?: Record<string, unknown>): EmailField[] {
  return Object.entries(changes).map(([field, value]) => ({
    label: fieldLabel(field),
    value,
    before: before ? (before[field] == null ? "" : String(before[field])) : undefined,
  }));
}

function readChanges(formData: FormData): BusChanges {
  const changes: BusChanges = {};
  for (const field of EDITABLE_FIELDS) {
    const value = formData.get(field);
    if (typeof value === "string") changes[field] = value.trim().slice(0, 120);
  }
  if (changes.country !== undefined && !COUNTRIES.includes(changes.country as Country)) delete changes.country;
  if (changes.status !== undefined && !STATUSES.includes(changes.status)) delete changes.status;
  if (changes.year_built && !/^\d{4}$/.test(changes.year_built)) delete changes.year_built;
  if (changes.first_registered && !new RegExp(`^${FIRST_REGISTERED_PATTERN}$`).test(changes.first_registered)) delete changes.first_registered;
  return changes;
}

export async function suggestEdit(busId: number, _prev: FormState, formData: FormData): Promise<FormState> {
  return submitEdit(busId, formData, false);
}

export async function suggestMissing(busId: number, _prev: FormState, formData: FormData): Promise<FormState> {
  return submitEdit(busId, formData, true);
}

async function submitEdit(busId: number, formData: FormData, onlyMissing: boolean): Promise<FormState> {
  const userId = await getUserId();
  if (!userId) return { ok: false, error: "auth" };
  const bus = await getBus(busId);
  if (!bus) return { ok: false, error: "missing" };
  const values = readChanges(formData);
  const changes = onlyMissing ? missingChanges(bus, values) : values;
  const diff: BusChanges = {};
  for (const [field, value] of Object.entries(changes) as [keyof BusChanges, string][]) {
    const current = bus[field as keyof typeof bus];
    if ((current == null ? "" : String(current)) !== value) diff[field] = value;
  }
  if (!onlyMissing && bus.fleet_guessed && bus.fleet_number && formData.get("confirm_fleet") === "on" && !diff.fleet_number) {
    diff.fleet_number = changes.fleet_number || bus.fleet_number;
  }
  if (Object.keys(diff).length === 0) return onlyMissing ? { ok: false, error: "required" } : { ok: true };
  const author = await getAuthorName();
  await (await getDb()).insert(edits).values({ bus_id: busId, user_id: userId, author, fill_only: onlyMissing, changes: JSON.stringify(diff) });
  const name = bus.fleet_number ?? bus.plate ?? bus.gtfs_vehicle_id ?? "";
  after(() =>
    notifyAdmin({
      subject: `Correction for bus #${busId}`,
      heading: `Correction for bus ${name || `#${busId}`}`,
      intro: `${author ?? "Someone"} suggested changes to bus #${busId}.`,
      fields: describe(diff, bus as unknown as Record<string, unknown>),
      busUrl: siteUrl(`/en/bus/${busId}`),
      banUrl: siteUrl(`/en/admin/ban/${encodeURIComponent(userId)}`),
    }),
  );
  return { ok: true };
}

export async function proposeBus(_prev: FormState, formData: FormData): Promise<FormState> {
  const userId = await getUserId();
  if (!userId) return { ok: false, error: "auth" };
  const changes = Object.fromEntries(Object.entries(readChanges(formData)).filter(([, v]) => v !== ""));
  if (!changes.country || (!changes.plate && !changes.fleet_number)) return { ok: false, error: "required" };
  const author = await getAuthorName();
  await (await getDb()).insert(edits).values({ bus_id: null, user_id: userId, author, changes: JSON.stringify(changes) });
  after(() =>
    notifyAdmin({
      subject: "New bus proposed",
      heading: "New bus proposed",
      intro: `${author ?? "Someone"} proposed a new bus.`,
      fields: describe(changes),
      banUrl: siteUrl(`/en/admin/ban/${encodeURIComponent(userId)}`),
    }),
  );
  return { ok: true };
}

async function requireAdmin(): Promise<void> {
  const userId = await getUserId();
  if (!isAdmin(userId)) throw new Error("Not allowed");
}

export async function reviewEdit(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = Number(formData.get("id"));
  const approve = formData.get("decision") === "approve";
  await writeTransaction(async (tx) => {
    const [edit] = await tx
      .update(edits)
      .set({ status: approve ? "approved" : "rejected" })
      .where(and(eq(edits.id, id), eq(edits.status, "pending")))
      .returning();
    if (!edit || !approve) return;
    if (edit.bus_id != null && (edit.fill_only || edit.user_id.startsWith("agent:"))) {
      const bus = await selectBuses(tx).where(eq(buses.id, edit.bus_id)).get();
      if (!bus || filledConflicts(edit, bus).length) {
        await tx.update(edits).set({ status: "pending" }).where(eq(edits.id, id));
        return;
      }
    }
    await applyChanges(edit.bus_id, JSON.parse(edit.changes) as BusChanges, tx);
  });
  revalidatePath("/[lang]/missing", "page");
  revalidatePath("/[lang]/admin", "page");
}

export async function reviewPhoto(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = Number(formData.get("id"));
  const approve = formData.get("decision") === "approve";
  const [photo] = await (await getDb())
    .update(photos)
    .set({ status: approve ? "approved" : "rejected" })
    .where(and(eq(photos.id, id), eq(photos.status, "pending")))
    .returning({ file_key: photos.file_key });
  if (photo && !approve && photo.file_key) await deleteUploads([photo.file_key]);
  revalidatePath("/[lang]/admin", "page");
}

export async function banUser(formData: FormData): Promise<void> {
  await requireAdmin();
  const userId = String(formData.get("user_id") ?? "");
  const lang = formData.get("lang") === "sv" ? "sv" : "en";
  if (!userId || isAdmin(userId)) throw new Error("Not allowed");
  const clerk = await clerkClient();
  await clerk.users.banUser(userId);
  await clerk.users.updateUserMetadata(userId, { privateMetadata: { bannedAt: new Date().toISOString() } });
  const db = await getDb();
  const [, rejected] = await db.batch([
    db.update(edits).set({ status: "rejected" }).where(and(eq(edits.user_id, userId), eq(edits.status, "pending"))),
    db
      .update(photos)
      .set({ status: "rejected" })
      .where(and(eq(photos.user_id, userId), eq(photos.status, "pending")))
      .returning({ key: photos.file_key }),
  ]);
  await deleteUploads(rejected.flatMap((photo) => (photo.key ? [photo.key] : [])));
  revalidatePath("/[lang]/admin", "page");
  revalidatePath("/[lang]/admin/bans", "page");
  redirect(`/${lang}/admin/ban/${encodeURIComponent(userId)}`);
}

export async function unbanUser(formData: FormData): Promise<void> {
  await requireAdmin();
  const userId = String(formData.get("user_id") ?? "");
  if (!userId) return;
  const clerk = await clerkClient();
  await clerk.users.unbanUser(userId);
  await clerk.users.updateUserMetadata(userId, { privateMetadata: { bannedAt: null } });
  revalidatePath("/[lang]/admin/bans", "page");
}
