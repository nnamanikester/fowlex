import type { Types } from "mongoose";

import { SupportRequestModel } from "@/models/support-request";

import type { Migration } from "./runner";

type Raw = {
  _id: Types.ObjectId;
  status: string;
  messages: { from: string; at: Date }[];
  priority?: string;
};

/**
 * The Support inbox's new fields on messages sent before it (src/lib/help/support-desk.ts): each
 * gets the normal priority, no tags, nobody's read it yet, when Fowlex first answered (its first
 * staff message), and, while it's open with the person's message last, when it became Fowlex's turn
 * (that message), so its reply timer runs from there. Only messages without a priority are
 * touched, so running it again changes nothing.
 */
export const supportDeskMigration: Migration = {
  id: "2026-12-29-support-desk",
  description: "Give support messages their priority, tags, first answer and reply timer",
  async up({ dryRun, log }) {
    const rows = await SupportRequestModel.collection
      .find<Raw>({ priority: { $exists: false } }, { projection: { status: 1, messages: 1 } })
      .toArray();
    if (!dryRun && rows.length)
      await SupportRequestModel.collection.bulkWrite(
        rows.map((r) => {
          const firstStaff = r.messages.find((m) => m.from === "staff");
          const last = r.messages[r.messages.length - 1];
          return {
            updateOne: {
              filter: { _id: r._id, priority: { $exists: false } },
              update: {
                $set: {
                  priority: "normal",
                  tags: [],
                  seenBy: [],
                  personSeenAt: null,
                  firstResponseAt: firstStaff?.at ?? null,
                  awaitingSince: r.status === "open" && last?.from === "person" ? last.at : null,
                },
              },
            },
          };
        }),
      );
    log(`${dryRun ? "Would update" : "Updated"} ${rows.length} support messages`);
    return { updated: rows.length };
  },
};
