import Link from "next/link";
import { SignInButton } from "@clerk/nextjs";
import { getUserId } from "@/lib/auth";
import { authEnabled } from "@/lib/features";
import { isAdmin } from "@/lib/admin";
import { HeaderNavigation } from "./header-navigation";
import { AccountButton } from "./language-switch";

type Props = {
  lang: string;
  name: string;
  signIn: string;
  review: string;
  children: React.ReactNode;
};

export async function HeaderAccount({ lang, name, signIn, review, children }: Props) {
  const enabled = authEnabled();
  const userId = enabled ? await getUserId() : null;
  const account = userId ? (
    <AccountButton lang={lang} />
  ) : enabled ? (
    <SignInButton mode="modal">
      <button className="rounded-md bg-ink px-3 py-1.5 text-street">{signIn}</button>
    </SignInButton>
  ) : null;

  return (
    <HeaderNavigation lang={lang} name={name} account={account}>
      {children}
      {userId && isAdmin(userId) && (
        <Link href={`/${lang}/admin`} className="text-stop underline-offset-4 hover:underline">
          {review}
        </Link>
      )}
    </HeaderNavigation>
  );
}
