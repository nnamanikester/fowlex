import { type Built } from "./shared";

/** A walkthrough, a question or a partnership asked for on fowlex.com, to Fowlex's support inbox. */
export function siteEnquiry(p: {
  want: string;
  name: string;
  phone: string;
  email: string;
  farm: string;
  message: string;
  source: string;
}): Built {
  return {
    subject: `${p.want}: ${p.name}`,
    preheader: `${p.name} (${p.phone}) on fowlex.com. Reply the same working day.`,
    title: p.want,
    greeting: "Hello team,",
    blocks: [
      { kind: "text", text: `${p.name} asked on fowlex.com. We promise a reply the same working day.` },
      {
        kind: "summary",
        rows: [
          { label: "Name", value: p.name, strong: true },
          { label: "Phone", value: p.phone },
          ...(p.email ? [{ label: "Email", value: p.email }] : []),
          ...(p.farm ? [{ label: "Farm", value: p.farm }] : []),
          ...(p.source ? [{ label: "Came from", value: p.source }] : []),
        ],
      },
      ...(p.message ? [{ kind: "note" as const, tone: "info" as const, title: "Their message", text: p.message }] : []),
    ],
    reason: "You get this because this is Fowlex's support email (console, Settings).",
  };
}
