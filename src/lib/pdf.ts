import "server-only";

import { readFileSync } from "node:fs";
import path from "node:path";

import fontkit from "@pdf-lib/fontkit";
import { type PDFFont, type PDFPage, PDFDocument, rgb } from "pdf-lib";

import { readableShade } from "@/lib/brand/colour";
import type { Palette } from "@/lib/brand/palette";
import { formatRange } from "@/lib/dates";

/**
 * Fowlex's document kit: every PDF the app makes (invoices, statements, payslips, reports) is drawn
 * with it, so they all look the same and read easily.
 *
 * - Type: Jost for titles (geometric, in the spirit of the brand's Futura) and Inter for everything
 *   else, embedded whole: the files in pdf-fonts are already cut to Latin and ₦ (about 25 KB each),
 *   since pdf-lib's own subsetting drops glyphs from these fonts. ₦ prints as ₦, accents stay.
 * - Brand: a Comb Red band at the top, Charcoal ink, warm Cream panels (brand/README.md). A business
 *   with its own colours (Settings, Brand) gets them on the band, its monogram, the total's rule,
 *   the amount due and the notes' edge, with text on them that reads (src/lib/brand); the neutrals
 *   and the status pills stay Fowlex's.
 * - Space: a 48pt margin, a 4pt rhythm, rows with room to breathe, long text wrapped, not cut.
 * - Every page: the farm's name and what the document is on later pages, a table's header again,
 *   and "Page 2 of 3" at the foot.
 */

const hex = (h: string) =>
  rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
export const COLORS = {
  ink: hex("#0E212A"),
  muted: hex("#55636A"),
  subtle: hex("#7A858A"),
  line: hex("#E7E0D4"),
  soft: hex("#F8F4ED"),
  cream: hex("#FBF6EE"),
  red: hex("#BA2234"),
  white: hex("#FFFFFF"),
  tones: {
    neutral: { bg: hex("#EEF0F1"), ink: hex("#3B4A51") },
    success: { bg: hex("#E3F2E9"), ink: hex("#1D5135") },
    warning: { bg: hex("#FBEFD9"), ink: hex("#6B4710") },
    danger: { bg: hex("#F9E3E5"), ink: hex("#7A1622") },
  },
} as const;
export type Tone = keyof typeof COLORS.tones;

/** The quiet line at the foot of every page a business sends: the product it's made with. */
export const SENT_WITH = "Sent with Fowlex · fowlex.com";

/** A4, in points. */
export const A4: [number, number] = [595.28, 841.89];
const MARGIN = 48;
const FOOT = 64;

