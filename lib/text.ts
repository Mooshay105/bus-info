/**
 * Fills "{name}" placeholders in a UI string.
 * @param template Text with placeholders, e.g. "{n} buses match".
 * @param values Value for each placeholder name.
 * @returns The text with every placeholder replaced; unknown names become empty.
 */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));
}
