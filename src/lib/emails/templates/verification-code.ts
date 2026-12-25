import { type Built, first } from "./shared";

const CODE_FOR: Record<string, string> = {
  withdraw: "withdraw from the wallet",
  approve: "approve a withdrawal",
  bank: "change the bank account for withdrawals",
  pin: "set your withdrawal PIN",
  settings: "change who may withdraw",
};

/** A two-step code: six digits, for one thing, for a few minutes. */
export function verificationCode(p: { name: string; code: string; purpose: string; minutes: number }): Built {
  const what = CODE_FOR[p.purpose] ?? "confirm what you're doing";
  return {
    subject: `Your Fowlex code: ${p.code}`,
    preheader: `To ${what}. It works for ${p.minutes} minutes.`,
    title: "Your code",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      { kind: "text", text: `Enter this code in Fowlex to ${what}.` },
      { kind: "code", label: "Code", value: p.code },
      {
        kind: "note",
        tone: "warning",
        text: `It works once, for ${p.minutes} minutes. Fowlex never asks for it by phone or chat. If you didn't ask for it, someone may have your password: change it now.`,
      },
    ],
    reason: "You get this because a code was asked for on your account.",
  };
}
