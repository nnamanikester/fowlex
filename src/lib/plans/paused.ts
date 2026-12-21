import { type FeatureSwitches, isOn, pausedOf, type SwitchKey } from "./switches";
import { connectDb } from "@/lib/db";
import { PlatformSettingsModel } from "@/models/platform-settings";

/**
 * Fowlex-wide switches as saved (PlatformSettings.featureSwitches), read fresh: key → `{ on }`,
 * empty when nothing's been switched. The catalog and what they mean are in ./switches.
 */
export async function featureSwitches(): Promise<FeatureSwitches> {
  await connectDb();
  const row = await PlatformSettingsModel.findOne({ key: "platform" }, { featureSwitches: 1 }).lean();
  return (row?.featureSwitches ?? {}) as FeatureSwitches;
}

/** What Fowlex has paused for every business now. */
export const pausedFeatures = async () => pausedOf(await featureSwitches());

/** Whether a switch is on now (the market, or any plan feature, for everyone). */
export const switchedOn = async (key: SwitchKey) => isOn(await featureSwitches(), key);
