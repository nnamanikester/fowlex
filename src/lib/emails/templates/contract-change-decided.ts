import { type Built, first } from "./shared";

export function contractChangeDecided(p: {
  name: string;
  owner: string;
  number: string;
  approved: boolean;
  note: string;
  link: string;
}): Built {
  return {
    subject: `Your change to ${p.number} was ${p.approved ? "approved" : "turned down"}`,
    preheader: p.approved ? "The contract has its new terms." : p.note || "See the contract for why.",
    title: p.approved ? "Your change is approved" : "Your change was turned down",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: p.approved
          ? `${p.owner} approved your change: the contract has its new terms.`
          : `${p.owner} turned down your change${p.note ? `: ${p.note}` : "."}`,
      },
      { kind: "button", label: `Open ${p.number}`, href: p.link },
    ],
    reason: "You get this because you asked for this change.",
  };
}
