import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { SignInButton } from "@clerk/nextjs";
import { getUserId } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { authEnabled } from "@/lib/features";
import { DETAIL_FIELDS, incompleteBuses, missingFields } from "@/lib/missing";
import { formatPlate } from "@/lib/normalize";
import { COUNTRIES } from "@/lib/types";
import { suggestMissing } from "../actions";
import { DetailInputs, detailLabels } from "../bus-fields";
import { BusForm } from "../bus-form";
import { getDictionary, getLocale } from "../dictionaries";
import { Plate } from "../plate";
import { busPath } from "@/lib/feeds/routes";

export async function generateMetadata() {
  return { title: (await getDictionary()).missing.title };
}

export default async function MissingPage({ searchParams }: PageProps<"/[lang]/missing">) {
  const { missing } = await getDictionary();
  return (
    <div className="pt-8">
      <h1 className="text-3xl font-bold">{missing.title}</h1>
      <p className="mt-3 max-w-[68ch] text-lg">{missing.help}</p>
      <Suspense fallback={<p className="mt-8 text-muted">…</p>}>
        <Queue searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Queue({ searchParams }: Pick<PageProps<"/[lang]/missing">, "searchParams">) {
  await connection();
  const lang = await getLocale();
  const dict = await getDictionary(lang);
  const m = dict.missing;
  const labels = detailLabels(dict.bus);
  const params = await searchParams;
  const country = COUNTRIES.find((c) => c === params.country);
  const field = DETAIL_FIELDS.find((f) => f === params.field);
  const before = typeof params.before === "string" ? params.before : undefined;
  const after = typeof params.after === "string" ? params.after : undefined;
  const [{ rows, previous, next }, userId] = await Promise.all([
    incompleteBuses(await getDb(), { country, field, before, after }),
    getUserId(),
  ]);
  const path = `/${lang}/missing`;
  const filtered = `${path}?country=${country ?? ""}&field=${field ?? ""}`;
  const select = "mt-1 block w-full rounded-md border border-rule bg-surface px-3 py-2";
  return (
    <>
      <form action={path} key={`${country}-${field}`} className="my-7 flex flex-wrap items-end gap-3">
        <label className="grow">
          {dict.bus.country}
          <select className={select} name="country" defaultValue={country ?? ""}>
            <option value="">{m.all}</option>
            {COUNTRIES.map((c) => <option key={c} value={c}>{dict.countries[c]}</option>)}
          </select>
        </label>
        <label className="grow">
          {m.field}
          <select className={select} name="field" defaultValue={field ?? ""}>
            <option value="">{m.any}</option>
            {DETAIL_FIELDS.map((f) => <option key={f} value={f}>{labels[f]}</option>)}
          </select>
        </label>
        <button className="rounded-md bg-ink px-5 py-2 text-street">{m.filter}</button>
      </form>
      {!authEnabled() && <p className="mb-4 text-muted">{m.off}</p>}
      {rows.length === 0 && <p>{m.empty}</p>}
      <ul className="divide-y divide-rule border-y border-rule">
        {rows.map((bus) => {
          const fields = missingFields(bus);
          const plate = bus.plate?.trim();
          const query = plate && `${formatPlate(plate, bus.country)} ${bus.country === "SE" ? "buss" : "bus"} ${bus.country}`;
          const known = [bus.make, bus.model, bus.year_built].filter(Boolean).join(" ");
          return (
            <li key={bus.id} className="py-5">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <Link href={busPath(lang, bus)} prefetch={false} className="flex flex-wrap items-center gap-3 hover:underline">
                  {plate && <Plate plate={plate} country={bus.country} small />}
                  {bus.fleet_number ? (
                    <span className="font-bold">
                      {dict.bus.fleetNumber} {bus.fleet_number} {bus.fleet_guessed ? dict.bus.fleetGuessedShort : ""}
                    </span>
                  ) : !plate && <strong>{bus.gtfs_vehicle_id || `#${bus.id}`}</strong>}
                  <span>{bus.operator_name ?? dict.bus.unknownOperator} · {dict.countries[bus.country]}</span>
                </Link>
                {query && (
                  <a href={`https://www.google.com/search?q=${encodeURIComponent(query)}`} target="_blank" rel="noreferrer"
                    className="text-stop underline underline-offset-4 sm:ml-auto">
                    {m.search}<span className="sr-only"> {plate}</span>
                  </a>
                )}
              </div>
              {known && <p className="mt-2">{known}</p>}
              <p className="mt-2 text-muted">
                <span className="font-bold">{m.missing} ({fields.length})</span> · {fields.map((f) => labels[f]).join(", ")}
              </p>
              {bus.pending && <p className="mt-1 text-sm font-bold">{m.pending}</p>}
              {userId ? (
                <details className="mt-3">
                  <summary className="w-fit cursor-pointer font-bold text-stop">{m.edit}</summary>
                  <BusForm action={suggestMissing.bind(null, bus.id)} submit={dict.bus.send} sent={dict.bus.sent} required={m.required}>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      <DetailInputs dict={dict} fields={fields} />
                    </div>
                  </BusForm>
                </details>
              ) : authEnabled() && (
                <SignInButton mode="modal">
                  <button className="mt-3 font-bold text-stop hover:underline">{dict.bus.editSignIn}</button>
                </SignInButton>
              )}
            </li>
          );
        })}
      </ul>
      {(previous || next || (!rows.length && (before || after))) && (
        <nav className="mt-6 flex items-center justify-between text-stop">
          <span>{previous && <Link href={`${filtered}&before=${previous}`}>{m.previous}</Link>}</span>
          {!rows.length && <Link href={filtered}>{m.first}</Link>}
          <span>{next && <Link href={`${filtered}&after=${next}`}>{m.next}</Link>}</span>
        </nav>
      )}
    </>
  );
}
