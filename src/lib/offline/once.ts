import { NextResponse } from "next/server";
import type { Model, Types } from "mongoose";

import { connectDb } from "@/lib/db";
import { REQUEST_HEADER } from "@/lib/offline/owner";
import { AppliedChangeModel } from "@/models/applied-change";

/*
 * Sent once (docs/offline.md): a save from the phone's outbox can arrive twice (the answer to the
 * first was lost to the signal), so the server answers the second with what the first did.
 *
 * - An add carries its `requestId`, kept on the record as `clientRequestId` (a unique partial index
 *   under the business or farm): `requestIdOf` reads it, and `sentBefore` finds the record it made
 *   (before saving, and after a clash on that index: the other copy won the race).
 * - A change (PATCH) or a removal (DELETE) names its request id in a header; once it went through,
 *   the same request id is answered as done (`changedOnce`, in every API route), so a change sent
 *   twice is the same change and a removal sent twice is still removed.
 */

/** The request id an add was sent with (letters, digits, dashes; 8 to 64), or null. */
export function requestIdOf(value: unknown): string | null {
  return typeof value === "string" && /^[\w-]{8,64}$/.test(value) ? value : null;
}

/** Where a request id is unique: the business's records, or one farm's. */
export type Scope = { businessId: string } | { farmId: string };

/** The record an add with this request id already made, as stored (null: none, or no request id). */
export async function sentBefore<T>(model: Model<T>, scope: Scope, requestId: string | null) {
  if (!requestId) return null;
  await connectDb();
  return (await model.findOne({ ...scope, clientRequestId: requestId }).lean()) as (T & { _id: Types.ObjectId }) | null;
}

/** How long a change's request id is remembered: longer than any phone keeps one waiting. */
const REMEMBER_DAYS = 60;

/**
 * Runs a change or removal once per request id (named in the `x-fowlex-request` header): sent again
 * after it went through, it's answered `{ repeated: true }` and nothing runs. Without the header,
 * or for a read or an add, it just runs.
 */
export async function changedOnce(request: Request | null, run: () => Promise<Response>): Promise<Response> {
  const id =
    request && (request.method === "PATCH" || request.method === "DELETE") && request.headers.get(REQUEST_HEADER);
  const requestId = id ? requestIdOf(id) : null;
  if (!requestId) return run();
  await connectDb();
  if (await AppliedChangeModel.exists({ _id: requestId })) return NextResponse.json({ repeated: true });
  const response = await run();
  if (response.ok)
    await AppliedChangeModel.updateOne(
      { _id: requestId },
      { $setOnInsert: { expiresAt: new Date(Date.now() + REMEMBER_DAYS * 86_400_000) } },
      { upsert: true },
    );
  return response;
}
