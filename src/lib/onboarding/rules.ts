// Safe for the browser: no model or database imports here.

/**
 * Signing up and setting up a business (phase 6), as rules both the screens and the server read:
 * what a farm keeps, how many farms, and every screen in order, in the sections the progress bar
 * shows.
 */

export const KEEPS = ["broilers", "layers", "hatchery"] as const;
export type Keep = (typeof KEEPS)[number];
export const KEEP_LABELS: Record<Keep, { title: string; detail: string }> = {
  broilers: { title: "Broilers", detail: "Meat birds, sold live or by weight" },
  layers: { title: "Layers", detail: "Hens for eggs" },
  hatchery: { title: "Hatchery", detail: "Hatching chicks from eggs" },
};

/** What they keep as a farm is called by it: "broiler", "layer" or "hatchery" farms. */
const KEEP_NOUNS: Record<Keep, string> = { broilers: "broiler", layers: "layer", hatchery: "hatchery" };

/** "broiler and layer", "broiler, layer and hatchery": the kind of farm, from what it keeps. */
export function farmKind(keeps: readonly Keep[]) {
  const words = KEEPS.filter((k) => keeps.includes(k)).map((k) => KEEP_NOUNS[k]);
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : (words[0] ?? "poultry");
}

/** How many farms someone runs, as they'd answer it, and the fewest that answer means. */
export const FARM_BANDS = ["1", "2", "3-5", "6+"] as const;
export type FarmBand = (typeof FARM_BANDS)[number];
export const FARM_BAND_LABELS: Record<FarmBand, string> = {
  "1": "One farm",
  "2": "Two farms",
  "3-5": "Three to five",
  "6+": "More than five",
};
export const FARMS_IN: Record<FarmBand, number> = { "1": 1, "2": 2, "3-5": 3, "6+": 6 };

export const INTERVALS = ["monthly", "yearly"] as const;
export type SignupInterval = (typeof INTERVALS)[number];

/** The parts of the progress bar, in order. */
export const SECTIONS = ["You", "Your business", "Your farm", "Getting paid", "Your team"] as const;
export type Section = (typeof SECTIONS)[number];

/** Every screen, in order, with its section. Sign-up's are before the business exists; setup's after. */
export const SIGNUP_SCREENS = [
  "welcome",
  "name",
  "phone",
  "email",
  "password",
  "code",
  "business",
  "keeps",
  "farms",
  "plan",
] as const;
export type SignupScreen = (typeof SIGNUP_SCREENS)[number];

/**
 * Setting the business up, once it's made (6.3–6.5). The farm and its houses are required, the
 * rest can wait ("Skip for now"); the prices screen is only for a farm that sells birds.
 */
export const SETUP_SCREENS = [
  "farm-name",
  "farm-state",
  "farm-address",
  "houses-count",
  "houses",
  "stock",
  "categories",
  "prices",
  "payments",
  "bank",
  "pin",
  "charges",
  "farm-bank",
  "team",
  "done",
] as const;
export type SetupScreen = (typeof SETUP_SCREENS)[number];
/** Screens that can wait: skipped ones come back on the getting-started checklist. */
export const OPTIONAL_SCREENS: SetupScreen[] = ["stock", "categories", "prices", "bank", "pin", "farm-bank", "team"];

/** Online payments' own screens, and recording payments by hand's. */
const ONLINE_SCREENS: SetupScreen[] = ["bank", "pin", "charges"];
const MANUAL_SCREENS: SetupScreen[] = ["farm-bank"];

/**
 * The setup screens for a farm that keeps these and takes payments this way, in order: prices only
 * for birds sold; the bank account, PIN and charges for online payments, the farm's own bank account
 * for payments recorded by hand (neither until the choice is made).
 */
export const setupOrder = (keeps: readonly Keep[], payments: "online" | "manual" | null = null): SetupScreen[] =>
  SETUP_SCREENS.filter(
    (s) =>
      (s !== "prices" || keeps.includes("broilers")) &&
      (!ONLINE_SCREENS.includes(s) || payments === "online") &&
      (!MANUAL_SCREENS.includes(s) || payments === "manual"),
  );

export const SECTION_OF: Record<string, Section> = {
  "farm-name": "Your farm",
  "farm-state": "Your farm",
  "farm-address": "Your farm",
  "houses-count": "Your farm",
  houses: "Your farm",
  stock: "Your farm",
  categories: "Your farm",
  prices: "Your farm",
  payments: "Getting paid",
  bank: "Getting paid",
  pin: "Getting paid",
  charges: "Getting paid",
  "farm-bank": "Getting paid",
  team: "Your team",
  done: "Your team",
  welcome: "You",
  name: "You",
  phone: "You",
  email: "You",
  password: "You",
  code: "You",
  business: "Your business",
  keeps: "Your business",
  farms: "Your business",
  plan: "Your business",
};

/** The roles setup offers, in plain words: what each person does, not what the role is called. */
export const TEAM_CHOICES = [
  { role: "staff", title: "Farm hand", detail: "Logs the day: deaths, feed, eggs. Sees no money." },
  { role: "manager", title: "Manager", detail: "Runs the farm day to day: batches, stock, sales." },
  { role: "sales", title: "Sales", detail: "Sells birds and eggs, and sends invoices." },
  { role: "finance", title: "Accounts", detail: "Keeps the books: expenses, payments, reports." },
  { role: "owner", title: "Partner", detail: "An owner like you: sees and changes everything." },
] as const;
export type TeamChoice = (typeof TEAM_CHOICES)[number]["role"];

export const NAME_MAX = 80;
export const BUSINESS_NAME_MAX = 120;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (value: string) => EMAIL.test(value.trim());

/** "Ada Obi" → "Ada". */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/**
 * How far along someone is, for the progress bar: each section counts the same, and within the
 * one they're in, the screens they've passed. Starts above zero (the welcome counts as begun), so
 * it's honest about the road and never empty.
 */
export function progressOf(screen: string, order: readonly string[]) {
  const section = SECTION_OF[screen];
  const index = SECTIONS.indexOf(section);
  if (screen === "done") return { section, index, share: 1 };
  if (index < 0) return { section: SECTIONS[0], index: 0, share: 0.04 };
  const inSection = order.filter((s) => SECTION_OF[s] === section);
  const at = Math.max(0, inSection.indexOf(screen));
  const within = inSection.length ? at / inSection.length : 0;
  return { section, index, share: Math.max(0.04, (index + within) / SECTIONS.length) };
}
