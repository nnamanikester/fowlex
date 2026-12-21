import type { Types } from "mongoose";

import { AnnouncementDismissalModel, AnnouncementModel, AnnouncementReceiptModel } from "@/models/announcement";

import type { Migration } from "./runner";

type Old = {
  _id: Types.ObjectId;
  kind: string;
  title: string;
  body?: string;
  audience: { kind: string; planKey?: string | null; businessId?: Types.ObjectId | null };
  emailOwners?: boolean;
  createdAt?: Date;
  startsAt: Date;
};

/**
 * Messages from before the messages redo (7.8) in its shape:
 * - their audience: one plan becomes a list of plans, one business a list of businesses, everyone
 *   stays everyone, and everyone on the team sees them, as they did;
 * - they were all published when written (`publishedAt`), and `emailOwners` becomes `email`;
 * - a What's new becomes one slide of its title and words;
 * - each person's putting one away becomes their receipt (seen and put away then).
 *
 * Only messages still in the old shape (no `audience.people`) are changed, and receipts are only
 * added where missing, so running it again changes nothing.
 */
export const messagesMigration: Migration = {
  id: "2026-12-30-messages",
  description: "Move messages to slides, the new audience and published state, and dismissals to receipts",
  async up({ dryRun, log }) {
    const old = await AnnouncementModel.collection.find<Old>({ "audience.people": { $exists: false } }).toArray();
    const dismissals = await AnnouncementDismissalModel.collection
      .find<{ announcementId: Types.ObjectId; accountId: Types.ObjectId; at: Date }>({})
      .toArray();
    if (!dryRun) {
      if (old.length)
        await AnnouncementModel.collection.bulkWrite(
          old.map((m) => {
            const a = m.audience;
            const audience =
              a.kind === "plan"
                ? {
                    kind: "plans",
                    planKeys: a.planKey ? [a.planKey] : [],
                    states: [],
                    businessIds: [],
                    people: "everyone",
                  }
                : a.kind === "business"
                  ? {
                      kind: "businesses",
                      planKeys: [],
                      states: [],
                      businessIds: a.businessId ? [a.businessId] : [],
                      people: "everyone",
                    }
                  : { kind: "everyone", planKeys: [], states: [], businessIds: [], people: "everyone" };
            return {
              updateOne: {
                filter: { _id: m._id, "audience.people": { $exists: false } },
                update: {
                  $set: {
                    audience,
                    publishedAt: m.createdAt ?? m.startsAt,
                    email: !!m.emailOwners,
                    emailsOpened: 0,
                    slides:
                      m.kind === "news"
                        ? [{ image: null, title: m.title.slice(0, 80), body: (m.body ?? "").slice(0, 400) }]
                        : [],
                    image: null,
                    link: null,
                  },
                  $unset: { emailOwners: "" },
                },
              },
            };
          }),
        );
      if (dismissals.length)
        await AnnouncementReceiptModel.collection.bulkWrite(
          dismissals.map((d) => ({
            updateOne: {
              filter: { announcementId: d.announcementId, accountId: d.accountId },
              update: { $setOnInsert: { seenAt: d.at, dismissedAt: d.at, clickedAt: null } },
              upsert: true,
            },
          })),
        );
    }
    log(`${dryRun ? "Would move" : "Moved"} ${old.length} messages and ${dismissals.length} dismissals`);
    return { messages: old.length, dismissals: dismissals.length };
  },
};
