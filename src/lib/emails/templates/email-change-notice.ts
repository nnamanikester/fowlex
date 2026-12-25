import { type Built, first } from "./shared";

/** Told at the old address: a move to a new email was asked for, or has happened. */
export function emailChangeNotice(p: { name: string; newEmail: string; done: boolean; link: string }): Built {
  return {
    subject: p.done ? "Your Fowlex email was changed" : "Someone asked to change your Fowlex email",
    preheader: p.done ? `You now sign in with ${p.newEmail}.` : `A code was sent to ${p.newEmail}.`,
    title: p.done ? "Your email was changed" : "A change of email was asked for",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: p.done
          ? `Your Fowlex account now uses **${p.newEmail}**. Emails from Fowlex go there from now on.`
          : `Someone signed in to your Fowlex account asked to use **${p.newEmail}** instead of this address. Nothing changes unless the code sent there is entered.`,
      },
      {
        kind: "note",
        tone: "warning",
        text: "If this wasn't you, reset your password now and write to support@fowlex.com.",
      },
      { kind: "button", label: "Reset my password", href: p.link },
    ],
    reason: "You get this because it's about the Fowlex account for this email.",
  };
}
