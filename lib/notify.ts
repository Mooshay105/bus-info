import "server-only";
import { Resend } from "resend";
import { eq } from "drizzle-orm";
import { edits as editTable, photos as photoTable } from "@/db/schema";
import { getDb } from "./db";
import { emailEnabled } from "./features";
import { renderAdminHtml, renderAdminText, type AdminEmail } from "./email";

/** Sender used when RESEND_FROM is not set. Resend only delivers it to the address that owns the Resend account. */
const DEFAULT_FROM = "Buss info <onboarding@resend.dev>";

/**
 * Builds an absolute address on the site from SITE_URL, or the Vercel production domain.
 * @param path Path starting with a slash, e.g. "/en/admin".
 * @returns The full URL, or null when the site address is unknown.
 */
export function siteUrl(path: string): string | null {
  const site = process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  return site ? `${site.replace(/\/$/, "")}${path}` : null;
}

/**
 * Emails the admins that something is waiting for review, as HTML with a plain-text fallback. Does nothing when email is not configured, and never throws.
 * @param email What was submitted.
 */
export async function notifyAdmin(email: AdminEmail): Promise<void> {
  if (!emailEnabled()) return;
  try {
    const db = await getDb();
    const [edits, photos] = await Promise.all([
      db.$count(editTable, eq(editTable.status, "pending")),
      db.$count(photoTable, eq(photoTable.status, "pending")),
    ]);
    const counts = { edits, photos };
    const review = siteUrl("/en/admin");
    const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: process.env.RESEND_FROM || DEFAULT_FROM,
      to: process.env.ADMIN_EMAIL!.split(",").map((a) => a.trim()).filter(Boolean),
      subject: `Buss info: ${email.subject}`,
      html: renderAdminHtml(email, counts, review),
      text: renderAdminText(email, counts, review),
    });
    if (error) console.error("Review email failed:", error.message);
  } catch (error) {
    console.error("Review email failed:", error instanceof Error ? error.message : error);
  }
}
