import { type Built, first } from "./shared";

/** The bank account for withdrawals was added or changed: every owner hears of it. */
export function withdrawalBankChanged(p: {
  name: string;
  by: string;
  account: string;
  hours: number;
  link: string;
}): Built {
  return {
    subject: "The bank account for withdrawals changed",
    preheader: `${p.by} set it to ${p.account}. Withdrawals wait ${p.hours} hours.`,
    title: "New bank account for withdrawals",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      { kind: "text", text: `**${p.by}** set the business's bank account for withdrawals to **${p.account}**.` },
      {
        kind: "note",
        tone: "warning",
        text: `For safety, nothing can be withdrawn for the next ${p.hours} hours. Not expected? Tell Fowlex at once (reply to this email): staff can freeze withdrawals.`,
      },
      { kind: "button", label: "See the wallet", href: p.link },
    ],
    reason: "You get this as an owner: changes to where money is withdrawn are told to every owner.",
  };
}
