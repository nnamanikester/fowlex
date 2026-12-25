import { type Built, first, longDay } from "./shared";

/** Its data has been kept a while, read-only: it's to be deleted on a day, unless the business pays. */
export function dataDeletionScheduled(p: { name: string; business: string; date: string; link: string }): Built {
  return {
    subject: `${p.business}'s data on Fowlex is to be deleted on ${longDay(p.date)}`,
    preheader: "Pay to keep everything, or export what you need before then.",
    title: "Your data is to be deleted",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `${p.business} has been read-only on Fowlex for a while, so its records are to be deleted on **${longDay(p.date)}**. Pay for a plan before then and everything stays, as you left it. Until then you can still open and export all of it.`,
      },
      { kind: "button", label: "Keep my data", href: p.link },
    ],
    reason: "You get this as an owner: the business's Fowlex subscription is yours.",
  };
}
