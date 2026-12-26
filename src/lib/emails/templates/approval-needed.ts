import { formatNaira } from "@/lib/money";
import { type Built, first } from "./shared";

export function approvalNeeded(p: {
  owner: string;
  actor: string;
  number: string;
  description: string;
  amountKobo: number;
  link: string;
}): Built {
  return {
    subject: `${p.actor} spent ${formatNaira(p.amountKobo)}: approve it?`,
    preheader: `${p.number}: ${p.description}. It counts once you approve it.`,
    title: "An expense to approve",
    greeting: `Hi ${first(p.owner)},`,
    blocks: [
      {
        kind: "text",
        text: `${p.actor} recorded an expense above your approval limit. It doesn't count until you approve it.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Expense", value: p.number },
          { label: "For", value: p.description },
          { label: "Recorded by", value: p.actor },
          { label: "Amount", value: formatNaira(p.amountKobo), strong: true },
        ],
      },
      { kind: "button", label: "Approve or reject", href: p.link },
    ],
    reason: "You get this as an owner: you approve spending above the limit.",
  };
}
