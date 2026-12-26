import { type Entry, type FeedSource } from "./bags";
import { type Eggs } from "./eggs";
import { type Supply } from "./supplies";

export type LogInput = {
  batchId: string;
  /** The day it's for, or the first day of the week or month it covers. */
  date: string;
  /** The last day it covers, for a week or a month; null for one day. */
  endDate: string | null;
  deaths: number;
  /** Birds that fell sick: they're still alive, so they don't come off the count. */
  sick: number;
  culls: number;
  /** A breeder flock's cocks that died (deaths count the hens); 0 for any other flock. */
  cockDeaths: number;
  /** The feed used, in kg: typed, or worked out from bags when `feedSource` is "bags". */
  feedKg: number;
  feedSource: FeedSource;
  /** Bags opened in the period, when feed is counted by bags. */
  feedBags: number | null;
  /** How full the open bag was at the start, and is now (0 to 1 in quarters), when counted by bags. */
  bagLeftBefore: number | null;
  bagLeft: number | null;
  feedType: string;
  /** The feed item the kg came out of, so stock goes down; null when not tracked. */
  feedItemId: string | null;
  waterLitres: number | null;
  avgWeightGrams: number | null;
  notes: string;
  /** Other things used from stock (drugs, disinfectant, litter, fuel…), each charged to the batch like feed. */
  supplies: Supply[];
  /** Layers: the eggs collected; null for broilers, or a day nobody counted. */
  eggs: Eggs | null;
  entry: Entry;
};
