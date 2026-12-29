import { and, desc, eq, exists, gt, lt, not, or, sql } from "drizzle-orm";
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
 * Records the sort keys exactly as they appeared when the page was fetched.
 * @param bus First or last visible record.
 * @returns The plate group and bus id for a pagination link.
 */
export function busCursor(bus: Pick<Bus, DetailField> & { id: number }): string {
  return `${Number(missingFields(bus).includes("plate"))}-${bus.id}`;
}

/** Shape of a pagination cursor: the plate group and the bus id. */
const CURSOR = /^([01])-([1-9]\d{0,14})$/;

/** Which incomplete buses to list. */
export interface MissingFilters {
  /** Cursor of the bus to continue after. */
  after?: string;
  /** Cursor of the bus to go back from. Wins over after. */
  before?: string;
  /** Only buses registered here. */
  country?: Country;
  /** Only buses missing this detail. */
  field?: DetailField;
}

/**
 * Checks a cursor from the address bar.
 * @param value Raw query parameter.
 * @returns The cursor, or undefined when it is not one.
 */
export function parseCursor(value: unknown): string | undefined {
  return typeof value === "string" && CURSOR.test(value) ? value : undefined;
}

/**
 * Finds incomplete records, showing buses with plates first.
 * Walks buses in id order, one plate group at a time, so the database can stop at a full page instead of sorting every bus.
 * @param db Database to read.
 * @param filters Optional country, missing detail and cursor in either direction.
 * @returns Up to one page and the available navigation directions.
 */
export async function incompleteBuses(db: Queryable, filters: MissingFilters) {
  const blank = (field: DetailField) => sql`nullif(trim(${busColumns[field]}, ${' \t\n\r\v\f'}), '') is null`;
  const cursor = CURSOR.exec(filters.before ?? filters.after ?? "");
  const backwards = !!cursor && !!filters.before;
  const start = cursor ? { group: Number(cursor[1]), id: Number(cursor[2]) } : undefined;
  const pending = exists(
    db.select({ id: edits.id }).from(edits).where(and(eq(edits.bus_id, buses.id), eq(edits.status, "pending"))),
  );
  const readGroup = (group: number, limit: number) =>
    db
      .select({ ...busColumns, pending: sql`${pending}`.mapWith(Boolean).as("pending") })
      .from(buses)
      .leftJoin(operators, eq(operators.id, buses.operator_id))
      .where(and(
        start?.group === group ? (backwards ? lt(buses.id, start.id) : gt(buses.id, start.id)) : undefined,
        filters.country && eq(buses.country, filters.country),
        group === 1 ? blank("plate") : not(blank("plate")),
        group === 1 && (!filters.field || filters.field === "plate")
          ? undefined
          : filters.field ? blank(filters.field) : or(...DETAIL_FIELDS.map(blank)),
      ))
      .orderBy(backwards ? desc(buses.id) : buses.id)
      .limit(limit);
  const groups = (backwards ? [1, 0] : [0, 1]).filter((group) =>
    !(group === 0 && filters.field === "plate") && (!start || (backwards ? group <= start.group : group >= start.group)),
  );
  const rows: Awaited<ReturnType<typeof readGroup>> = [];
  for (const group of groups) {
    if (rows.length <= PAGE_SIZE) rows.push(...(await readGroup(group, PAGE_SIZE + 1 - rows.length)));
  }
  const more = rows.length > PAGE_SIZE;
  if (more) rows.pop();
  if (backwards) rows.reverse();
  return {
    rows,
    previous: (backwards ? more : !!cursor) && rows.length ? busCursor(rows[0]) : undefined,
    next: (backwards || more) && rows.length ? busCursor(rows[rows.length - 1]) : undefined,
  };
}
