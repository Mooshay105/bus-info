import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { connection } from "next/server";
import { Plate } from "../plate";
import { getUserId } from "@/lib/auth";
import { getDictionary, getLocale, type Dictionary, type Locale } from "../dictionaries";
import { reviewEdit, reviewPhoto } from "../actions";
import { isAdmin } from "@/lib/admin";
import { asc, eq, like } from "drizzle-orm";
import { databaseHost, getDb } from "@/lib/db";
import { filledConflicts } from "@/lib/missing";
import { busColumns } from "@/db/queries";
import { buses, edits as editTable, operators, photos as photoTable } from "@/db/schema";

export default async function AdminPage() {
  const lang = await getLocale();
  const dict = await getDictionary(lang);
  return (
    <div className="pt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h1 className="text-3xl font-bold">{dict.admin.title}</h1>
        <Link href={`/${lang}/admin/bans`} className="text-stop underline">
          {dict.admin.bans}
        </Link>
      </div>
      <Suspense fallback={<p className="mt-6 text-muted">…</p>}>
        <Queue lang={lang} dict={dict} />
      </Suspense>
    </div>
  );
}

function Decide({
  id,
  userId,
  lang,
  action,
  blocked = false,
  dict,
}: {
  id: number;
  userId: string;
  lang: Locale;
  blocked?: boolean;
  action: (formData: FormData) => Promise<void>;
  dict: Dictionary;
}) {
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <button disabled={blocked} name="decision" value="approve" className="rounded-md bg-ink px-3 py-1.5 text-street disabled:opacity-40">
        {dict.admin.approve}
      </button>
      <button name="decision" value="reject" className="rounded-md border border-ink px-3 py-1.5">
        {dict.admin.reject}
      </button>
      {!userId.startsWith("agent:") && !isAdmin(userId) && (
        <Link href={`/${lang}/admin/ban/${encodeURIComponent(userId)}`} className="px-2 text-sm text-danger underline">
          {dict.admin.ban}
        </Link>
      )}
    </form>
  );
}

async function Queue({ lang, dict }: { lang: Locale; dict: Dictionary }) {
  // The review queue is per-request data: never run these queries during the build's prerender.
  await connection();

  const userId = await getUserId();
  if (!isAdmin(userId)) forbidden();

  const db = await getDb();
  const [pending, photos] = await Promise.all([
    db
      .select({
        id: editTable.id,
        bus_id: editTable.bus_id,
        bus: busColumns,
        fill_only: editTable.fill_only,
        author: editTable.author,
        user_id: editTable.user_id,
        changes: editTable.changes,
        created_at: editTable.created_at,
      })
      .from(editTable)
      .leftJoin(buses, eq(buses.id, editTable.bus_id))
      .leftJoin(operators, eq(operators.id, buses.operator_id))
      .where(eq(editTable.status, "pending"))
      .orderBy(like(editTable.user_id, "agent:%"), asc(editTable.id))
      .limit(100),
    db
      .select({ id: photoTable.id, bus_id: photoTable.bus_id, url: photoTable.url, author: photoTable.author, user_id: photoTable.user_id })
      .from(photoTable)
      .where(eq(photoTable.status, "pending"))
      .orderBy(asc(photoTable.id))
      .limit(100),
  ]);

  const edits = pending.map((edit) => ({
    ...edit,
    conflicts: edit.bus_id != null && edit.bus ? filledConflicts(edit, edit.bus) : [],
  }));
  const database = <p className="mt-2 break-all text-sm text-muted">{dict.admin.database.replace("{host}", databaseHost())}</p>;
  if (edits.length === 0 && photos.length === 0) {
    return (
      <>
        {database}
        <p className="mt-6 text-muted">{dict.admin.empty}</p>
      </>
    );
  }

  return (
    <>
      {database}
      <div className="mt-8 space-y-12">
        {edits.length > 0 && (
          <section>
            <h2 className="text-xl font-bold">{dict.admin.edits}</h2>
            <ul className="mt-4 divide-y divide-rule border-y border-rule">
              {edits.map((edit) => (
                <li key={edit.id} className="flex flex-wrap items-start justify-between gap-4 py-4">
                  <div>
                    <p className="font-bold">
                      {edit.bus_id == null ? (
                        dict.admin.newBus
                      ) : (
                        <Link href={`/${lang}/bus/${edit.bus_id}`} className="text-stop underline">
                          {edit.bus?.plate && edit.bus.country && <Plate plate={edit.bus.plate} country={edit.bus.country} small />} #{edit.bus_id}
                        </Link>
                      )}
                      <span className="font-normal text-muted"> {edit.author ?? ""} {edit.created_at}</span>
                    </p>
                    {edit.conflicts.length > 0 && (
                      <p className="mt-2 text-danger">{dict.admin.conflict} {edit.conflicts.join(", ")}</p>
                    )}
                    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 text-sm">
                      {Object.entries(JSON.parse(edit.changes) as Record<string, string>).map(([field, value]) => (
                        <div key={field} className="contents">
                          <dt className="text-muted">{field}</dt>
                          <dd>{value === "" ? "∅" : value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                  <Decide blocked={edit.conflicts.length > 0} id={Number(edit.id)} userId={edit.user_id} lang={lang} action={reviewEdit} dict={dict} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {photos.length > 0 && (
          <section>
            <h2 className="text-xl font-bold">{dict.admin.photos}</h2>
            <ul className="mt-4 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {photos.map((photo) => (
                <li key={photo.id} className="space-y-2">
                  <Image src={photo.url} alt="" width={600} height={450} className="aspect-[4/3] w-full rounded-md object-cover" />
                  <p className="text-sm text-muted">
                    <Link href={`/${lang}/bus/${photo.bus_id}`} className="text-stop underline">
                      #{photo.bus_id}
                    </Link>{" "}
                    {photo.author ?? ""}
                  </p>
                  <Decide id={Number(photo.id)} userId={photo.user_id} lang={lang} action={reviewPhoto} dict={dict} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
