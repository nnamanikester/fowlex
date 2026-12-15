// Safe for the browser: data only.

import type { Keep } from "./rules";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABELS, type ExpenseCategory } from "@/lib/expenses/rules";
import { COMMON_ITEMS, type ItemInput } from "@/lib/inventory/rules";

/**
 * What setup offers a new farm, ticked for what it keeps (6.3): the stock most Nigerian farms buy,
 * and the expense categories most farms spend in. Untick what you don't use; nothing is made until
 * "Use these".
 */

/** A stock item setup can add, with who it's for. */
export type StarterItem = ItemInput & { for: Keep[] };

const item = (
  name: string,
  category: ItemInput["category"],
  unit: ItemInput["unit"],
  forKeeps: Keep[],
  extra: Partial<ItemInput> = {},
): StarterItem => ({ name, category, unit, unitKg: null, reorderLevel: null, notes: "", for: forKeeps, ...extra });

const common = (name: string, forKeeps: Keep[]): StarterItem => ({
  ...COMMON_ITEMS.find((i) => i.name === name)!,
  for: forKeeps,
});

/** Every item setup may offer, in the order it lists them. */
export const STARTER_ITEMS: StarterItem[] = [
  common("Starter feed", ["broilers"]),
  common("Grower feed", ["broilers"]),
  common("Finisher feed", ["broilers"]),
  item("Chick mash", "feed", "bag", ["layers"], { unitKg: 25, reorderLevel: 10 }),
  item("Growers mash", "feed", "bag", ["layers"], { unitKg: 25, reorderLevel: 10 }),
  item("Layers mash", "feed", "bag", ["layers"], { unitKg: 25, reorderLevel: 10 }),
  item("Breeder feed", "feed", "bag", ["hatchery"], { unitKg: 25, reorderLevel: 10 }),
  item("Newcastle vaccine (Lasota)", "vaccine", "vial", ["broilers", "layers", "hatchery"], { reorderLevel: 2 }),
  item("Gumboro vaccine", "vaccine", "vial", ["broilers", "layers"], { reorderLevel: 2 }),
  item("Fowl pox vaccine", "vaccine", "vial", ["layers", "hatchery"], { reorderLevel: 1 }),
  common("Multivitamin", ["broilers", "layers", "hatchery"]),
  item("Anticoccidial", "medication", "sachet", ["broilers", "layers"], { reorderLevel: 5 }),
  common("Wood shavings", ["broilers", "layers", "hatchery"]),
  common("Disinfectant", ["broilers", "layers", "hatchery"]),
  item("Egg trays", "packaging", "piece", ["layers", "hatchery"], { reorderLevel: 100 }),
  item("Chick boxes", "packaging", "piece", ["hatchery"], { reorderLevel: 20 }),
  common("Diesel", ["broilers", "layers", "hatchery"]),
];

/** The items a farm that keeps these is offered (each once). */
export const starterItemsFor = (keeps: Keep[]) => STARTER_ITEMS.filter((i) => i.for.some((k) => keeps.includes(k)));

/** The categories setup offers: the built-in ones people choose (bank charges are Fowlex's own). */
export const STARTER_CATEGORIES: { key: ExpenseCategory; name: string }[] = EXPENSE_CATEGORIES.filter(
  (k) => k !== "bank-charges",
).map((key) => ({ key, name: EXPENSE_CATEGORY_LABELS[key] }));

/** Houses a new farm starts with, and the birds each holds until they say otherwise. */
export const DEFAULT_CAPACITY = 1000;
export const MAX_SETUP_HOUSES = 50;
export const houseName = (i: number) => `House ${i + 1}`;
