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
export function missingFields(bus: Bus): DetailField[] {
  return DETAIL_FIELDS.filter((field) => !String(bus[field] ?? "").trim());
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
 * Finds incomplete records, prioritising plates without pending edits.
 * @param db Database to read.
 * @param filters One-based page and optional country and missing detail.
 * @returns A page plus one extra row when a next page exists.
 */
export function incompleteBuses(db: Queryable, filters: { page: number; country?: Country; field?: DetailField }) {
  const blank = (field: DetailField) => sql`nullif(trim(${busColumns[field]}), '') is null`;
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
    .orderBy(blank("plate"), sql`pending`, buses.id)
    .limit(PAGE_SIZE + 1)
    .offset((filters.page - 1) * PAGE_SIZE);
}
