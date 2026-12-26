/**
 * The help centre's first guides, written from the app's own screens. The help-guides migration
 * seeds them once; after that they belong to staff, who edit them in the admin console.
 */
import type { GuideInput } from "../catalog";

import { addToHomeScreen } from "./add-to-home-screen";
import { bookABatch } from "./book-a-batch";
import { businessSettings } from "./business-settings";
import { countTheStore } from "./count-the-store";
import { customerPortal } from "./customer-portal";
import { customersAndContracts } from "./customers-and-contracts";
import { detailedDailyLog } from "./detailed-daily-log";
import { feedAndStock } from "./feed-and-stock";
import { financeAndReports } from "./finance-and-reports";
import { followABatch } from "./follow-a-batch";
import { forecasts } from "./forecasts";
import { hatchery } from "./hatchery";
import { inviteYourTeam } from "./invite-your-team";
import { logTheDay } from "./log-the-day";
import { onlinePaymentsAndWallet } from "./online-payments-and-wallet";
import { peopleAndAttendance } from "./people-and-attendance";
import { planAndBilling } from "./plan-and-billing";
import { readTheOverview } from "./read-the-overview";
import { recordAnExpense } from "./record-an-expense";
import { runPayroll } from "./run-payroll";
import { sellNow } from "./sell-now";
import { sendAnInvoice } from "./send-an-invoice";
import { setUpYourFarm } from "./set-up-your-farm";
import { suppliers } from "./suppliers";
import { takeOrders } from "./take-orders";
import { todayAtAGlance } from "./today-at-a-glance";
import { vaccinesAndMedicine } from "./vaccines-and-medicine";
import { withdrawMoney } from "./withdraw-money";

/** In the order the help centre seeds and lists them. */
export const SEED_GUIDES: GuideInput[] = [
  // ——— Getting started ———
  setUpYourFarm,
  bookABatch,
  followABatch,
  readTheOverview,
  todayAtAGlance,
  addToHomeScreen,
  // ——— Daily log ———
  logTheDay,
  detailedDailyLog,
  vaccinesAndMedicine,
  // ——— Feed and stock ———
  feedAndStock,
  countTheStore,
  suppliers,
  hatchery,
  // ——— Selling ———
  sellNow,
  takeOrders,
  customersAndContracts,
  // ——— Invoices ———
  sendAnInvoice,
  customerPortal,
  // ——— Payments and wallet ———
  onlinePaymentsAndWallet,
  withdrawMoney,
  // ——— Payroll ———
  runPayroll,
  peopleAndAttendance,
  // ——— Money and reports ———
  recordAnExpense,
  financeAndReports,
  forecasts,
  // ——— Billing ———
  planAndBilling,
  // ——— Team ———
  inviteYourTeam,
  // ——— Settings ———
  businessSettings,
];
