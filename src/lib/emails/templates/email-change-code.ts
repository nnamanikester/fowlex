import { type Built, first } from "./shared";

/** The code that moves an account to a new email address, sent to the new address. */
export function emailChangeCode(p: { name: string; code: string; minutes: number }): Built {
  return {
    subject: `${p.code} is your Fowlex code`,
    preheader: `Enter it in Fowlex to use this email. It works for ${p.minutes} minutes.`,
    title: "Confirm your new email",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      { kind: "text", text: "Enter this code in Fowlex, under My account, to sign in with this email from now on." },
      { kind: "code", label: "Your code", value: p.code },
      {
        kind: "note",
        tone: "info",
        text: `It works once, for ${p.minutes} minutes. If you didn't ask for this, ignore this email: nothing changes.`,
      },
    ],
    reason: "You get this because someone asked to move a Fowlex account to this email.",
  };
}
