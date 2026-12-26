"use client";

import type { JobView } from "@/lib/operations/jobs";
import type { EmailView, Maintenance, WebhookView } from "@/lib/operations/service";
import type { Paged } from "@/lib/paging";

export type State = {
  jobs: JobView[];
  webhooks: Paged<WebhookView>;
  email: { emails: Paged<EmailView>; lastMonth: { sent: number; bounced: number; complained: number; failed: number } };
  maintenance: Maintenance;
};

/** The query for one list's filter and page, as the address has them (page 1 left out). */
export const queryOf = (pairs: Record<string, string | number | undefined>) =>
  new URLSearchParams(
    Object.entries(pairs).filter((p): p is [string, string | number] => !!p[1] && p[1] !== 1) as [string, string][],
  ).toString();

export const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });
