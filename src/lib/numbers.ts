/**
 * Numbers as people type them on a phone (browser-safe). A phone set to a European language shows
 * "," for the decimal point, and others "."; both mean the same here. Money is different: in naira
 * a comma groups thousands ("18,500"), so it lives in money.ts.
 */

/**
 * What's typed, kept as a decimal: a comma or a point becomes the one decimal point, anything else
 * goes, and at most `decimals` places stay. "1,8" is "1.8"; "87." stays "87." while typing.
 */
export function decimalText(raw: string, decimals = 3): string {
  const text = raw.replace(/,/g, ".").replace(/[^\d.]/g, "");
  const point = text.indexOf(".");
  if (point < 0) return text;
  const whole = text.slice(0, point);
  const fraction = text
    .slice(point + 1)
    .replace(/\./g, "")
    .slice(0, decimals);
  return `${whole}.${fraction}`;
}

/** The number typed, or null when there's none yet ("", or just a point). */
export function parseDecimal(raw: string, decimals = 3): number | null {
  const text = decimalText(raw, decimals);
  if (!/\d/.test(text)) return null;
  return Number(text.endsWith(".") ? text.slice(0, -1) : text);
}
