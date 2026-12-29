import { afterAll, describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));
mock.module("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {}, revalidatePath: () => {}, updateTag: () => {} }));

const { commonsPhotos } = await import("../lib/images/commons");

/**
 * Builds one page of a Commons API response.
 * @param title File title.
 * @param description Image description from the file's metadata.
 * @returns The page entry.
 */
function page(title: string, description: string) {
  const url = `https://upload.wikimedia.org/${encodeURIComponent(title)}.jpg`;
  return {
    title,
    imageinfo: [
      {
        url,
        thumburl: url,
        descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`,
        mime: "image/jpeg",
        extmetadata: { ImageDescription: { value: description }, Artist: { value: "Someone" } },
      },
    ],
  };
}

const realFetch = globalThis.fetch;
afterAll(() => {
  globalThis.fetch = realFetch;
});

describe("commonsPhotos", () => {
  test("drops files that only match the plate once punctuation is ignored", async () => {
    globalThis.fetch = (async () =>
      Response.json({
        query: {
          pages: {
            1: page("File:2566. St. Petersburg. Sadovaya Street, 28-30.jpg", "Sadovaya Street"),
            2: page("File:Map of Sydney's Outer South-West.jpg", "Map of Sydney's Outer South-West (Macarthur)<br>(2566) St Andrews"),
            3: page("File:Busways 2566ST at Campbelltown.jpg", "Bus 2566 ST on route 870"),
          },
        },
      })) as unknown as typeof fetch;
    const photos = await commonsPhotos(["2566 ST", ""]);
    expect(photos.map((p) => p.sourceUrl)).toEqual([
      `https://commons.wikimedia.org/wiki/${encodeURIComponent("File:Busways 2566ST at Campbelltown.jpg")}`,
    ]);
  });
});
