import { formatNaira } from "@/lib/money";
import { type Built, first } from "./shared";

export function expenseDecided(p: {
  name: string;
  owner: string;
  number: string;
  description: string;
  amountKobo: number;
  approved: boolean;
  note: string;
  link: string;
}): Built {
  return {
    subject: `${p.number} was ${p.approved ? "approved" : "rejected"}`,
    preheader: p.approved
      ? `${formatNaira(p.amountKobo)} for ${p.description} counts now.`
      : `${p.owner} said: ${p.note || "no reason given"}.`,
    title: p.approved ? "Your expense is approved" : "Your expense was rejected",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: p.approved
          ? `${p.owner} approved **${p.number}** (${p.description}, ${formatNaira(p.amountKobo)}). It counts in the books from now.`
          : `${p.owner} rejected **${p.number}** (${p.description}, ${formatNaira(p.amountKobo)}).`,
      },
      ...(!p.approved && p.note ? [{ kind: "note", tone: "warning", title: "Why", text: p.note } as const] : []),
      { kind: "button", label: "Open the expense", href: p.link },
    ],
    reason: "You get this because you recorded this expense.",
  };
}
