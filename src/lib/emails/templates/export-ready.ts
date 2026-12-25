import { type Built, first } from "./shared";

/** A big "Export everything", ready: the link to download it, signed in, for a few days. */
export function exportReady(p: { name: string; link: string; days: number }): Built {
  return {
    subject: "Your Fowlex export is ready",
    preheader: `Download everything your business keeps on Fowlex. The link works for ${p.days} days.`,
    title: "Your export is ready",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: "Everything your business keeps on Fowlex is in one file: a spreadsheet for each kind of record, and the PDFs of your invoices, statements and payslips.",
      },
      { kind: "button", label: "Download my export", href: p.link },
      {
        kind: "note",
        tone: "info",
        text: `The link works for ${p.days} days, signed in to Fowlex as you. After that, export again from Settings.`,
      },
    ],
    reason: "You get this because you asked to export everything from Fowlex.",
  };
}
