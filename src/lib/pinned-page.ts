import "server-only";

import type { Model } from "mongoose";

import { type PageAsk, skipOf } from "@/lib/paging";

type Filter = Record<string, unknown>;

/**
 * A page of a query, read from the database, with some records first: `pinned`, in their order
 * (what owes most, what's at risk), then everything else the filter matches in `sort` order. The
 * pinned ids are the few a screen ranks first, never the whole list; the rest is skipped and limited
 * in MongoDB.
 */
export async function pinnedPage(
  model: Model<never>,
  filter: Filter,
  pinned: string[],
  { sort, ask, collation }: { sort: Record<string, 1 | -1>; ask: PageAsk; collation?: { locale: string } },
): Promise<{ docs: Record<string, unknown>[]; total: number }> {
  const and = (extra: Filter): Filter => ({ ...filter, $and: [...((filter.$and as Filter[]) ?? []), extra] });
  const [total, there] = await Promise.all([
    model.countDocuments(filter as never),
    pinned.length
      ? (model.find(and({ _id: { $in: pinned } }) as never, { _id: 1 }).lean() as unknown as Promise<Filter[]>)
      : Promise.resolve([] as Filter[]),
  ]);
  const found = new Set(there.map((d) => String(d._id)));
  const first = pinned.filter((id) => found.has(id));
  const skip = skipOf(ask);
  const head = first.slice(skip, skip + ask.size);
  const left = ask.size - head.length;
  const restQuery = () => {
    const q = model.find((first.length ? and({ _id: { $nin: first } }) : filter) as never);
    if (collation) q.collation(collation);
    return q
      .sort(sort)
      .skip(Math.max(0, skip - first.length))
      .limit(left)
      .lean() as unknown as Promise<Filter[]>;
  };
  const [headDocs, rest] = await Promise.all([
    head.length
      ? (model.find(and({ _id: { $in: head } }) as never).lean() as unknown as Promise<Filter[]>)
      : Promise.resolve([] as Filter[]),
    left > 0 ? restQuery() : Promise.resolve([] as Filter[]),
  ]);
  const byId = new Map(headDocs.map((d) => [String(d._id), d]));
  // One removed between the reads is left out.
  const pinnedDocs = head.map((id) => byId.get(id)).filter((d): d is Filter => !!d);
  return { docs: [...pinnedDocs, ...rest], total };
}
