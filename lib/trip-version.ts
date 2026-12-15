import "server-only";
import { createHash } from "node:crypto";

/**
 * Works out the account part of a trip log version, so a browser can tell whose log a version belongs to without seeing the user id.
 * @param userId Clerk user id.
 * @returns The first 16 hex digits of the id's SHA-256 hash.
 */
export function tripAccount(userId: string): string {
  return createHash("sha256").update(userId).digest("hex").slice(0, 16);
}

/**
 * Works out the version of a user's saved trip log, for the ETag and If-Match headers.
 * @param userId Clerk user id.
 * @param data Each saved trip as stored JSON, in any order. The array is sorted in place.
 * @returns A quoted ETag of the form "<account>:<hash of the log>".
 */
export function tripVersion(userId: string, data: string[]): string {
  const hash = createHash("sha256").update(JSON.stringify(userId));
  for (const row of data.sort()) hash.update("\n").update(row);
  return `"${tripAccount(userId)}:${hash.digest("hex")}"`;
}
