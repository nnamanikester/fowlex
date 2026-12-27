"use client";

import type { Sla } from "@/lib/help/sla";
import { type SupportPriority, type SupportStatus } from "@/lib/help/support-topics";

export type Ticket = {
  id: string;
  number: string;
  businessId: string;
  businessName: string;
  name: string;
  email: string;
  role: string;
  plan: string;
  topic: string;
  status: SupportStatus;
  page: string;
  assignee: string;
  assigneeId: string | null;
  priority: SupportPriority;
  tags: string[];
  sla: Sla | null;
  firstResponseAt: string | null;
  screenshot: { url: string; name: string } | null;
  appVersion: string;
  userAgent: string;
  createdAt: string;
  events: (
    | { kind: "message"; id: string; from: "person" | "staff"; byName: string; text: string; at: string }
    | { kind: "note"; id: string; byName: string; text: string; at: string }
  )[];
  context: {
    business: { id: string; name: string; status: string; joinedAt: string | null } | null;
    subscription: { status: string; interval: string } | null;
    owner: { name: string; email: string } | null;
    others: { id: string; number: string; topic: string; status: SupportStatus; lastMessageAt: string }[];
  };
  team: { id: string; name: string; isYou: boolean }[];
};
export type Macro = { id: string; title: string; body: string; uses: number };

/** What the inbox's keys ask of the open message: r, n, e, a. */
export type TicketCommands = {
  reply: () => void;
  note: () => void;
  resolve: () => void;
  assignMe: () => void;
};
