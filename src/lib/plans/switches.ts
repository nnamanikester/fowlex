/**
 * Fowlex-wide switches: what Fowlex's staff can pause for every business at once, whatever its
 * plan (an outage, a Paystack problem, a staged launch). A plan says what a business may use; a
 * switch sits above it. Saved on PlatformSettings.featureSwitches (key → `{ on }`, missing is on),
 * changed in the console's Settings → Features, and read by entitlementsOf(), so requireFeature,
 * <RequireFeature>, useFeature and everyBusiness({ needs }) all honour a pause with no change of
 * their own.
 *
 * Two kinds, one catalog:
 * - In plans: every switchable (non-core) feature in src/lib/plans/features.ts. Core features have
 *   no switch.
 * - Fowlex-wide: parts of Fowlex no plan sells (the market), read with switchedOn().
 *
 * Each says, in one line, what turning it off does. Keys are stored, so they never change once
 * shipped. Kept free of server imports: the console's page reads it too.
 */
import { FEATURES, type FeatureKey } from "./features";

/** What a business is told when a feature is paused (a 403 `feature_paused`, the paused panel). */
export const PAUSED_MESSAGE = "Fowlex has paused this for now. Your records are safe.";

/** Parts of Fowlex no plan sells, switched on or off for everyone. */
export const PLATFORM_FEATURES = {
  market: {
    label: "Market",
    description: "Where farms sell to buyers on Fowlex.",
    off: "Nobody sees the market: no listings, no orders through it.",
  },
} as const satisfies Record<string, { label: string; description: string; off: string }>;

export type PlatformFeatureKey = keyof typeof PLATFORM_FEATURES;

/** The features a plan may include or leave out (not core): the ones with a switch. */
export type PlanSwitchKey = {
  [K in FeatureKey]: (typeof FEATURES)[K]["core"] extends true ? never : K;
}[FeatureKey];

/** What turning each plan feature off does, in the words businesses would notice. */
const OFF: Record<PlanSwitchKey, string> = {
  online_payments:
    "Customers pay into the farm's bank account instead of online; the wallet, top-ups, withdrawals and paying by Paystack show as paused.",
  payroll: "Payroll and attendance show as paused; nobody can work out or pay a month's pay.",
  contracts: "Contracts show as paused, and customers can't open their portal.",
  analytics: "Analytics and forecasts show as paused.",
  recurring: "Repeating expenses stop being made, and nobody can set up new ones.",
  layers: "Nobody can place a new laying flock; flocks already placed stay as they are.",
  branding: "Emails, PDFs and pay pages go out in Fowlex's colours instead of the farm's.",
  hatchery: "The hatchery shows as paused, and its reminders stop.",
  what_if: "The what-if planner shows as paused.",
  audit_log: "The audit log shows as paused; changes are still recorded.",
  priority_support: "Nothing changes in the app yet: priority support is answered by the team, not the code.",
};

export type SwitchKey = PlanSwitchKey | PlatformFeatureKey;
export type SwitchGroup = "plans" | "platform";
export type SwitchEntry = { key: SwitchKey; group: SwitchGroup; label: string; description: string; off: string };

/** Every switch, in plans first (in the feature catalog's order), then Fowlex-wide. */
export const SWITCHES: SwitchEntry[] = [
  ...(Object.keys(OFF) as PlanSwitchKey[]).map((key) => ({
    key,
    group: "plans" as const,
    label: FEATURES[key].label,
    description: FEATURES[key].description,
    off: OFF[key],
  })),
  ...(Object.keys(PLATFORM_FEATURES) as PlatformFeatureKey[]).map((key) => ({
    key,
    group: "platform" as const,
    ...PLATFORM_FEATURES[key],
  })),
];

export const SWITCH_KEYS = SWITCHES.map((s) => s.key);

export const isSwitch = (key: unknown): key is SwitchKey =>
  typeof key === "string" && (SWITCH_KEYS as string[]).includes(key);
export const isPlatformFeature = (key: unknown): key is PlatformFeatureKey =>
  typeof key === "string" && key in PLATFORM_FEATURES;

/** As saved: key → `{ on }`. A key that's missing is on. */
export type FeatureSwitches = Partial<Record<string, { on?: boolean | null } | null>>;

/** Whether a switch is on: anything but a saved `{ on: false }` is. */
export const isOn = (switches: FeatureSwitches | null | undefined, key: SwitchKey) => switches?.[key]?.on !== false;

/** The switches that are off, in the catalog's order (unknown keys left out). */
export const pausedOf = (switches: FeatureSwitches | null | undefined): SwitchKey[] =>
  SWITCH_KEYS.filter((k) => !isOn(switches, k));
