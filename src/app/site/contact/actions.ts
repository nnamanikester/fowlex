"use server";

import { headers } from "next/headers";

import { type EnquiryErrors, saveEnquiry } from "@/lib/site/enquiries";
import { ipOf, RateLimited } from "@/lib/rate-limit";

export type EnquiryState =
  | { status: "idle" }
  | { status: "sent"; name: string }
  | { status: "invalid"; errors: EnquiryErrors }
  | { status: "busy"; message: string };

/** The contact page's form, sent (a Server Action: fowlex.com has no APIs, and it works with no script). */
export async function enquire(_: EnquiryState, form: FormData): Promise<EnquiryState> {
  const input: Record<string, unknown> = Object.fromEntries(form);
  try {
    input.source = JSON.parse(String(form.get("source") || "null"));
  } catch {
    input.source = null;
  }
  try {
    const done = await saveEnquiry(input, { ip: ipOf(await headers()) });
    return done.ok
      ? {
          status: "sent",
          name: String(input.name ?? "")
            .trim()
            .split(/\s+/)[0],
        }
      : { status: "invalid", errors: done.errors };
  } catch (error) {
    if (error instanceof RateLimited) return { status: "busy", message: error.message };
    throw error;
  }
}