export const naira = (kobo: number) =>
  `${kobo < 0 ? "-" : ""}₦${(Math.abs(kobo) / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const pdfDay = (d: string) => formatRange({ from: d, to: d });

const FILES = {
  regular: "Inter-Regular.ttf",
  medium: "Inter-Medium.ttf",
  semibold: "Inter-SemiBold.ttf",
  bold: "Inter-Bold.ttf",
  display: "Jost-SemiBold.ttf",
} as const;
type FontName = keyof typeof FILES;
const g = globalThis as typeof globalThis & { __fowlexFonts?: Record<FontName, Uint8Array> };
/** The font files, read once (next.config.ts traces them into the server bundle). */
function fontBytes() {
  return (g.__fowlexFonts ??= Object.fromEntries(
    Object.entries(FILES).map(([k, f]) => [k, readFileSync(path.join(process.cwd(), "src/lib/pdf-fonts", f))]),
  ) as unknown as Record<FontName, Uint8Array>);
}

export type DocBrand = {
  name: string;
  address?: string;
  phone?: string;
  email?: string;
  /** The business's own colours, or none for Fowlex's. */
  colours?: Palette | null;
};

/** The colours a document's brand marks are drawn in: the business's own, else Fowlex's. */
export function docColours(p: Palette | null | undefined) {
  if (!p)
    return {
      band: COLORS.red,
      tile: COLORS.ink,
      tileInk: COLORS.cream,
      totalRule: COLORS.ink,
      totalRuleWidth: 0.75,
      due: COLORS.ink,
      dueLabel: COLORS.cream,
      dueValue: COLORS.white,
      dueNote: hex("#AEB8BC"),
      noteEdge: COLORS.red,
    };
  const { base, ink } = p.primary;
  return {
    band: hex(base),
    tile: hex(base),
    tileInk: hex(ink),
    totalRule: hex(base),
    totalRuleWidth: 1.5,
    due: hex(base),
    dueLabel: hex(ink),
    dueValue: hex(ink),
    // Quieter than the amount, still reading on the colour.
    dueNote: hex(readableShade(ink === "#FFFFFF" ? "#D5DADC" : "#3B4A51", base)),
    noteEdge: hex(p.accent.base),
  };
}
export type Cell = string | { text: string; font?: FontName; color?: ReturnType<typeof rgb> };
export type Column = { header: string; width?: number; align?: "left" | "right" };

type Options = {
  /** What it is, the big word top right: "Invoice", "Statement", "Payslip". */
  kind: string;
  /** Its number or period, under the kind. */
  reference?: string;
  brand: DocBrand;
  /** The file's title, for the PDF viewer. */
  title: string;
  landscape?: boolean;
  /** A pill beside the kind: Paid, Overdue, Void. */
  status?: { label: string; tone: Tone };
};

export type Doc = Awaited<ReturnType<typeof newDoc>>;

/** A new document, its first page already headed with the farm and what the document is. */
export async function newDoc(o: Options) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(o.title);
  pdf.setAuthor(o.brand.name);
  pdf.setCreator("Fowlex");
  const bytes = fontBytes();
  const fonts = Object.fromEntries(
    await Promise.all((Object.keys(FILES) as FontName[]).map(async (k) => [k, await pdf.embedFont(bytes[k])])),
  ) as Record<FontName, PDFFont>;
  const supported = new Set(fonts.regular.getCharacterSet());
  const displaySet = new Set(fonts.display.getCharacterSet());

  const size: [number, number] = o.landscape ? [A4[1], A4[0]] : A4;
  const [W, H] = size;
  const left = MARGIN;
  const right = W - MARGIN;
  const width = right - left;
  const B = docColours(o.brand.colours);
  const pages: PDFPage[] = [];
  /** Every piece of text drawn, in order: what a reader sees (the file's text is glyph ids). */
  const drawn: string[] = [];
  let page!: PDFPage;
  let y = 0;

  /** Only characters the font has: accents fall back to their letter, anything else drops. */
  const clean = (s: string, font: PDFFont = fonts.regular) => {
    const set = font === fonts.display ? displaySet : supported;
    let out = "";
    for (const ch of s.replace(/[\r\n\t]+/g, " ")) {
      if (set.has(ch.codePointAt(0)!)) out += ch;
      else {
        const base = ch.normalize("NFD")[0];
        if (base && set.has(base.codePointAt(0)!)) out += base;
      }
    }
    return out;
  };
  const measure = (s: string, font: PDFFont, sz: number) => font.widthOfTextAtSize(clean(s, font), sz);

  type TextOpts = {
    font?: FontName;
    size?: number;
    color?: ReturnType<typeof rgb>;
    align?: "left" | "right" | "center";
  };
  const text = (
    s: string,
    x: number,
    at: number,
    { font = "regular", size: sz = 10, color = COLORS.ink, align = "left" }: TextOpts = {},
  ) => {
    const f = fonts[font];
    const t = clean(s, f);
    const w = f.widthOfTextAtSize(t, sz);
    drawn.push(t);
    page.drawText(t, {
      x: align === "right" ? x - w : align === "center" ? x - w / 2 : x,
      y: at,
      size: sz,
      font: f,
      color,
    });
    return w;
  };
  /** Words into lines no wider than `max`; a word longer than a line is broken. */
  const wrap = (s: string, max: number, font: FontName = "regular", sz = 10) => {
    const f = fonts[font];
    const lines: string[] = [];
    let line = "";
    for (const word of clean(s, f).split(" ").filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (f.widthOfTextAtSize(next, sz) <= max) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      let rest = word;
      while (f.widthOfTextAtSize(rest, sz) > max && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && f.widthOfTextAtSize(rest.slice(0, cut), sz) > max) cut--;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    if (line || !lines.length) lines.push(line);
    return lines;
  };
  const rule = (at: number, from = left, to = right, color = COLORS.line, thickness = 0.75) =>
    page.drawLine({ start: { x: from, y: at }, end: { x: to, y: at }, thickness, color });
  const box = (x: number, top: number, w: number, h: number, color: ReturnType<typeof rgb>, radius = 6) =>
    page.drawSvgPath(roundRect(w, h, radius), { x, y: top, color, borderWidth: 0 });

  const band = () => page.drawRectangle({ x: 0, y: H - 5, width: W, height: 5, color: B.band });

  const pill = (label: string, tone: Tone, xRight: number, at: number) => {
    const t = COLORS.tones[tone];
    const w = measure(label, fonts.semibold, 8.5) + 16;
    box(xRight - w, at + 13, w, 18, t.bg, 9);
    text(label, xRight - w / 2, at + 0.5, { font: "semibold", size: 8.5, color: t.ink, align: "center" });
    return w;
  };

  /** The first page's head: the farm's mark, name and contacts; the kind, reference and status. */
  const head = () => {
    band();
    let top = H - 52;
    // A monogram: the farm's initial on a charcoal tile.
    const initial = clean(o.brand.name.trim()[0]?.toUpperCase() ?? "F", fonts.display) || "F";
    box(left, top + 22, 34, 34, B.tile, 8);
    text(initial, left + 17, top - 1.5, { font: "display", size: 19, color: B.tileInk, align: "center" });
    const nameLines = wrap(o.brand.name || "Farm", width / 2 - 50, "display", 17);
    text(nameLines[0], left + 46, top + 2, { font: "display", size: 17 });
    let ly = top - 14;
    for (const l of [o.brand.address, [o.brand.phone, o.brand.email].filter(Boolean).join("  ·  ")].filter(
      Boolean,
    ) as string[]) {
      for (const w of wrap(l, width / 2 - 50, "regular", 8.5)) {
        text(w, left + 46, ly, { size: 8.5, color: COLORS.muted });
        ly -= 12;
      }
    }
    // The kind as big as fits beside the farm's name.
    const kindSize = Math.max(
      16,
      Math.min(28, (28 * (width / 2 - 24)) / Math.max(1, measure(o.kind, fonts.display, 28))),
    );
    text(o.kind, right, top - 2, { font: "display", size: kindSize, align: "right" });
    let ry = top - 22;
    if (o.reference) {
      text(o.reference, right, ry, { font: "medium", size: 10, color: COLORS.muted, align: "right" });
      ry -= 22;
    }
    if (o.status) {
      pill(o.status.label, o.status.tone, right, ry + 4);
      ry -= 20;
    }
    top = Math.min(ly, ry) - 16;
    y = top;
  };
  /** A later page's head: who and what, small, so a loose page is still known. */
  const continuation = () => {
    band();
    const top = H - 40;
    text(o.brand.name, left, top, { font: "display", size: 11 });
    text(`${o.kind}${o.reference ? ` ${o.reference}` : ""}, continued`, right, top, {
      size: 8.5,
      color: COLORS.muted,
      align: "right",
    });
    rule(top - 10);
    y = top - 30;
  };
  const addPage = (full = pages.length === 0) => {
    page = pdf.addPage(size);
    pages.push(page);
    if (full) head();
    else continuation();
  };
  /** Room for `h` more points on this page, or a new page. */
  const need = (h: number) => {
    if (y - h < FOOT + 8) {
      addPage();
      return true;
    }
    return false;
  };

  addPage();

  const doc = {
    pdf,
    fonts,
    left,
    right,
    width,
    get y() {
      return y;
    },
    set y(v: number) {
      y = v;
    },
    get page() {
      return page;
    },
    text,
    wrap,
    measure: (s: string, font: FontName = "regular", sz = 10) => measure(s, fonts[font], sz),
    rule,
    need,
    space(h: number) {
      y -= h;
    },

    /** Key facts across a cream panel: Issued, Due, Amount due. Up to five. */
    facts(items: { label: string; value: string; strong?: boolean }[]) {
      const h = 50;
      need(h + 16);
      box(left, y, width, h, COLORS.soft, 8);
      const col = width / items.length;
      items.forEach((it, i) => {
        const x = left + 16 + col * i;
        text(it.label, x, y - 19, { size: 8, color: COLORS.muted });
        text(it.value, x, y - 36, {
          font: it.strong ? "bold" : "semibold",
          size: it.strong ? 12 : 10.5,
          color: COLORS.ink,
        });
      });
      y -= h + 24;
    },

    /** Side by side: Bill to, Pay to, Employee. The first line of each is the name. */
    parties(cols: { label: string; lines: string[] }[]) {
      const col = width / cols.length;
      const heights = cols.map((c) => 16 + c.lines.filter(Boolean).reduce((n, _, i) => n + (i ? 13 : 16), 0));
      need(Math.max(...heights) + 8);
      cols.forEach((c, i) => {
        const x = left + col * i;
        let cy = y;
        text(c.label, x, cy, { size: 8, color: COLORS.muted });
        cy -= 16;
        c.lines.filter(Boolean).forEach((l, j) => {
          for (const w of wrap(l, col - 16, j ? "regular" : "semibold", j ? 9 : 11)) {
            text(w, x, cy, j ? { size: 9, color: COLORS.muted } : { font: "semibold", size: 11 });
            cy -= j ? 13 : 16;
          }
        });
      });
      y -= Math.max(...heights) + 14;
    },

    /** A section title. */
    heading(s: string) {
      need(36);
      text(s, left, y, { font: "semibold", size: 11.5 });
      y -= 18;
    },

    /** Muted running text, wrapped. */
    paragraph(
      s: string,
      { size: sz = 9.5, color = COLORS.muted }: { size?: number; color?: ReturnType<typeof rgb> } = {},
    ) {
      for (const l of wrap(s, width, "regular", sz)) {
        need(sz + 5);
        text(l, left, y, { size: sz, color });
        y -= sz + 5;
      }
      y -= 6;
    },

    /**
     * A table: a header bar, rows with hairlines between them, long text wrapped within its column,
     * and the header again on each new page. Columns without a width share what's left; the last
     * columns are usually amounts, aligned right. `foot` rows are bold, on a tint.
     */
    table({
      columns,
      rows,
      foot = [],
      size: sz = 9.5,
      empty,
    }: {
      columns: Column[];
      rows: Cell[][];
      foot?: Cell[][];
      size?: number;
      empty?: string;
    }) {
      const fixed = columns.reduce((n, c) => n + (c.width ?? 0), 0);
      const flex = columns.filter((c) => !c.width).length;
      const widths = columns.map((c) => c.width ?? (width - fixed) / Math.max(1, flex));
      const xs = widths.map((_, i) => left + widths.slice(0, i).reduce((a, b) => a + b, 0));
      const pad = 8;
      const lineH = sz + 4.5;
      const headerBar = () => {
        box(left, y, width, 24, COLORS.soft, 5);
        columns.forEach((c, i) => {
          const x = c.align === "right" ? xs[i] + widths[i] - pad : xs[i] + pad;
          const label = wrap(c.header, widths[i] - pad * 2, "semibold", 8)[0];
          text(label, x, y - 15.5, {
            font: "semibold",
            size: 8,
            color: COLORS.muted,
            align: c.align === "right" ? "right" : "left",
          });
        });
        y -= 24;
      };
      const asCell = (c: Cell) => (typeof c === "string" ? { text: c } : c);
      const draw = (cells: Cell[], strong: boolean) => {
        const lines = cells.map((c, i) =>
          wrap(asCell(c).text, widths[i] - pad * 2, strong ? "semibold" : (asCell(c).font ?? "regular"), sz),
        );
        const h = Math.max(...lines.map((l) => l.length)) * lineH + 11;
        if (need(h)) headerBar();
        if (strong) box(left, y, width, h, COLORS.cream, 5);
        cells.forEach((c, i) => {
          const cell = asCell(c);
          const right = columns[i].align === "right";
          lines[i].forEach((l, j) =>
            text(l, right ? xs[i] + widths[i] - pad : xs[i] + pad, y - 6 - sz + 1 - j * lineH, {
              font: strong ? "semibold" : (cell.font ?? (right ? "medium" : "regular")),
              size: sz,
              color: cell.color ?? COLORS.ink,
              align: right ? "right" : "left",
            }),
          );
        });
        y -= h;
        if (!strong) rule(y, left, right, COLORS.line, 0.5);
      };
      need(24 + lineH + 14);
      headerBar();
      if (!rows.length && empty) {
        text(empty, left + pad, y - 18, { size: sz, color: COLORS.muted });
        y -= 30;
      }
      for (const r of rows) draw(r, false);
      for (const r of foot) draw(r, true);
      y -= 16;
    },

    /** Label and amount rows at the right: Subtotal, VAT, Total. A `strong` row has a rule above. */
    totals(rows: { label: string; value: string; strong?: boolean }[], w = 250) {
      need(rows.length * 20 + 8);
      const x = right - w;
      for (const r of rows) {
        if (r.strong) {
          rule(y + 12, x, right, B.totalRule, B.totalRuleWidth);
          y -= 4;
        }
        text(r.label, x + 8, y, {
          font: r.strong ? "semibold" : "regular",
          size: r.strong ? 10.5 : 9.5,
          color: r.strong ? COLORS.ink : COLORS.muted,
        });
        text(r.value, right - 8, y, {
          font: r.strong ? "bold" : "medium",
          size: r.strong ? 10.5 : 9.5,
          align: "right",
        });
        y -= r.strong ? 22 : 18;
      }
      y -= 4;
    },

    /** The one number that matters, in a charcoal panel: Balance due, Owed now, Net pay. */
    due(label: string, value: string, { note, full = false }: { note?: string; full?: boolean } = {}) {
      const w = full ? width : 250;
      const x = right - w;
      if (full) {
        // Wide: the label and note on the left, the amount on the right.
        const h = note ? 62 : 52;
        need(h + 16);
        box(x, y, w, h, B.due, 10);
        text(label, x + 20, y - 24, { font: "medium", size: 10, color: B.dueLabel });
        if (note) text(note, x + 20, y - 40, { size: 8.5, color: B.dueNote });
        text(value, right - 20, y - (note ? 37 : 33), { font: "bold", size: 20, color: B.dueValue, align: "right" });
        y -= h + 22;
        return;
      }
      // Narrow: stacked, so a long amount never meets its label.
      const h = note ? 82 : 66;
      need(h + 16);
      box(x, y, w, h, B.due, 10);
      text(label, x + 20, y - 22, { font: "medium", size: 9.5, color: B.dueLabel });
      text(value, x + 20, y - 47, { font: "bold", size: 21, color: B.dueValue });
      if (note) text(note, x + 20, y - 66, { size: 8.5, color: B.dueNote });
      y -= h + 22;
    },

    /** A titled box of guidance: how to pay, a void reason. */
    note(title: string, body: string[], tone: Tone | "plain" = "plain") {
      const lines = body.flatMap((b) => wrap(b, width - 36, "regular", 9.5));
      const h = 36 + lines.length * 14;
      need(h + 12);
      const bg = tone === "plain" ? COLORS.soft : COLORS.tones[tone].bg;
      const ink = tone === "plain" ? COLORS.ink : COLORS.tones[tone].ink;
      box(left, y, width, h, bg, 8);
      page.drawRectangle({ x: left, y: y - h, width: 3, height: h, color: tone === "plain" ? B.noteEdge : ink });
      text(title, left + 18, y - 20, { font: "semibold", size: 10, color: ink });
      lines.forEach((l, i) =>
        text(l, left + 18, y - 36 - i * 14, { size: 9.5, color: tone === "plain" ? COLORS.muted : ink }),
      );
      y -= h + 16;
    },

    /** Footers and page numbers on every page, then the file. */
    async save(footer: string) {
      pages.forEach((p, i) => {
        page = p;
        rule(FOOT - 18, left, right, COLORS.line, 0.5);
        text(footer, left, FOOT - 34, { size: 8, color: COLORS.subtle });
        text(`Page ${i + 1} of ${pages.length}`, right, FOOT - 34, { size: 8, color: COLORS.subtle, align: "right" });
        text(SENT_WITH, left, FOOT - 46, { size: 7, color: COLORS.subtle });
      });
      return pdf.save();
    },
    pageCount: () => pages.length,
    /** The text drawn so far, a piece a line. */
    drawnText: () => drawn.join("\n"),
    /** A new page with the full head, for the next of several in one file (a run's payslips). */
    section(next: Pick<Options, "reference" | "status">) {
      o.reference = next.reference;
      o.status = next.status;
      addPage(true);
    },
  };
  return doc;
}

/** An SVG path for a rounded rectangle whose top-left is (0, 0), drawn downwards (pdf-lib flips y). */
function roundRect(w: number, h: number, r: number) {
  const k = Math.min(r, w / 2, h / 2);
  return `M ${k} 0 H ${w - k} Q ${w} 0 ${w} ${k} V ${h - k} Q ${w} ${h} ${w - k} ${h} H ${k} Q 0 ${h} 0 ${h - k} V ${k} Q 0 0 ${k} 0 Z`;
}
