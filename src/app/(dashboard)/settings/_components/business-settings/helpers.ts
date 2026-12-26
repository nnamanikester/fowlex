"use client";

import { type SettingsInput } from "@/lib/settings/rules";

export type Values = SettingsInput & { overheadMethod: string };
export type Key =
  | "businessName"
  | "appName"
  | "address"
  | "phone"
  | "email"
  | "numbers"
  | "paymentTermsDays"
  | "vat"
  | "remindOverdue"
  | "bank"
  | "expenseApprovalLimitKobo"
  | "defaultPricePerKgKobo"
  | "stockingDensity"
  | "houseRestDays";

/** The fields each question changes: its errors are the ones it says. */
export const FIELDS: Record<Key, (keyof SettingsInput)[]> = {
  businessName: ["businessName"],
  appName: ["appName"],
  address: ["address"],
  phone: ["phone"],
  email: ["email"],
  numbers: ["invoicePrefix", "nextInvoiceNumber"],
  paymentTermsDays: ["paymentTermsDays"],
  vat: ["vatEnabled", "vatRateBps"],
  remindOverdue: ["remindOverdue"],
  bank: ["bankName", "accountNumber", "accountName"],
  expenseApprovalLimitKobo: ["expenseApprovalLimitKobo"],
  defaultPricePerKgKobo: ["defaultPricePerKgKobo"],
  stockingDensity: ["stockingDensity"],
  houseRestDays: ["houseRestDays"],
};

export const daysWords = (days: number) =>
  days === 0 ? "On delivery" : `${days.toLocaleString("en-NG")} day${days === 1 ? "" : "s"}`;
export const percent = (bps: number) => `${(bps / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}%`;
