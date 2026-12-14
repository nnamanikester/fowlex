import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";

import { docColours, naira, newDoc, pdfDay, SENT_WITH } from "./pdf";
import { brandPalette } from "@/lib/brand/palette";
import { coloursOf } from "@/test/pdf";

const brand = {
  name: "Green Acres Farms",
  address: "Km 4, Ibadan Road, Oyo",
  phone: "0803 123 4567",
  email: "hi@ga.ng",
};
const pages = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPages();

describe("the document kit", () => {
  it("writes money with the naira sign, and days in words", () => {
    expect(naira(5_123_450)).toBe("₦51,234.50");
    expect(naira(-100)).toBe("-₦1.00");
    expect(pdfDay("2026-11-28")).toBe("28 Nov 2026");
  });

  it("wraps words to a width, breaks a word longer than a line, and keeps only what the font can draw", async () => {
    const doc = await newDoc({ title: "t", kind: "Invoice", brand });
    const lines = doc.wrap("The quick brown fox jumps over the lazy dog", 80);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(doc.measure(l)).toBeLessThanOrEqual(80);
    expect(doc.wrap("Supercalifragilisticexpialidocious", 40).length).toBeGreaterThan(2);
    expect(doc.wrap("", 80)).toEqual([""]);
    // Accents Inter has stay; a letter with a mark it lacks falls back to the letter; emoji drop.
    expect(doc.wrap("Café Ọ̀yọ́ 🐔 ₦5", 400)).toEqual(["Café Oyo ₦5"]);
  });

  it("draws an invoice-like page: head, status, facts, parties, a table, totals, the amount due and notes", async () => {
    const doc = await newDoc({
      title: "Invoice INV-1",
      kind: "Invoice",
      reference: "INV-1",
      status: { label: "Overdue", tone: "danger" },
      brand,
    });
    doc.facts([
      { label: "Issued", value: "1 Nov 2026" },
      { label: "Balance due", value: naira(100), strong: true },
    ]);
    doc.parties([
      {
        label: "Billed to",
        lines: ["The Grill", "", "12 Allen Avenue, Ikeja, Lagos, a long way from anywhere at all"],
      },
      { label: "From", lines: [brand.name] },
    ]);
    doc.heading("Lines");
    doc.table({
      columns: [{ header: "Description" }, { header: "Amount", width: 100, align: "right" }],
      rows: [
        ["Birds", naira(100)],
        [{ text: "A muted line", color: undefined, font: "medium" }, ""],
      ],
      foot: [["Total", naira(100)]],
    });
    doc.totals([
      { label: "Subtotal", value: naira(100) },
      { label: "Total", value: naira(100), strong: true },
    ]);
    doc.due("Balance due", naira(100), { note: "by 1 Dec 2026" });
    doc.due("Paid in full", naira(0));
    doc.due("Net pay", naira(100), { full: true });
    doc.due("Net pay", naira(100), { full: true, note: "Paid" });
    doc.note("How to pay", ["Transfer to GTBank 0123456789."]);
    doc.note("Void", ["Made in error."], "danger");
    doc.paragraph("How it was worked out.");
    doc.space(4);
    // That's more than a page holds: the rest runs onto a second.
    expect(doc.pageCount()).toBe(2);
    const [page] = await pages(await doc.save("Green Acres Farms · Invoice INV-1"));
    expect(page.getWidth()).toBeLessThan(page.getHeight());
  });

  it("runs long tables onto new pages with the header again, and says when a table is empty", async () => {
    const doc = await newDoc({
      title: "Sales 2026",
      kind: "Sales by customer, every one of them in 2026",
      brand: { name: "" },
      landscape: true,
    });
    doc.table({
      columns: [{ header: "Customer" }, { header: "Sales", align: "right" }],
      rows: [],
      empty: "Nothing to show.",
    });
    doc.table({
      columns: [{ header: "Customer" }, { header: "Sales", align: "right" }],
      rows: Array.from({ length: 60 }, (_, i) => [`Customer ${i}`, naira(i)]),
    });
    for (let i = 0; i < 60; i++) doc.paragraph(`Line ${i}`);
    expect(doc.pageCount()).toBeGreaterThan(2);
    const all = await pages(await doc.save("x"));
    expect(all[0].getWidth()).toBeGreaterThan(all[0].getHeight());
  });

  it("names the business it's from, and says quietly on every page that it was sent with Fowlex", async () => {
    const doc = await newDoc({ title: "Invoice INV-1", kind: "Invoice", reference: "INV-1", brand });
    doc.section({ reference: "INV-2" });
    const file = await PDFDocument.load(await doc.save("Green Acres Farms · Invoice INV-1"));
    expect(file.getAuthor()).toBe("Green Acres Farms");
    const drawn = doc.drawnText().split("\n");
    expect(drawn).toContain("Green Acres Farms");
    expect(drawn.filter((l) => l === SENT_WITH)).toHaveLength(2);
    expect(SENT_WITH).toBe("Sent with Fowlex · fowlex.com");
    expect(drawn.join(" ")).not.toContain("Fowlex Farms");
  });

  it("starts a fully headed page for each of several documents in one file", async () => {
    const doc = await newDoc({ title: "Payslips", kind: "Payslip", reference: "A", brand });
    doc.section({ reference: "B", status: { label: "Paid", tone: "success" } });
    doc.section({ reference: "C" });
    expect(doc.pageCount()).toBe(3);
    expect(await pages(await doc.save("x"))).toHaveLength(3);
  });
});

describe("a document in a business's own colours", () => {
  const draw = async (colours: Parameters<typeof brandPalette>[0]) => {
    const doc = await newDoc({
      title: "Invoice INV-1",
      kind: "Invoice",
      brand: { ...brand, colours: brandPalette(colours) },
    });
    doc.totals([{ label: "Total", value: naira(100), strong: true }]);
    doc.due("Balance due", naira(100), { note: "by 1 Dec 2026" });
    doc.due("Net pay", naira(100), { full: true, note: "Paid" });
    doc.note("How to pay", ["Transfer."]);
    return coloursOf(await doc.save("x"));
  };

  it("draws the band, monogram, total's rule, amount due and notes' edge in it, with text that reads", async () => {
    const green = await draw({ primary: "#1F6F43", accent: "#E0A526" });
    expect(green).toContain("#1F6F43");
    expect(green).toContain("#E0A526"); // the note's edge
    expect(green).toContain("#FFFFFF"); // white on the green
    expect(green).not.toContain("#BA2234");
    // A pale gold: near-black text on it.
    const gold = await draw({ primary: "#E0A526" });
    expect(gold).toContain("#E0A526");
    expect(gold).toContain("#0E212A");
    expect(docColours(brandPalette({ primary: "#E0A526" }))).toMatchObject({ totalRuleWidth: 1.5 });
  });

  it("is Fowlex's without colours: the red band and charcoal panels", async () => {
    const plain = await draw(null);
    expect(plain).toContain("#BA2234");
    expect(plain).toContain("#0E212A");
    expect(plain).toContain("#AEB8BC");
  });
});
