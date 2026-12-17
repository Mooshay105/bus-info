import type { Dictionary } from "./dictionaries";
import { DETAIL_FIELDS, type DetailField } from "@/lib/missing";
import { COUNTRIES, FIRST_REGISTERED_PATTERN, type Bus } from "@/lib/types";

/** Props for the shared set of bus form inputs. */
interface BusFieldsProps {
  /** UI strings. */
  dict: Dictionary;
  /** Current values to prefill, if editing. */
  bus?: Partial<Bus>;
}

export function BusFields({ dict, bus = {} }: BusFieldsProps) {
  const b = dict.bus;
  const input = "mt-1 w-full rounded-md border border-rule bg-surface px-3 py-2";
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block">
        {b.country}
        <select name="country" defaultValue={bus.country ?? "SE"} className={input}>
          {COUNTRIES.map((c) => (
            <option key={c} value={c}>
              {dict.countries[c]}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        {b.status}
        <select name="status" defaultValue={bus.status ?? "active"} className={input}>
          {Object.entries(b.statuses).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {bus.fleet_guessed ? (
        <label className="flex items-center gap-2 sm:col-span-2">
          <input type="checkbox" name="confirm_fleet" className="size-4" />
          {b.confirmFleet}
        </label>
      ) : null}
      <DetailInputs dict={dict} bus={bus} fields={[...DETAIL_FIELDS, "gtfs_vehicle_id"]} />
    </div>
  );
}

export function detailLabels(b: Dictionary["bus"]) {
  return {
    plate: b.plate,
    fleet_number: b.fleetNumber,
    operator_name: b.operator,
    make: b.make,
    model: b.model,
    body: b.body,
    year_built: b.yearBuilt,
    first_registered: b.firstRegistered,
    fuel: b.fuel,
    colour: b.colour,
    gtfs_vehicle_id: b.vehicleId,
  };
}

export function DetailInputs({ dict, bus = {}, fields }: BusFieldsProps & { fields: (DetailField | "gtfs_vehicle_id")[] }) {
  const labels = detailLabels(dict.bus);
  return (
    <>
      {fields.map((name) => (
        <label key={name} className="block">
          {labels[name]}
          <input
            name={name}
            defaultValue={bus[name] == null ? "" : String(bus[name])}
            pattern={name === "year_built" ? "\\d{4}" : name === "first_registered" ? FIRST_REGISTERED_PATTERN : undefined}
            placeholder={name === "first_registered" ? "2019-03" : undefined}
            maxLength={120}
            className="mt-1 w-full rounded-md border border-rule bg-surface px-3 py-2"
          />
        </label>
      ))}
    </>
  );
}
