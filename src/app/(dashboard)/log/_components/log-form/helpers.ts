"use client";

import { formatRange } from "@/lib/dates";
import { suggestedFeed } from "@/lib/logs/rules";
import type { LogView } from "@/lib/logs/service";

import { type FeedStock, type Values } from "./types";

export const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** The feed for this age: the stock item named after it (Starter, Finisher…), else the first. */
export function feedFor(age: number, feeds: FeedStock[]) {
  const type = suggestedFeed(age);
  const item = feeds.find((f) => f.name.toLowerCase().includes(type.toLowerCase())) ?? feeds[0];
  return item ? { feedType: item.name, feedItemId: item.id } : { feedType: type, feedItemId: null };
}

export const blank = ({ feedType, feedItemId }: { feedType: string; feedItemId: string | null }): Values => ({
  deaths: 0,
  sick: 0,
  culls: 0,
  cockDeaths: 0,
  feedKg: Number.NaN,
  feedSource: "kg",
  feedBags: null,
  bagLeftBefore: null,
  bagLeft: null,
  entry: "detailed",
  feedType,
  feedItemId,
  waterLitres: null,
  avgWeightGrams: null,
  notes: "",
  supplies: [],
  eggs: null,
});
export const fromLog = (l: LogView): Values => ({
  deaths: l.deaths,
  sick: l.sick,
  culls: l.culls,
  cockDeaths: l.cockDeaths ?? 0,
  feedKg: l.feedKg,
  feedSource: l.feedSource,
  feedBags: l.feedBags,
  bagLeftBefore: l.bagLeftBefore,
  bagLeft: l.bagLeft,
  // Saved from here, it's a detailed log, whichever screen wrote it first.
  entry: "detailed",
  feedType: l.feedType,
  feedItemId: l.feedItemId,
  waterLitres: l.waterLitres,
  avgWeightGrams: l.avgWeightGrams,
  notes: l.notes,
  supplies: l.supplies ?? [],
  eggs: l.eggs ?? null,
});
export const day = (d: string) => formatRange({ from: d, to: d });
