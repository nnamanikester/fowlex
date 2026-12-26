/** What the email templates share: the built email's shape and the words they all use. */
import type { EmailContent } from "../layout";

export type Built = { subject: string } & EmailContent;

const NG = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** "28 November 2026". */
export const longDay = (iso: string) => NG.format(new Date(`${iso}T12:00:00Z`));

export const birds = (n: number) => `${n.toLocaleString("en-NG")} bird${n === 1 ? "" : "s"}`;

export const first = (name: string) => name.trim().split(/\s+/)[0] || name;
