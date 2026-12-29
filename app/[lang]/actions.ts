"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { clerkClient } from "@clerk/nextjs/server";
import { after } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { getDb, writeTransaction } from "@/lib/db";
import { selectBuses } from "@/db/queries";
import { buses, edits, photos } from "@/db/schema";
import { applyChanges, getBus } from "@/lib/buses";
import { BUS_DATA_TAG, SUBMISSIONS_TAG } from "@/lib/cached";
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
  updateTag(SUBMISSIONS_TAG);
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
  updateTag(SUBMISSIONS_TAG);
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

function formIds(formData: FormData, name: string): number[] {
  return [...new Set(formData.getAll(name).map(Number))].filter((id) => Number.isInteger(id) && id > 0);
}

type Transaction = Parameters<Parameters<typeof writeTransaction>[0]>[0];

function fileKeys(rows: { file_key: string | null }[]): string[] {
  return rows.flatMap((row) => (row.file_key ? [row.file_key] : []));
}

async function approveEdits(tx: Transaction, ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const approved = await tx
    .update(edits)
    .set({ status: "approved" })
    .where(and(inArray(edits.id, ids), eq(edits.status, "pending")))
    .returning();
  approved.sort((x, y) => x.id - y.id);
  const guarded = (edit: (typeof approved)[number]) => edit.bus_id != null && (edit.fill_only || edit.user_id.startsWith("agent:"));
  const busIds = [...new Set(approved.filter(guarded).map((edit) => edit.bus_id!))];
  const current = new Map((busIds.length ? await selectBuses(tx).where(inArray(buses.id, busIds)) : []).map((bus) => [bus.id, bus]));
  const skipped: number[] = [];
  for (const edit of approved) {
    const changes = JSON.parse(edit.changes) as BusChanges;
    const bus = edit.bus_id == null ? undefined : current.get(edit.bus_id);
    if (guarded(edit) && (!bus || filledConflicts(edit, bus).length)) {
      skipped.push(edit.id);
      continue;
    }
    const busId = await applyChanges(edit.bus_id, changes, tx);
    if (edit.bus_id == null) await tx.update(edits).set({ bus_id: busId }).where(eq(edits.id, edit.id));
    if (bus) {
      const filled = Object.fromEntries(Object.entries(changes).map(([field, value]) => [field, value?.trim() || null]));
      current.set(bus.id, { ...bus, ...filled });
    }
  }
  if (skipped.length) await tx.update(edits).set({ status: "pending" }).where(inArray(edits.id, skipped));
}

async function approve(editIds: number[], photoIds: number[]): Promise<void> {
  if (editIds.length === 0 && photoIds.length === 0) return;
  await writeTransaction(async (tx) => {
    if (photoIds.length) {
      await tx.update(photos).set({ status: "approved" }).where(and(inArray(photos.id, photoIds), eq(photos.status, "pending")));
    }
    await approveEdits(tx, editIds);
  });
}

async function reject(editIds: number[], photoIds: number[]): Promise<void> {
  const db = await getDb();
  const [, rejected] = await db.batch([
    db.update(edits).set({ status: "rejected" }).where(and(inArray(edits.id, editIds), eq(edits.status, "pending"))),
    db
      .update(photos)
      .set({ status: "rejected" })
      .where(and(inArray(photos.id, photoIds), eq(photos.status, "pending")))
      .returning({ file_key: photos.file_key }),
  ]);
  await deleteUploads(fileKeys(rejected));
}

function revalidateQueue(): void {
  updateTag(BUS_DATA_TAG);
  revalidatePath("/[lang]/missing", "page");
  revalidatePath("/[lang]/admin", "page");
}

export async function reviewEdit(formData: FormData): Promise<void> {
  await requireAdmin();
  const ids = formIds(formData, "id");
  await (formData.get("decision") === "approve" ? approve(ids, []) : reject(ids, []));
  revalidateQueue();
}

export async function reviewPhoto(formData: FormData): Promise<void> {
  await requireAdmin();
  const ids = formIds(formData, "id");
  await (formData.get("decision") === "approve" ? approve([], ids) : reject([], ids));
  revalidateQueue();
}

export async function reviewSelected(formData: FormData): Promise<void> {
  await requireAdmin();
  const editIds = formIds(formData, "edit");
  const photoIds = formIds(formData, "photo");
  const decision = formData.get("decision");
  if (decision === "reject") {
    await reject(editIds, photoIds);
  } else if (decision === "approve") {
    try {
      await approve(editIds, photoIds);
    } catch (error) {
      console.error("Bulk approval failed, approving one at a time", error);
      await approve([], photoIds);
      for (const id of editIds.toSorted((a, b) => a - b)) {
        try {
          await approve([id], []);
        } catch (failure) {
          console.error(`Could not approve edit ${id}`, failure);
        }
      }
    }
  }
  revalidateQueue();
}

export async function banSelected(formData: FormData): Promise<void> {
  await requireAdmin();
  const lang = formData.get("lang") === "sv" ? "sv" : "en";
  const db = await getDb();
  const editors = await db.selectDistinct({ id: edits.user_id }).from(edits).where(inArray(edits.id, formIds(formData, "edit")));
  const uploaders = await db.selectDistinct({ id: photos.user_id }).from(photos).where(inArray(photos.id, formIds(formData, "photo")));
  const users = [...new Set([...editors, ...uploaders].map((row) => row.id))].filter((id) => !id.startsWith("agent:") && !isAdmin(id));
  const query = new URLSearchParams(users.map((id) => ["user", id]));
  redirect(`/${lang}/admin/ban?${query}`);
}

export async function banUser(formData: FormData): Promise<void> {
  await requireAdmin();
  const userIds = [...new Set(formData.getAll("user_id").map(String))].filter(Boolean);
  const lang = formData.get("lang") === "sv" ? "sv" : "en";
  if (userIds.length === 0 || userIds.some((id) => isAdmin(id) || id.startsWith("agent:"))) throw new Error("Not allowed");
  const clerk = await clerkClient();
  const bannedAt = new Date().toISOString();
  for (const userId of userIds) {
    await clerk.users.banUser(userId);
    await clerk.users.updateUserMetadata(userId, { privateMetadata: { bannedAt } });
  }
  const db = await getDb();
  const [, rejected] = await db.batch([
    db.update(edits).set({ status: "rejected" }).where(and(inArray(edits.user_id, userIds), eq(edits.status, "pending"))),
    db
      .update(photos)
      .set({ status: "rejected" })
      .where(and(inArray(photos.user_id, userIds), eq(photos.status, "pending")))
      .returning({ key: photos.file_key }),
  ]);
  await deleteUploads(rejected.flatMap((photo) => (photo.key ? [photo.key] : [])));
  revalidateQueue();
  revalidatePath("/[lang]/admin/bans", "page");
  redirect(userIds.length === 1 ? `/${lang}/admin/ban/${encodeURIComponent(userIds[0])}` : `/${lang}/admin/bans`);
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
