/**
 * Daily log rules, shared by the phone form and the server. Browser-safe. Dates are Lagos days.
 */

export {
  FEED_TYPES,
  BAG_KG,
  FEED_SOURCES,
  ENTRIES,
  BAG_STEP,
  BAG_LEVELS,
  bagPart,
  bagPartWords,
  bagWords,
  bagLevelLabel,
  bagsUsed,
  kgFromBags,
  levelBefore,
  bagCount,
  type FeedSource,
  type Entry,
  type BagMark,
} from "./bags";
export { type LogInput } from "./input";
export { TRAY, EGG_SIZES, EGG_SIZE_LABELS, trays, type EggSize, type Eggs } from "./eggs";
export { MAX_SUPPLIES, SUPPLY_CATEGORIES, type Supply } from "./supplies";
export { SPANS, SPAN_LABELS, MAX_SPAN_DAYS, spanDays, spanChoices, spanLabel, type Span } from "./spans";
export { suggestedFeed, bags, validateLog } from "./validate";
