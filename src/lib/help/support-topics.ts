/** What a message to Fowlex is about, in plain words. Client-safe: the form and the console read it. */
export const SUPPORT_TOPICS = {
  question: "A question about using Fowlex",
  problem: "Something isn't working",
  money: "Money, payments or the wallet",
  billing: "My Fowlex plan or bill",
  idea: "An idea to make Fowlex better",
  other: "Something else",
} as const;
export type SupportTopic = keyof typeof SUPPORT_TOPICS;
export const SUPPORT_TOPIC_KEYS = Object.keys(SUPPORT_TOPICS) as SupportTopic[];

/** Open: Fowlex's to answer. Waiting: answered, waiting for the person. Resolved: done. */
export const SUPPORT_STATUSES = ["open", "waiting", "resolved"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

export const STATUS_LABELS: Record<SupportStatus, string> = {
  open: "Open",
  waiting: "Answered",
  resolved: "Resolved",
};
