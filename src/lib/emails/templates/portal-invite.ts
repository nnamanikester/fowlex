import { type Built } from "./shared";

export function portalInvite(p: {
  contact: string;
  customer: string;
  farm: string;
  link: string;
  days: number;
}): Built {
  return {
    subject: `Your account with ${p.farm}`,
    preheader: "See and pay your invoices, orders and statement, any time.",
    title: `Your account with ${p.farm}`,
    greeting: `Hello ${p.contact},`,
    blocks: [
      {
        kind: "text",
        text: `${p.farm} opened an account for **${p.customer}**: see your invoices and pay them online, your orders, contracts and statement, any time.`,
      },
      { kind: "button", label: "Set your password", href: p.link },
      { kind: "note", tone: "info", text: `The link works once and expires in ${p.days} days.` },
    ],
    reason: `You get this because ${p.farm} keeps ${p.customer}'s account.`,
  };
}
