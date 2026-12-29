import { AccountModel } from "./account";
import { ActivityDayModel } from "./activity-day";
import { AdminAuditModel } from "./admin-audit";
import { AdvanceModel } from "./advance";
import { AssetModel } from "./asset";
import { AttendanceModel } from "./attendance";
import { AuditLogModel } from "./audit-log";
import { BalanceEntryModel } from "./balance-entry";
import { BatchModel } from "./batch";
import { BillingInvoiceModel } from "./billing-invoice";
import { BillingPaymentModel } from "./billing-payment";
import { BusinessNoteModel } from "./business-note";
import { BusinessModel } from "./business";
import { CheckedRecordModel } from "./checked-record";
import { CounterModel, PlatformCounterModel } from "./counter";
import { CollectionModel } from "./collection";
import { ContractModel, ContractTemplateModel } from "./contract";
import { ContractChangeModel } from "./contract-change";
import { CustomerModel } from "./customer";
import { DailyLogModel } from "./daily-log";
import { FarmDayModel } from "./farm-day";
import { DataDeletionModel } from "./data-deletion";
import { DealModel } from "./deal";
import { EggSettingModel } from "./egg-setting";
import { EmployeeModel } from "./employee";
import { ExpenseModel } from "./expense";
import { ExpenseCategoryModel } from "./expense-category";
import { ForecastSnapshotModel } from "./forecast-snapshot";
import { FarmModel } from "./farm";
import { FeatureOverrideModel } from "./feature-override";
import { FeatureUseModel } from "./feature-use";
import { HealthEventModel } from "./health-event";
import { HelpArticleModel } from "./help-article";
import { HelpVoteModel } from "./help-vote";
import { HouseModel } from "./house";
import { IncubatorModel } from "./incubator";
import { InventoryItemModel } from "./inventory-item";
import { InviteModel } from "./invite";
import { InvoiceModel } from "./invoice";
import { AnnouncementDismissalModel, AnnouncementModel, AnnouncementReceiptModel } from "./announcement";
import { AnnouncementEmailOpenModel } from "./announcement-email-open";
import { DataRequestModel } from "./data-request";
import { EmailLogModel } from "./email-log";
import { JobRunModel } from "./job-run";
import { ExportJobModel } from "./export-job";
import { JobCursorModel } from "./job-cursor";
import { MetricSnapshotModel } from "./metric-snapshot";
import { MigrationRunModel } from "./migration-run";
import { RateLimitModel } from "./rate-limit";
import { AppliedChangeModel } from "./applied-change";
import { PasskeyModel } from "./passkey";
import { WebAuthnChallengeModel } from "./webauthn-challenge";
import { DeviceSessionModel } from "./device-session";
import { PushDeviceModel } from "./push-device";
import { ReminderSentModel } from "./reminder-sent";
import { PasswordResetModel } from "./password-reset";
import { PaymentModel } from "./payment";
import { PlanModel } from "./plan";
import { PlatformSettingsModel } from "./platform-settings";
import { PlatformUserModel } from "./platform-user";
import { PlatformWithdrawalModel } from "./platform-withdrawal";
import { PaystackAccountModel } from "./paystack-account";
import { PaystackLedgerRowModel } from "./paystack-ledger-row";
import { PayoutModel } from "./payout";
import { PayrollRunModel } from "./payroll-run";
import { RecurringExpenseModel } from "./recurring-expense";
import { ScenarioModel } from "./scenario";
import { SalesOrderModel } from "./sales-order";
import { SettingsModel } from "./settings";
import { StockCountModel } from "./stock-count";
import { StockMovementModel } from "./stock-movement";
import { SubscriptionModel } from "./subscription";
import { SupplierModel } from "./supplier";
import { SupportRequestModel } from "./support-request";
import { SupportVisitModel } from "./support-visit";
import { TreasuryModel } from "./treasury";
import { UserModel } from "./user";
import { VerificationCodeModel } from "./verification-code";
import { WalletModel } from "./wallet";
import { WalletSecurityModel } from "./wallet-security";
import { WalletTransactionModel } from "./wallet-transaction";
import { WebhookEventModel } from "./webhook-event";
import { WithdrawalModel } from "./withdrawal";
import { WithdrawalPinModel } from "./withdrawal-pin";
import { EmailConfirmationModel } from "./email-confirmation";
import { OnboardingModel } from "./onboarding";
import { TermsAcceptanceModel } from "./terms-acceptance";

/** Every model. A new model joins this list so its indexes are built at deploy time. */
export const ALL_MODELS = [
  AccountModel,
  AdminAuditModel,
  AdvanceModel,
  AssetModel,
  AttendanceModel,
  AuditLogModel,
  BalanceEntryModel,
  BatchModel,
  BillingInvoiceModel,
  BillingPaymentModel,
  BusinessNoteModel,
  BusinessModel,
  CheckedRecordModel,
  CounterModel,
  CollectionModel,
  ContractModel,
  ContractChangeModel,
  ContractTemplateModel,
  CustomerModel,
  DailyLogModel,
  FarmDayModel,
  DataDeletionModel,
  DealModel,
  EggSettingModel,
  EmailConfirmationModel,
  EmployeeModel,
  ExpenseCategoryModel,
  ExpenseModel,
  FarmModel,
  FeatureOverrideModel,
  FeatureUseModel,
  ActivityDayModel,
  ForecastSnapshotModel,
  HealthEventModel,
  HelpArticleModel,
  HelpVoteModel,
  HouseModel,
  IncubatorModel,
  InventoryItemModel,
  InviteModel,
  InvoiceModel,
  MetricSnapshotModel,
  EmailLogModel,
  DataRequestModel,
  AnnouncementModel,
  AnnouncementDismissalModel,
  AnnouncementReceiptModel,
  AnnouncementEmailOpenModel,
  JobRunModel,
  ExportJobModel,
  JobCursorModel,
  MigrationRunModel,
  RateLimitModel,
  AppliedChangeModel,
  PasskeyModel,
  WebAuthnChallengeModel,
  DeviceSessionModel,
  PushDeviceModel,
  ReminderSentModel,
  OnboardingModel,
  PasswordResetModel,
  PaymentModel,
  PlanModel,
  PlatformCounterModel,
  PlatformSettingsModel,
  PlatformUserModel,
  PlatformWithdrawalModel,
  PaystackAccountModel,
  PaystackLedgerRowModel,
  PayoutModel,
  PayrollRunModel,
  RecurringExpenseModel,
  SalesOrderModel,
  ScenarioModel,
  SettingsModel,
  StockCountModel,
  StockMovementModel,
  SubscriptionModel,
  SupplierModel,
  SupportRequestModel,
  SupportVisitModel,
  TermsAcceptanceModel,
  TreasuryModel,
  UserModel,
  VerificationCodeModel,
  WalletModel,
  WalletSecurityModel,
  WalletTransactionModel,
  WebhookEventModel,
  WithdrawalModel,
  WithdrawalPinModel,
];

/**
 * Makes every model's collection, and brings its indexes in line with the schema (unique emails,
 * one settings per farm, expiring reset links): missing ones are built, and ones the schema changed
 * or dropped are replaced or removed. Data is never touched, so it's safe to run on every deploy.
 */
export async function ensureIndexes() {
  const built: string[] = [];
  for (const model of ALL_MODELS) {
    await model.createCollection().catch((error: { code?: number }) => {
      if (error.code !== 48) throw error; // 48: already exists.
    });
    // Brings the indexes in line with the schema: adds new ones, and replaces or drops changed ones.
    await model.syncIndexes();
    built.push(model.modelName);
  }
  return built;
}
