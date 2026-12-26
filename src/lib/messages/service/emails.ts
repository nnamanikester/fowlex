import "server-only";

import { createHmac } from "node:crypto";
import { Types } from "mongoose";

import { emailOf } from "../email";
import { connectDb } from "@/lib/db";
import { sendFowlexTemplate } from "@/lib/emails/send";
import { asPlatform } from "@/lib/tenancy/context";
import { AnnouncementModel } from "@/models/announcement";
import { AnnouncementEmailOpenModel } from "@/models/announcement-email-open";

import { peopleOf } from "./audience";
import { type Doc, contentOf, live } from "./state";

// ---------------------------------------------------------------------------------------------
// Emails

const openSecret = () => process.env.JWT_SECRET ?? "fowlex-dev";
/** The token in a message email's open pixel: who it was sent to, without naming them. */
export const openToken = (id: string, email: string) =>
  createHmac("sha256", openSecret()).update(`${id}:${email.toLowerCase()}`).digest("hex").slice(0, 32);

/** Emails a published message to the people it's for, once (claimed by `emailedAt`); how many it went to. */
export async function emailPeople(id: Types.ObjectId, origin: string) {
  const m = await AnnouncementModel.findOneAndUpdate(
    { _id: id, email: true, emailedAt: null, publishedAt: { $ne: null } },
    { $set: { emailedAt: new Date() } },
    { returnDocument: "after" },
  ).lean<Doc>();
  if (!m) return 0;
  const { people } = await peopleOf(m.audience);
  const seen = new Set<string>();
  let sent = 0;
  for (const p of people) {
    const email = p.email.toLowerCase();
    if (seen.has(email)) continue;
    seen.add(email);
    try {
      await sendFowlexTemplate(
        p.email,
        emailOf(
          contentOf(m),
          p.name,
          origin,
          `${origin}/api/public/messages/opened/${String(m._id)}/${openToken(String(m._id), email)}`,
        ),
        { origin },
      );
      sent++;
    } catch (error) {
      console.error("[messages] emailing", error);
    }
  }
  await AnnouncementModel.updateOne({ _id: m._id }, { $set: { emailedTo: sent } });
  return sent;
}

/**
 * Emails the messages that have started since and asked for one (the daily job, and after
 * publishing one that starts now); how many emails went.
 */
export async function sendDueMessageEmails(origin: string, now = new Date()) {
  await connectDb();
  return asPlatform(async () => {
    const due = await AnnouncementModel.find({ ...live(now), email: true, emailedAt: null }, { _id: 1 }).lean();
    let sent = 0;
    for (const m of due) sent += await emailPeople(m._id, origin);
    return sent;
  });
}

/** An email's open pixel was loaded: counted once per person. */
export async function recordEmailOpen(id: string, token: string) {
  if (!Types.ObjectId.isValid(id) || !/^[0-9a-f]{32}$/.test(token)) return;
  await connectDb();
  try {
    await AnnouncementEmailOpenModel.create({ announcementId: id, token });
    await AnnouncementModel.updateOne({ _id: id }, { $inc: { emailsOpened: 1 } });
  } catch (e) {
    if ((e as { code?: number }).code !== 11000) throw e;
  }
}
