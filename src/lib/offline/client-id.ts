import { Types } from "mongoose";

import { HttpError } from "@/lib/auth/guard";

/*
 * Ids made on the phone (docs/flows.md, "Added offline, used offline"): a record added with no
 * signal gets its id on the device, so whatever uses it (a contract for a customer added in the
 * same flow) can be saved on the phone too, and both land in order when the signal is back. The
 * server takes the id as the record's `_id` when it's a valid ObjectId nobody has: sent again, it's
 * the same record (never two); taken by anything else, it's refused.
 */

/** The id the phone made (`id` in the body), or none; anything but a 24-hex ObjectId is refused. */
export function clientId(input: Record<string, unknown>): Types.ObjectId | undefined {
  const id = input.id;
  if (id === undefined || id === null || id === "") return undefined;
  if (typeof id !== "string" || !/^[0-9a-f]{24}$/i.test(id))
    throw new HttpError(400, "invalid_id", "That record's id can't be used. Add it again.", "id");
  return new Types.ObjectId(id);
}

/** The phone's id belongs to something else (another business's record, say): refused, never shared. */
export const idTaken = () =>
  new HttpError(409, "id_taken", "That record's id is already used by something else. Add it again.", "id");

/** A save refused because its `_id` is taken (not a name or another unique field). */
export const isIdClash = (error: unknown) => {
  const e = error as { code?: number; keyPattern?: Record<string, unknown>; keyValue?: Record<string, unknown> };
  return e.code === 11000 && !!(e.keyPattern?._id ?? e.keyValue?._id);
};
