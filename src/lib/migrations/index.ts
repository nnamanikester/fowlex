import { businessesMigration } from "./2026-12-14-businesses";
import { levelsMigration } from "./2026-12-16-levels";
import { levelsRepairMigration } from "./2026-12-17-levels-repair";
import { businessNamesMigration } from "./2026-12-18-business-names";
import { accountsMigration } from "./2026-12-19-accounts";
import { farmForecastsMigration } from "./2026-12-20-farm-forecasts";
import { plansMigration } from "./2026-12-21-plans";
import { subscriptionsMigration } from "./2026-12-22-subscriptions";
import { duplicateDealPaymentsMigration } from "./2026-12-23-duplicate-deal-payments";
import { walletsMigration } from "./2026-12-24-wallets";
import { billingBeforeLedgerMigration } from "./2026-12-25-billing-before-ledger";
import { balanceHistoryMigration } from "./2026-12-26-balance-history";
import { setUpMigration } from "./2026-12-27-set-up";
import { helpGuidesMigration } from "./2026-12-28-help-guides";
import { supportDeskMigration } from "./2026-12-29-support-desk";
import { messagesMigration } from "./2026-12-30-messages";
import { featureSwitchesMigration } from "./2026-12-31-feature-switches";
import { businessHealthMigration } from "./2027-01-01-business-health";
import { todayGuideMigration } from "./2027-01-02-today-guide";
import { logGuidesMigration } from "./2027-01-03-log-guides";
import { sellingGuidesMigration } from "./2027-01-04-selling-guides";
import { batchGuidesMigration } from "./2027-01-05-batch-guides";
import { peopleGuidesMigration } from "./2027-01-07-people-guides";
import { customerGuidesMigration } from "./2027-01-10-customer-guides";
import { settingsGuidesMigration } from "./2027-01-11-settings-guides";
import { storeGuidesMigration } from "./2027-01-12-store-guides";
import { countedItemsMigration } from "./2027-01-13-counted-items";
import { countedGuidesMigration } from "./2027-01-14-counted-guides";
import { countGuidesMigration } from "./2027-01-15-count-guides";
import { shareGuidesMigration } from "./2027-01-16-share-guides";
import { batchFeedGuidesMigration } from "./2027-01-17-batch-feed-guides";
import { storeCheckGuidesMigration } from "./2027-01-18-store-check-guides";
import { addInPickersGuidesMigration } from "./2027-01-19-add-in-pickers-guides";
import { addMoreGuidesMigration } from "./2027-01-20-add-more-guides";
import { openAnywhereGuidesMigration } from "./2027-01-21-open-anywhere-guides";
import { offlineAddsGuidesMigration } from "./2027-01-22-offline-adds-guides";
import { offlineMoreGuidesMigration } from "./2027-01-23-offline-more-guides";
import { countedAgainMigration } from "./2027-01-26-counted-again";
import { farmDayGuidesMigration } from "./2027-01-27-farm-day-guides";
import type { Migration } from "./runner";

/**
 * Every data migration, oldest first. Each runs once per database, at deploy time (yarn db:migrate,
 * before indexes are built), so the code that needs it never meets data it doesn't expect.
 */
export const MIGRATIONS: Migration[] = [
  businessesMigration,
  levelsMigration,
  levelsRepairMigration,
  businessNamesMigration,
  accountsMigration,
  farmForecastsMigration,
  plansMigration,
  subscriptionsMigration,
  duplicateDealPaymentsMigration,
  walletsMigration,
  billingBeforeLedgerMigration,
  balanceHistoryMigration,
  setUpMigration,
  helpGuidesMigration,
  supportDeskMigration,
  messagesMigration,
  featureSwitchesMigration,
  businessHealthMigration,
  todayGuideMigration,
  logGuidesMigration,
  sellingGuidesMigration,
  batchGuidesMigration,
  peopleGuidesMigration,
  customerGuidesMigration,
  settingsGuidesMigration,
  storeGuidesMigration,
  countedItemsMigration,
  countedGuidesMigration,
  countGuidesMigration,
  shareGuidesMigration,
  batchFeedGuidesMigration,
  storeCheckGuidesMigration,
  addInPickersGuidesMigration,
  addMoreGuidesMigration,
  openAnywhereGuidesMigration,
  offlineAddsGuidesMigration,
  offlineMoreGuidesMigration,
  countedAgainMigration,
  farmDayGuidesMigration,
];
