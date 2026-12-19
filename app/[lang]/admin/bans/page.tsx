import { Suspense } from "react";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { connection } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import type { User } from "@clerk/nextjs/server";
import { getUserId } from "@/lib/auth";
import { isAdmin } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { edits as editTable, photos as photoTable } from "@/db/schema";
import { fill, getDictionary, getLocale, type Dictionary, type Locale } from "../../dictionaries";
import { unbanUser } from "../../actions";
import { PendingButton } from "../pending-button";

export default async function BansPage() {
  const lang = await getLocale();
  const dict = await getDictionary(lang);
  return (
    <div className="pt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h1 className="text-3xl font-bold">{dict.admin.bans}</h1>
        <Link href={`/${lang}/admin`} className="text-stop underline">
          {dict.admin.back}
        </Link>
      </div>
      <Suspense fallback={<p className="mt-6 text-muted">…</p>}>
        <BannedList lang={lang} dict={dict} />
      </Suspense>
    </div>
  );
}

async function bannedContributors(): Promise<User[]> {
  const db = await getDb();
  const ids = [
    ...new Set(
      (
        await Promise.all([
          db.selectDistinct({ id: editTable.user_id }).from(editTable),
          db.selectDistinct({ id: photoTable.user_id }).from(photoTable),
        ])
      )
        .flat()
        .map((row) => row.id),
    ),
  ];
  const clerk = await clerkClient();
  const pages = await Promise.all(
    Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) =>
      clerk.users.getUserList({ userId: ids.slice(i * 100, (i + 1) * 100), limit: 100 }),
    ),
  );
  return pages.flatMap((page) => page.data).filter((user) => user.banned);
}

async function BannedList({ lang, dict }: { lang: Locale; dict: Dictionary }) {
  await connection();
  if (!isAdmin(await getUserId())) forbidden();

  const users = await bannedContributors();
  if (users.length === 0) return <p className="mt-6 text-muted">{dict.admin.bansEmpty}</p>;
  const date = new Intl.DateTimeFormat(lang === "sv" ? "sv-SE" : "en-GB", { dateStyle: "medium" });

  return (
    <>
      <p className="mt-4 text-muted">{dict.admin.bansNote}</p>
      <ul className="mt-6 divide-y divide-rule border-y border-rule">
        {users.map((user) => {
          const bannedAt = user.privateMetadata.bannedAt;
          return (
            <li key={user.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
              <div className="min-w-0">
                <p className="font-bold">{user.username ?? user.fullName ?? user.id}</p>
                <p className="text-sm break-all text-muted">
                  {user.id}
                  {typeof bannedAt === "string" && <> · {fill(dict.admin.bannedOn, { date: date.format(new Date(bannedAt)) })}</>}
                </p>
              </div>
              <form action={unbanUser}>
                <input type="hidden" name="user_id" value={user.id} />
                <PendingButton pendingLabel={dict.admin.unbanning} className="rounded-md border border-ink px-3 py-1.5 disabled:opacity-60">
                  {dict.admin.unban}
                </PendingButton>
              </form>
            </li>
          );
        })}
      </ul>
    </>
  );
}
