export const BATCH_TYPES = ["broiler", "layer"] as const;
export type BatchType = (typeof BATCH_TYPES)[number];
export const BATCH_TYPE_LABELS: Record<BatchType, string> = { broiler: "Broilers", layer: "Layers" };
export const BATCH_STATUSES = ["active", "selling", "closed"] as const;

/** Breeds common on Nigerian farms, offered as suggestions; any name is allowed. */
export const BREEDS = ["Arbor Acres", "Cobb 500", "Ross 308", "Hubbard", "Marshall"];
export const LAYER_BREEDS = ["Isa Brown", "Lohmann Brown", "Hy-Line Brown", "Bovans Brown", "Shaver Brown"];

export const LIMITS = {
  chicks: 1_000_000,
  pricePerChickKobo: 10_000_000, // ₦100,000: beyond any real chick price.
  sellAgeDays: [21, 140],
  weightGrams: [500, 6000],
  ageAtPlacementDays: 30,
  daysAhead: 90,
  daysBack: 365,
  /** Layers start laying at 16 to 25 weeks old, and lay for 20 to 90 weeks. */
  pointOfLayAgeDays: [112, 175],
  layWeeks: [20, 90],
} as const;

export const DEFAULTS = { targetSellAgeDays: 42, targetWeightGrams: 2200 };
/** Point of lay at 18 weeks old; a year of laying. */
export const LAYER_DEFAULTS = { pointOfLayAgeDays: 126, layWeeks: 52 };

export type BatchInput = {
  /** Broilers grow to be sold as meat; layers grow to lay eggs. */
  type: BatchType;
  houseId: string;
  placedOn: string;
  breed: string;
  delivered: number;
  deadOnArrival: number;
  freeExtras: number;
  pricePerChickKobo: number;
  supplierName: string;
  /** The hatchery as a saved supplier; null when only its name is typed in. */
  supplierId?: string | null;
  ageAtPlacementDays: number;
  targetSellAgeDays: number;
  targetWeightGrams: number;
  /** Layers: the age they start laying, and for how many weeks. */
  pointOfLayAgeDays: number;
  layWeeks: number;
  /**
   * Layers kept with cocks so their eggs are fertile and can be set to hatch. `cocks` is the
   * cocks placed with the hens (0 for any other flock); `delivered` counts the hens.
   */
  breeder: boolean;
  cocks: number;
  /** What a cock cost: they're bought with the hens, so they go into the same expense. */
  pricePerCockKobo?: number;
  notes: string;
};
