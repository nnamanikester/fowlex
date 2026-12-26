// Safe for the browser: no model or database imports here (the models import these, not the reverse).

export {
  INCUBATION_DAYS,
  TRANSFER_DAY,
  INCUBATOR_ROLES,
  INCUBATOR_ROLE_LABELS,
  INCUBATOR_STATUSES,
  INCUBATOR_STATUS_LABELS,
  MAX_EGGS,
  validateIncubator,
  type IncubatorRole,
  type IncubatorStatus,
  type IncubatorInput,
} from "./incubators";
export {
  hatchDayOf,
  eggDays,
  MAX_EGG_AGE_DAYS,
  validateSetting,
  incubationDay,
  type EggSpell,
  type SettingInput,
} from "./eggs";
export {
  SETTING_STATUSES,
  CLEARS_TO,
  CANDLING_FROM_DAY,
  TRANSFER_FROM_DAY,
  fertility,
  validateCandling,
  validateTransfer,
  HATCH_DESTINATIONS,
  HATCH_FROM_DAY,
  validateHatch,
  hatchRates,
  costPerChick,
  type SettingStatus,
  type ClearsTo,
  type CandlingInput,
  type TransferInput,
  type HatchDestination,
  type HatchInput,
} from "./stages";
export {
  CANDLE_DAY,
  HATCHERY_TASKS,
  TASK_LABELS,
  hatcheryEvents,
  type HatcheryTask,
  type HatcheryEvent,
} from "./tasks";
export { breederStandard } from "./standard";
