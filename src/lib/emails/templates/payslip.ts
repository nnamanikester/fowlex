import { type Built, first, longDay } from "./shared";

export function payslip(p: {
  name: string;
  farm: string;
  month: string;
  netKobo: number;
  paidOn: string | null;
  net: string;
}): Built {
  return {
    subject: `Your payslip for ${p.month}`,
    preheader: p.paidOn ? `${p.net} paid on ${longDay(p.paidOn)}.` : `${p.net} for ${p.month}.`,
    title: `Your pay for ${p.month}`,
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: p.paidOn
          ? `Your pay for ${p.month}, ${p.net}, was paid on ${longDay(p.paidOn)}.`
          : `Your pay for ${p.month} is ${p.net}.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Month", value: p.month },
          ...(p.paidOn ? [{ label: "Paid on", value: longDay(p.paidOn) }] : []),
          { label: "Take-home pay", value: p.net, strong: true },
        ],
      },
      { kind: "text", text: "Your payslip is attached. Thank you for your work." },
    ],
    reason: `You get this as part of ${p.farm}'s team.`,
  };
}
