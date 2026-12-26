"use client";

import * as React from "react";
import { Bird, Drumstick, Egg } from "lucide-react";

import type { Keep } from "@/lib/onboarding/rules";

/** The screens of sign-up, in order. Until the password, nothing is sent: it's kept on the phone. */
export const ORDER = [
  "welcome",
  "name",
  "phone",
  "email",
  "password",
  "code",
  "business",
  "keeps",
  "farms",
  "plan",
] as const;
export type Screen = (typeof ORDER)[number];
export const BEFORE_ACCOUNT: Screen[] = ["welcome", "name", "phone", "email", "password"];

export const KEEP_ICONS: Record<Keep, React.ReactNode> = {
  broilers: <Drumstick strokeWidth={1.75} />,
  layers: <Egg strokeWidth={1.75} />,
  hatchery: <Bird strokeWidth={1.75} />,
};

/** What's typed before the account exists, kept on this phone so a reload loses nothing (never the password). */
const DRAFT_KEY = "fowlex.signup";
type Draft = { name: string; phone: string; email: string; screen: Screen };
export function readDraft(): Partial<Draft> {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "{}") as Partial<Draft>;
  } catch {
    return {};
  }
}
export function writeDraft(draft: Draft | null) {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Private browsing: nothing is kept, and nothing breaks.
  }
}

export const RESEND_SECONDS = 30;

/** The errors without one field's: it was just changed. */
export const without = (errors: Record<string, string>, key: string) =>
  Object.fromEntries(Object.entries(errors).filter(([k]) => k !== key));
