import "server-only";

import { toCsv } from "@/lib/csv";
import { type DocBrand, naira, newDoc } from "@/lib/pdf";
import { csvCell, csvHeader, type ReportTable, showCell } from "./table";

/** The report as a CSV that opens in Excel: naira numbers, ISO dates, a totals row. */
export function reportCsv(r: ReportTable) {
  const rows = [...r.rows, ...(r.total ? [r.total] : [])].map((row) =>
    row.map((v, i) => csvCell(v, r.columns[i].kind)),
  );
  return toCsv(r.columns.map(csvHeader), rows);
}

/**
 * The report as an A4 PDF, landscape when it has many columns: the farm, the report and its
 * period, the table (its header on every page, long names wrapped), the totals row on a tint, a
 * note on how it was worked out, and page numbers.
 */
export async function reportPdf(r: ReportTable, brand: DocBrand | string) {
  const b = typeof brand === "string" ? { name: brand || "Farm" } : { ...brand, name: brand.name || "Farm" };
  const wide = r.columns.length > 5;
  const doc = await newDoc({
    title: `${r.title} ${r.period}`,
    kind: r.title,
    reference: r.period,
    brand: b,
    landscape: wide,
  });
  const show = (v: (typeof r.rows)[number][number], i: number) => showCell(v, r.columns[i].kind, naira);
  const first = Math.min(wide ? 190 : 180, doc.width * 0.36);
  doc.table({
    columns: r.columns.map((c, i) =>
      i === 0 ? { header: c.header, width: first } : { header: c.header, align: "right" as const },
    ),
    rows: r.rows.map((row) => row.map(show)),
    foot: r.total ? [r.total.map(show)] : [],
    size: wide ? 8.5 : 9,
    empty: "Nothing to show for this period.",
  });
  if (r.note) doc.paragraph(r.note, { size: 8.5 });
  return doc.save(`${b.name} · ${r.title}, ${r.period}`);
}
