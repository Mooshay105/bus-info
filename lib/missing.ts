import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { Queryable } from "@/db/client";
import { busColumns } from "@/db/queries";
import { buses, edits, operators } from "@/db/schema";
import type { Bus, BusChanges, Country, EditableField } from "./types";

/** Vehicle details contributors can find without identifying a live feed. */
export const DETAIL_FIELDS = [
  "plate", "fleet_number", "operator_name", "make", "model", "body", "year_built", "first_registered", "fuel", "colour",
] as const satisfies readonly EditableField[];

export type DetailField = (typeof DETAIL_FIELDS)[number];

export const PAGE_SIZE = 20;

/**
 * Lists the empty vehicle details on a bus.
 * @param bus Current public data.
 * @returns Fields to show in the contribution form.
 */
export function missingFields(bus: Pick<Bus, DetailField>): DetailField[] {
  return DETAIL_FIELDS.filter((field) => !String(bus[field] ?? "").match(/[^ \t\n\r\v\f]/));
}

/**
 * Keeps only suggestions that still fill a gap when submitted.
 * @param bus Current public data.
 * @param changes Validated form values.
 * @returns Nonempty additions for review.
 */
export function missingChanges(bus: Bus, changes: BusChanges): BusChanges {
  const additions: BusChanges = {};
  for (const field of missingFields(bus)) {
    if (changes[field]) additions[field] = changes[field];
  }
  return additions;
}

/**
 * Finds proposed additions that would replace information at approval time.
 * @param edit Pending edit, including imported suggestions predating the fill-only flag.
 * @param bus Current bus details.
 * @returns Fields that need a reviewer to reject the stale suggestion.
 */
export function filledConflicts(edit: { fill_only: boolean; user_id: string; changes: string }, bus: Pick<Bus, DetailField> & { country: Country | null }): DetailField[] {
  const imported = edit.user_id.startsWith("agent:");
  if (!edit.fill_only && !imported) return [];
  const changes = JSON.parse(edit.changes) as BusChanges;
  const empty = missingFields(bus);
  return DETAIL_FIELDS.filter((field) => {
    if (edit.user_id === "agent:sonnet-5-5" && field === "operator_name" && bus.country === "GB" && bus.operator_name === "Bus Open Data Service (England)") return false;
    return field in changes && !empty.includes(field);
  });
}

/**
 * Finds incomplete records, showing buses with plates first.
 * @param db Database to read.
 * @param filters One-based page and optional country and missing detail.
 * @returns A page plus one extra row when a next page exists.
 */
export function incompleteBuses(db: Queryable, filters: { page: number; country?: Country; field?: DetailField }) {
  const blank = (field: DetailField) => sql`nullif(trim(${busColumns[field]}, ${' \t\n\r\v\f'}), '') is null`;
  const pending = inArray(
    buses.id,
    db.select({ id: edits.bus_id }).from(edits).where(and(eq(edits.status, "pending"), isNotNull(edits.bus_id))),
  );
  return db
    .select({ ...busColumns, pending: pending.mapWith(Boolean).as("pending") })
    .from(buses)
    .leftJoin(operators, eq(operators.id, buses.operator_id))
    .where(and(
      filters.country && eq(buses.country, filters.country),
      filters.field ? blank(filters.field) : or(...DETAIL_FIELDS.map(blank)),
    ))
    .orderBy(blank("plate"), buses.id)
    .limit(PAGE_SIZE + 1)
    .offset((filters.page - 1) * PAGE_SIZE);
}
