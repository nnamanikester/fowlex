import { type Built, first } from "./shared";

export function contractChangeAsked(p: { owner: string; actor: string; number: string; link: string }): Built {
  return {
    subject: `${p.actor} asks to change ${p.number}`,
    preheader: "Nothing changes until you approve it.",
    title: "A contract change to approve",
    greeting: `Hi ${first(p.owner)},`,
    blocks: [
      {
        kind: "text",
        text: `${p.actor} asked to change the terms of **${p.number}**. Nothing changes until you approve it.`,
      },
      { kind: "button", label: "Review the change", href: p.link },
    ],
    reason: "You get this as an owner: you approve changes to agreed contracts.",
  };
}
