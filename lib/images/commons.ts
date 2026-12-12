import "server-only";
import { cacheLife } from "next/cache";
import type { Photo } from "../types";

/** Shape of the parts of a Wikimedia Commons API response this site reads. */
interface CommonsResponse {
  query?: {
    pages?: Record<
      string,
      {
        title: string;
        index?: number;
        imageinfo?: {
          url: string;
          thumburl?: string;
          descriptionurl: string;
          mime?: string;
          extmetadata?: Record<string, { value: string } | undefined>;
        }[];
      }
    >;
  };
}

/**
 * Removes the query string, such as tracking parameters, from a Commons image URL.
 * @param url Image URL from the Commons API.
 * @returns The URL without its query string.
 */
function withoutQuery(url: string): string {
  return url.split("?")[0];
}

/** Named HTML entities that appear in Commons metadata, and the characters they stand for. */
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/**
 * Strips HTML tags from a Commons metadata value and decodes its entities, such as "&amp;" in an author's name.
 * @param html Value that may contain markup.
 * @returns Plain text.
 */
function plain(html: string | undefined): string {
  return (html ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (entity, dec?: string, hex?: string, name?: string) => {
      const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : NaN;
      if (Number.isInteger(code)) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
      return ENTITIES[name!.toLowerCase()] ?? entity;
    })
    .trim();
}

/**
 * Builds a pattern that finds a search term as written, so "2566 ST" matches "2566 ST", "2566ST" or "2566-ST"
 * but not "2566. St. Petersburg" or "(2566) St Andrews", which Commons search treats as the same phrase.
 * @param term Search term, such as a plate or "operator + fleet number".
 * @returns Case-insensitive pattern for the term with only spaces, hyphens or underscores between its words.
 */
function termPattern(term: string): RegExp {
  const words = term.match(/[\p{L}\p{N}]+/gu) ?? [];
  return new RegExp(`(?<![\\p{L}\\p{N}])${words.join("[\\s_-]*")}(?![\\p{L}\\p{N}])`, "iu");
}

/**
 * Runs one Wikimedia Commons image search, cached for a day.
 * Keeps only files whose title or description contains one of the terms as written.
 * Throws when the request fails, so a failure is not cached as "no photos".
 * @param terms Search terms, OR-ed together.
 * @returns Up to 8 photos with attribution.
 */
async function searchCommons(terms: string[]): Promise<Photo[]> {
  "use cache";
  cacheLife("days");
  const patterns = terms.map(termPattern);
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: terms.map((t) => `"${t}"`).join(" OR "),
    gsrnamespace: "6",
    gsrlimit: "20",
    prop: "imageinfo",
    iiprop: "url|mime|extmetadata",
    iiurlwidth: "800",
  });
  const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
    headers: { "User-Agent": "buss-info/0.1 (bus lookup site)" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`Commons answered HTTP ${res.status}`);
  const body = (await res.json()) as CommonsResponse;
  const pages = Object.values(body.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const photos = pages.flatMap((page) => {
    const info = page.imageinfo?.[0];
    if (!info || !/^image\/(jpeg|png|webp)$/.test(info.mime ?? "")) return [];
    const text = `${page.title} ${plain(info.extmetadata?.ImageDescription?.value)}`;
    if (!patterns.some((p) => p.test(text))) return [];
    return [
      {
        url: withoutQuery(info.url),
        thumb: withoutQuery(info.thumburl ?? info.url),
        sourceUrl: info.descriptionurl,
        author: plain(info.extmetadata?.Artist?.value) || "Wikimedia Commons",
        licence: plain(info.extmetadata?.LicenseShortName?.value) || null,
        origin: "commons" as const,
      },
    ];
  });
  return photos.slice(0, 8);
}

/**
 * Searches Wikimedia Commons for photos of a bus.
 * @param terms Search phrases, e.g. the plate and "fleet number + operator"; each is quoted and OR-ed, and a photo must mention one as written.
 * @returns Up to 8 photos with attribution; empty when nothing matches or the search fails.
 */
export async function commonsPhotos(terms: string[]): Promise<Photo[]> {
  const phrases = terms.map((t) => t.replace(/"/g, "").trim()).filter((t) => t.length >= 3 && /[\p{L}\p{N}]/u.test(t));
  if (phrases.length === 0) return [];
  try {
    return await searchCommons(phrases);
  } catch {
    return [];
  }
}
