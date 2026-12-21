import { describe, expect, it } from "vitest";

import { emailLog, webhookEvents } from "./service";
import { EmailLogModel } from "@/models/email-log";
import { WebhookEventModel } from "@/models/webhook-event";
import { setupTestDb } from "@/test/db";

setupTestDb();

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

/** `n` of Paystack's events, a minute apart, newest last; every third never finished. */
async function events(n: number) {
  await WebhookEventModel.collection.insertMany(
    Array.from({ length: n }, (_, i) => ({
      key: `charge.success:ref_${i}`,
      event: "charge.success",
      reference: `ref_${i}`,
      payload: {},
      handledAt: i % 3 ? minutesAgo(n - i) : null,
      error: i % 3 ? "" : "Paystack timed out",
      createdAt: minutesAgo(n - i),
      updatedAt: minutesAgo(n - i),
    })),
  );
  await WebhookEventModel.syncIndexes();
}

/** `n` emails, a minute apart, newest last; every fourth bounced. */
async function emails(n: number) {
  await EmailLogModel.collection.insertMany(
    Array.from({ length: n }, (_, i) => ({
      to: `p${i}@f.com`,
      subject: "Your invoice",
      status: i % 4 ? "delivered" : "bounced",
      providerId: null,
      error: "",
      at: minutesAgo(n - i),
      reportedAt: null,
    })),
  );
  await EmailLogModel.syncIndexes();
}

describe("the Operations page's lists, paged", () => {
  it("pages Paystack's events newest first, all or those not handled, with the total", async () => {
    await events(7);
    const first = await webhookEvents({ size: 2 });
    expect(first).toMatchObject({ total: 7, page: 1, size: 2 });
    expect(first.rows.map((r) => r.reference)).toEqual(["ref_6", "ref_5"]);
    const failed = await webhookEvents({ failed: true, page: 2, size: 2 });
    expect(failed).toMatchObject({ total: 3, page: 2 });
    expect(failed.rows.map((r) => [r.reference, r.state])).toEqual([["ref_0", "failed"]]);
  });

  it("pages the emails newest first, by status, with the total and the month's trouble", async () => {
    await emails(8);
    const first = await emailLog({ size: 3 });
    expect(first.emails).toMatchObject({ total: 8, page: 1, size: 3 });
    expect(first.emails.rows.map((e) => e.to)).toEqual(["p7@f.com", "p6@f.com", "p5@f.com"]);
    expect(first.lastMonth).toMatchObject({ sent: 8, bounced: 2 });
    const bounced = await emailLog({ status: "bounced", page: 2, size: 1 });
    expect(bounced.emails).toMatchObject({ total: 2, rows: [{ to: "p0@f.com" }] });
  });

  it("opens the first page of 10,000 events and 10,000 emails in under a second each", async () => {
    await events(10_000);
    await emails(10_000);
    let started = performance.now();
    const webhooks = await webhookEvents({ failed: true });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(webhooks).toMatchObject({ total: 3_334, size: 50 });
    expect(webhooks.rows).toHaveLength(50);
    started = performance.now();
    const log = await emailLog({ status: "bounced" });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(log.emails).toMatchObject({ total: 2_500, size: 50 });
    expect(log.emails.rows).toHaveLength(50);
  }, 60_000);
});
