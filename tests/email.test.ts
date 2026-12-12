import { describe, expect, test } from "bun:test";
import { escapeHtml, fieldLabel, renderAdminHtml, renderAdminText } from "../lib/email";

const counts = { edits: 2, photos: 1 };

describe("admin email", () => {
  test("shows an uploaded image inline and escapes user text", () => {
    const html = renderAdminHtml(
      { subject: "Photo", heading: "New photo", intro: "<b>Eve</b> uploaded a photo.", image: "https://x.ufs.sh/f/a\"b" },
      counts,
      "https://example.com/en/admin",
    );
    expect(html).toContain('<img src="https://x.ufs.sh/f/a&#34;b"');
    expect(html).toContain("&#60;b&#62;Eve&#60;/b&#62;");
    expect(html).not.toContain("<b>Eve</b>");
    expect(html).toContain("prefers-color-scheme: dark");
    expect(html).toContain('href="https://example.com/en/admin"');
  });

  test("text fallback lists changes with their old values", () => {
    const text = renderAdminText(
      { subject: "Fix", heading: "Fix", intro: "Ann suggested changes.", fields: [{ label: "Model", value: "Citaro", before: "Citro" }, { label: "Body", value: "" }] },
      counts,
      null,
    );
    expect(text).toContain("  Model: Citro -> Citaro");
    expect(text).toContain("  Body: (cleared)");
    expect(text).toContain("Waiting for review: 2 edits, 1 photos.");
  });

  test("links to the ban confirmation page when given one", () => {
    const email = { subject: "S", heading: "H", intro: "I", banUrl: "https://example.com/en/admin/ban/user_1" };
    expect(renderAdminHtml(email, counts, null)).toContain('href="https://example.com/en/admin/ban/user_1"');
    expect(renderAdminText(email, counts, null)).toContain("Ban this user: https://example.com/en/admin/ban/user_1");
  });

  test("helpers", () => {
    expect(fieldLabel("fleet_number")).toBe("Fleet number");
    expect(escapeHtml(`<a href='x'>&</a>`)).toBe("&#60;a href=&#39;x&#39;&#62;&#38;&#60;/a&#62;");
  });
});
