import { expect, test } from "@playwright/test";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";

import { openRow, watchErrors } from "./helpers";

/** The names of the fonts a PDF carries. */
async function fontsIn(bytes: Buffer) {
  const pdf = await PDFDocument.load(bytes);
  const names = new Set<string>();
  for (const [, obj] of pdf.context.enumerateIndirectObjects())
    if (obj instanceof PDFDict && obj.get(PDFName.of("Type"))?.toString() === "/Font") {
      const base = obj.get(PDFName.of("BaseFont"))?.toString();
      if (base) names.add(base.replace(/^\/(?:[A-Z]{6}\+)?/, ""));
    }
  return { pdf, names: [...names] };
}

test("an invoice downloads as a designed PDF: our fonts, its title, one page", async ({ page }, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  const house = await (await page.request.post("/api/houses", { data: { name: `Pdf ${tag}`, capacity: 500 } })).json();
  await page.request.post("/api/batches", {
    data: {
      houseId: house.id,
      placedOn: new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10),
      breed: "Ross 308",
      delivered: 20,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
      confirm: true,
    },
  });
  const { invoice } = await (
    await page.request.post("/api/sales/quick", {
      data: { birds: 2, pricing: "perBird", priceKobo: 700_000, paidBy: "later" },
    })
  ).json();

  await page.goto("/invoices?view=list");
  await openRow(page, `${invoice.number},`).click();
  const sheet = page.getByRole("dialog", { name: new RegExp(invoice.number) });
  const download = page.waitForEvent("download");
  await sheet.getByRole("link", { name: "PDF" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`Invoice ${invoice.number}.pdf`);
  const bytes = Buffer.from(await (await page.request.get(`/api/invoices/${invoice.id}/pdf`)).body());
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  const { pdf, names } = await fontsIn(bytes);
  expect(pdf.getTitle()).toBe(`Invoice ${invoice.number}`);
  expect(pdf.getPageCount()).toBe(1);
  // Inter for the text, Jost for the title: never the bare built-in Helvetica.
  expect(names.some((n) => n.startsWith("Inter"))).toBe(true);
  expect(names.some((n) => n.startsWith("Jost"))).toBe(true);
  expect(names.some((n) => n.startsWith("Helvetica"))).toBe(false);
  expect(errors).toEqual([]);
});
