import { type Built } from "./shared";

export function teamInvite(p: { inviter: string; farm: string; role: string; link: string; days: number }): Built {
  return {
    subject: `${p.inviter} invited you to ${p.farm}`,
    preheader: `Join ${p.farm} on Fowlex as ${p.role.toLowerCase()}.`,
    title: `Join ${p.farm} on Fowlex`,
    blocks: [
      {
        kind: "text",
        text: `**${p.inviter}** invited you to work with ${p.farm} on Fowlex, as **${p.role.toLowerCase()}**: the farm's batches, stock, sales and money in one place.`,
      },
      { kind: "button", label: "Set your name and password", href: p.link },
      { kind: "note", tone: "info", text: `The link works once and expires in ${p.days} days.` },
    ],
    reason: `You get this because ${p.inviter} invited this address.`,
  };
}
