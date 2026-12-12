/** One row of the details table in an admin email. */
export interface EmailField {
  /** Name of the field, shown on the left. */
  label: string;
  /** New or submitted value. An empty string is shown as "(cleared)". */
  value: string;
  /** Value before the change, shown struck through when it is set and differs. */
  before?: string | null;
}

/** Content of an email sent to the admins. */
export interface AdminEmail {
  /** Subject line, without the site prefix. */
  subject: string;
  /** Large heading at the top of the card. */
  heading: string;
  /** One sentence under the heading saying who did what. */
  intro: string;
  /** Submitted values, shown as a table. */
  fields?: EmailField[];
  /** Public URL of an image to show inline. */
  image?: string;
  /** Short note under the details. */
  note?: string;
  /** Link to the bus the submission is about. */
  busUrl?: string | null;
  /** Link to the page that confirms banning the submitter. */
  banUrl?: string | null;
}

/** Counts shown in the footer of an admin email. */
export interface PendingCounts {
  /** Edits waiting for review. */
  edits: number;
  /** Photos waiting for review. */
  photos: number;
}

/** Colours of the email in light mode, matching the site's palette. */
const LIGHT = { page: "#f2f4f3", card: "#ffffff", ink: "#1b1f24", muted: "#5f6b76", rule: "#d5dadd", link: "#1d5ba6", soft: "#f6f7f7", danger: "#b42318" };

/** Colours of the email in dark mode, matching the site's dark palette. */
const DARK = { page: "#191c1f", card: "#23272b", ink: "#e6eaec", muted: "#9ba6ae", rule: "#353b41", link: "#8bb8f0", soft: "#1d2024", danger: "#ff8a7a" };

/** Colours of the destination-sign header, the same in both modes. */
const SIGN = { housing: "#26292d", edge: "#3a3f45", led: "#ffb21a" };

/** Font stack for the body text. */
const FONT = "'Atkinson Hyperlegible Next','Atkinson Hyperlegible',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/**
 * Escapes text for use inside HTML text and attribute values.
 * @param text Raw text.
 * @returns The text with &, <, >, " and ' replaced by entities.
 */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * Turns a field name like "fleet_number" into a label like "Fleet number".
 * @param field Field name in snake_case.
 * @returns The label with the first letter capitalised.
 */
