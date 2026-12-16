import "server-only";

import mongoose from "mongoose";

import { EmailLogModel } from "@/models/email-log";

export type Email = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Where replies go: the farm's own address, so a customer's reply reaches the farm. */
  replyTo?: string;
  /** Files sent with it: `content` is base64. */
  attachments?: { filename: string; content: string }[];
};

type Sent = Email & { at: string };
const g = globalThis as typeof globalThis & { __fowlexOutbox?: Sent[] };

/** Emails "sent" without a Resend key: printed in development, read by the e2e tests. */
export const outbox = () => (g.__fowlexOutbox ??= []);

/**
 * Who emails come from: EMAIL_FROM ("Fowlex <hello@fowlex.com>"). An address people can answer,
 * not a no-reply one: inboxes trust mail they can reply to (and report) more.
 */
export const DEFAULT_FROM = "Fowlex <hello@fowlex.com>";

/**
 * Sends through Resend's API when RESEND_API_KEY is set. Replies go to the farm's own address when
 * it has one, else to EMAIL_REPLY_TO, so a reply always reaches someone who reads it. Without it (local development and tests)
 * the email is printed to the server console and kept in the outbox instead.
 */
export async function sendEmail(email: Email) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    outbox().push({ ...email, at: new Date().toISOString() });
    console.info(`\n[email] To: ${email.to}\n[email] Subject: ${email.subject}\n${email.text}\n`);
    await logEmail(email, "outbox");
    return;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || DEFAULT_FROM,
      to: [email.to],
      subject: email.subject,
      text: email.text,
      html: email.html,
      ...((email.replyTo || process.env.EMAIL_REPLY_TO) && {
        reply_to: email.replyTo || process.env.EMAIL_REPLY_TO,
      }),
      ...(email.attachments?.length && { attachments: email.attachments }),
    }),
  });
  if (!response.ok) {
    const error = `Resend refused the email (${response.status}): ${await response.text()}`;
    await logEmail(email, "failed", { error });
    throw new Error(error);
  }
  const sent = (await response.json().catch(() => ({}))) as { id?: string };
  await logEmail(email, "sent", { providerId: sent.id ?? null });
}

/**
 * Keeps a line for each email (src/models/email-log.ts) for the console's Operations page: never
 * its body, and never in the way of sending. Only with the database already connected: a script
 * or a test without one sends as before.
 */
async function logEmail(
  email: Email,
  status: "sent" | "outbox" | "failed",
  { providerId = null, error = "" }: { providerId?: string | null; error?: string } = {},
) {
  if (mongoose.connection.readyState !== 1) return;
  try {
    await EmailLogModel.create({ to: email.to, subject: email.subject, status, providerId, error, at: new Date() });
  } catch (e) {
    console.error("[email] logging", e);
  }
}
