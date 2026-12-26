import { type Built, first } from "./shared";

/** Fowlex's staff answered a message: the answer, and where the whole conversation is. */
export function supportReplied(p: { name: string; number: string; by: string; reply: string; link: string }): Built {
  return {
    subject: `Fowlex answered your message (${p.number})`,
    preheader: p.reply.slice(0, 120),
    title: "We answered your message",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      { kind: "text", text: `**${p.by}** from Fowlex answered:` },
      { kind: "note", tone: "info", text: p.reply },
      { kind: "button", label: "See the conversation", href: p.link },
      { kind: "text", text: "Need more help? Send another message from Help in the app." },
    ],
    reason: `You get this because you sent Fowlex a message (${p.number}).`,
  };
}