export function fieldLabel(field: string): string {
  const words = field.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Builds the plain-text version of an admin email.
 * @param email Content of the email.
 * @param counts Items waiting for review.
 * @param reviewUrl Address of the review queue, or null when unknown.
 * @returns The text body.
 */
export function renderAdminText(email: AdminEmail, counts: PendingCounts, reviewUrl: string | null): string {
  const fields = (email.fields ?? []).map(({ label, value, before }) => {
    const shown = value === "" ? "(cleared)" : value;
    return before && before !== value ? `  ${label}: ${before} -> ${shown}` : `  ${label}: ${shown}`;
  });
  return [
    email.intro,
    ...fields,
    ...(email.image ? ["", `Image: ${email.image}`] : []),
    ...(email.note ? ["", email.note] : []),
    ...(email.busUrl ? ["", `Bus page: ${email.busUrl}`] : []),
    ...(email.banUrl ? [`Ban this user: ${email.banUrl}`] : []),
    "",
    `Waiting for review: ${counts.edits} edits, ${counts.photos} photos.`,
    reviewUrl ? `Review them at ${reviewUrl}` : "Review them on the site's admin page.",
  ].join("\n");
}

/**
 * Builds the HTML version of an admin email. It follows the reader's light or dark mode where the email client supports it.
 * @param email Content of the email.
 * @param counts Items waiting for review.
 * @param reviewUrl Address of the review queue, or null when unknown.
 * @returns A complete HTML document.
 */
export function renderAdminHtml(email: AdminEmail, counts: PendingCounts, reviewUrl: string | null): string {
  const e = escapeHtml;
  const rows = (email.fields ?? [])
    .map(({ label, value, before }, i) => {
      const border = i === 0 ? "" : `border-top:1px solid ${LIGHT.rule};`;
      const shown = value === "" ? `<span class="muted" style="color:${LIGHT.muted};font-style:italic;">(cleared)</span>` : e(value);
      const old =
        before && before !== value
          ? `<span class="muted" style="color:${LIGHT.muted};text-decoration:line-through;">${e(before)}</span>&nbsp;&rarr;&nbsp;`
          : "";
      return `<tr>
<td class="rule muted" style="${border}padding:10px 12px 10px 0;color:${LIGHT.muted};font-size:14px;vertical-align:top;white-space:nowrap;">${e(label)}</td>
<td class="rule ink" style="${border}padding:10px 0;color:${LIGHT.ink};font-size:15px;font-weight:600;vertical-align:top;word-break:break-word;">${old}${shown}</td>
</tr>`;
    })
    .join("\n");
  const details = rows
    ? `<tr><td style="padding:4px 28px 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="soft" style="background:${LIGHT.soft};border-radius:10px;"><tr><td style="padding:6px 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table></td></tr></table></td></tr>`
    : "";
  const image = email.image
    ? `<tr><td style="padding:12px 28px 8px;"><a href="${e(email.image)}" style="text-decoration:none;"><img src="${e(email.image)}" width="504" alt="Uploaded photo" style="display:block;width:100%;max-width:504px;height:auto;border-radius:10px;border:0;"></a></td></tr>`
    : "";
  const note = email.note
    ? `<tr><td class="muted" style="padding:8px 28px 0;color:${LIGHT.muted};font-size:14px;line-height:1.5;">${e(email.note)}</td></tr>`
    : "";
  const busLink = email.busUrl
    ? `<td style="padding-left:16px;"><a href="${e(email.busUrl)}" class="link" style="color:${LIGHT.link};font-size:15px;font-weight:600;text-decoration:none;">View bus</a></td>`
    : "";
  const button = reviewUrl
    ? `<tr><td style="padding:24px 28px 4px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:${SIGN.housing};border-radius:8px;"><a href="${e(reviewUrl)}" style="display:inline-block;padding:12px 22px;color:${SIGN.led};font-size:15px;font-weight:700;text-decoration:none;border-radius:8px;border:2px solid ${SIGN.edge};">Open review queue</a></td>${busLink}</tr></table></td></tr>`
    : "";
  const ban = email.banUrl
    ? `<tr><td style="padding:14px 28px 0;font-size:13px;"><a href="${e(email.banUrl)}" class="danger" style="color:${LIGHT.danger};text-decoration:underline;">Ban this user</a></td></tr>`
    : "";
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const preheader = `${email.intro} ${plural(counts.edits, "edit")} and ${plural(counts.photos, "photo")} waiting.`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${e(email.subject)}</title>
<style>
:root { color-scheme: light dark; supported-color-schemes: light dark; }
body { margin:0; padding:0; }
@media (prefers-color-scheme: dark) {
  .page { background:${DARK.page} !important; }
  .card { background:${DARK.card} !important; border-color:${DARK.rule} !important; }
  .soft { background:${DARK.soft} !important; }
  .ink { color:${DARK.ink} !important; }
  .muted { color:${DARK.muted} !important; }
  .rule { border-color:${DARK.rule} !important; }
  .link { color:${DARK.link} !important; }
  .danger { color:${DARK.danger} !important; }
}
[data-ogsc] .page { background:${DARK.page} !important; }
[data-ogsc] .card { background:${DARK.card} !important; border-color:${DARK.rule} !important; }
[data-ogsc] .soft { background:${DARK.soft} !important; }
[data-ogsc] .ink { color:${DARK.ink} !important; }
[data-ogsc] .muted { color:${DARK.muted} !important; }
[data-ogsc] .rule { border-color:${DARK.rule} !important; }
[data-ogsc] .link { color:${DARK.link} !important; }
[data-ogsc] .danger { color:${DARK.danger} !important; }
@media (max-width:600px) { .outer { padding:12px 8px !important; } }
</style>
</head>
<body class="page" style="margin:0;padding:0;background:${LIGHT.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${e(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="page" style="background:${LIGHT.page};font-family:${FONT};">
<tr><td align="center" class="outer" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td style="background:${SIGN.housing};border:4px solid ${SIGN.edge};border-bottom:0;border-radius:14px 14px 0 0;padding:16px 24px;">
<span style="font-family:'Courier New',Courier,monospace;font-size:20px;font-weight:700;letter-spacing:3px;color:${SIGN.led};">BUSS INFO</span>
<span style="font-family:'Courier New',Courier,monospace;font-size:13px;letter-spacing:2px;color:${SIGN.led};opacity:0.7;">&nbsp;&middot;&nbsp;REVIEW</span>
</td></tr>
<tr><td class="card" style="background:${LIGHT.card};border:1px solid ${LIGHT.rule};border-top:0;border-radius:0 0 14px 14px;padding:0 0 28px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td class="ink" style="padding:28px 28px 6px;color:${LIGHT.ink};font-size:22px;font-weight:700;line-height:1.3;">${e(email.heading)}</td></tr>
<tr><td class="muted" style="padding:0 28px 16px;color:${LIGHT.muted};font-size:15px;line-height:1.5;">${e(email.intro)}</td></tr>
${image}
${details}
${note}
${button}
${ban}
</table>
</td></tr>
<tr><td class="muted" align="center" style="padding:18px 24px 0;color:${LIGHT.muted};font-size:13px;line-height:1.5;">
Waiting for review: <strong>${plural(counts.edits, "edit")}</strong> and <strong>${plural(counts.photos, "photo")}</strong>.
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
