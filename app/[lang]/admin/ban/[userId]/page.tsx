import { Suspense } from "react";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { connection } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import { getUserId } from "@/lib/auth";
import { isAdmin } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { edits as editTable, photos as photoTable } from "@/db/schema";
import { fill, getDictionary, getLocale, type Dictionary, type Locale } from "../../../dictionaries";
import { banUser } from "../../../actions";
import { PendingButton } from "../../pending-button";

export default async function BanPage({ params }: PageProps<"/[lang]/admin/ban/[userId]">) {
  const lang = await getLocale();
  const dict = await getDictionary(lang);
  return (
    <div className="max-w-xl pt-8">
      <Suspense fallback={<p className="mt-6 text-muted">…</p>}>
        <Confirm lang={lang} dict={dict} params={params} />
      </Suspense>
    </div>
  );
}

async function Confirm({
  lang,
  dict,
  params,
}: {
  lang: Locale;
  dict: Dictionary;
  params: Promise<{ userId: string }>;
}) {
  await connection();
  if (!isAdmin(await getUserId())) forbidden();

  const { userId } = await params;
  const back = (
    <Link href={`/${lang}/admin`} className="mt-6 inline-block text-stop underline">
      {dict.admin.back}
    </Link>
  );
  if (isAdmin(userId)) return <><p className="mt-6">{dict.admin.banReviewer}</p>{back}</>;

  const db = await getDb();
  const [user, edits, photos] = await Promise.all([
    (await clerkClient()).users.getUser(userId).catch(() => null),
    db.$count(editTable, and(eq(editTable.user_id, userId), eq(editTable.status, "pending"))),
    db.$count(photoTable, and(eq(photoTable.user_id, userId), eq(photoTable.status, "pending"))),
  ]);
  const name = user?.username ?? user?.fullName ?? dict.admin.unknownUser;

  if (user?.banned) {
    return (
      <>
        <p className="mt-6 text-lg">{fill(dict.admin.banned, { name })}</p>
        <div className="flex flex-wrap gap-6">
          {back}
          <Link href={`/${lang}/admin/bans`} className="mt-6 inline-block text-stop underline">
            {dict.admin.bans}
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      <h1 className="text-3xl font-bold">{fill(dict.admin.banTitle, { name })}</h1>
      <p className="mt-4">{fill(dict.admin.banBody, { edits, photos })}</p>
      <form action={banUser} className="mt-6 flex flex-wrap items-center gap-4">
        <input type="hidden" name="user_id" value={userId} />
        <input type="hidden" name="lang" value={lang} />
        <PendingButton pendingLabel={dict.admin.banning} className="rounded-md border-2 border-danger px-4 py-2 font-bold text-danger disabled:opacity-60">
          {dict.admin.banConfirm}
        </PendingButton>
        <Link href={`/${lang}/admin`} className="text-stop underline">
          {dict.admin.back}
        </Link>
      </form>
    </>
  );
}
