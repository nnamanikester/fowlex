"use client";

import type { ExpenseView } from "@/lib/expenses/service";
import { changeOrKeep } from "@/lib/offline/change";

/*
 * An expense's steps with no signal (docs/offline.md, "Spending"): approving, turning down and
 * marking paid (cash, a transfer from the farm's own bank, POS) are saved on the phone first and sent
 * once. Paying through Paystack needs a signal.
 */
export type Step = "approve" | "reject" | "paid";

const WORDS: Record<Step, string> = { approve: "Approved", reject: "Turned down", paid: "Marked paid" };

/**
 * Takes a step on an expense: with a signal it's done now (the expense as saved); with none it's kept
 * on the phone (`queued`), carrying when it was decided, so it lands with who and when.
 */
export function expenseStep(
  expense: Pick<ExpenseView, "id" | "number">,
  step: Step,
  body: Record<string, unknown> = {},
) {
  return changeOrKeep<ExpenseView>(
    `/api/expenses/${expense.id}/${step}`,
    { ...body, ...(step !== "paid" && { decidedAt: new Date().toISOString() }) },
    { label: `${WORDS[step]}: ${expense.number}`, method: "POST" },
  );
}

/** "EXP-2026-0042 approved on this phone. It sends by itself when you're online." */
export const stepOnPhone = (expense: Pick<ExpenseView, "number">, step: Step) =>
  `${expense.number} ${WORDS[step].toLowerCase()} on this phone. It sends by itself when you're online.`;
