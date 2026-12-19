import { Suspense } from "react";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { connection } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { and, eq, inArray } from "drizzle-orm";
import { getUserId } from "@/lib/auth";
import { isAdmin } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { edits as editTable, photos as photoTable } from "@/db/schema";
import { fill, getDictionary, getLocale, type Dictionary, type Locale } from "../../dictionaries";
import { banUser } from "../../actions";
import { PendingButton } from "../pending-button";

export default async function BulkBanPage({ searchParams }: PageProps<"/[lang]/admin/ban">) {
  const lang = await getLocale();
  const dict = await getDictionary(lang);
  return (
    <div className="max-w-xl pt-8">
      <Suspense fallback={<p className="mt-6 text-muted">…</p>}>
        <Confirm lang={lang} dict={dict} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Confirm({
  lang,
  dict,
  searchParams,
}: {
  lang: Locale;
  dict: Dictionary;
  searchParams: PageProps<"/[lang]/admin/ban">["searchParams"];
}) {
  await connection();
  if (!isAdmin(await getUserId())) forbidden();

  const raw = (await searchParams).user;
  const ids = [...new Set([raw ?? []].flat())].filter((id) => id && !id.startsWith("agent:") && !isAdmin(id)).slice(0, 100);
  const back = (
    <Link href={`/${lang}/admin`} className="text-stop underline">
      {dict.admin.back}
    </Link>
  );
  if (ids.length === 0) {
    return (
      <>
        <p className="mt-6">{dict.admin.bulkBanNone}</p>
        <div className="mt-6">{back}</div>
      </>
    );
  }

  const db = await getDb();
  const [users, edits, photos] = await Promise.all([
    (await clerkClient()).users.getUserList({ userId: ids, limit: 100 }).then((page) => page.data).catch(() => []),
    db.$count(editTable, and(inArray(editTable.user_id, ids), eq(editTable.status, "pending"))),
    db.$count(photoTable, and(inArray(photoTable.user_id, ids), eq(photoTable.status, "pending"))),
  ]);
  const byId = new Map(users.map((user) => [user.id, user]));

  return (
    <>
      <h1 className="text-3xl font-bold">{fill(dict.admin.bulkBanTitle[new Intl.PluralRules(lang === "sv" ? "sv-SE" : "en-GB").select(ids.length) === "one" ? "one" : "other"], { n: ids.length })}</h1>
      <p className="mt-4">{fill(dict.admin.bulkBanBody, { edits, photos })}</p>
      <ul className="mt-4 divide-y divide-rule border-y border-rule">
        {ids.map((id) => {
          const user = byId.get(id);
          return (
            <li key={id} className="py-2">
              <p className="font-bold">
                {user?.username ?? user?.fullName ?? dict.admin.unknownUser}
              </p>
              <p className="text-sm break-all text-muted">{id}</p>
            </li>
          );
        })}
      </ul>
      <form action={banUser} className="mt-6 flex flex-wrap items-center gap-4">
        {ids.map((id) => (
          <input key={id} type="hidden" name="user_id" value={id} />
        ))}
        <input type="hidden" name="lang" value={lang} />
        <PendingButton pendingLabel={dict.admin.banning} className="rounded-md border-2 border-danger px-4 py-2 font-bold text-danger disabled:opacity-60">
          {dict.admin.bulkBanConfirm}
        </PendingButton>
        {back}
      </form>
    </>
  );
}
