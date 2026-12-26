"use client";

import * as React from "react";

import { ConfirmSentence, FlowBar, FlowSheet, nextAction, Question, TextStep, useFlow } from "@/components/flow";
import { type SettingsInput, validateSettings } from "@/lib/settings/rules";

export type Bank = Pick<SettingsInput, "bankName" | "accountNumber" | "accountName">;
type BankStep = "bank" | "number" | "name";
const BANK_ORDER: readonly BankStep[] = ["bank", "number", "name"];

/**
 * The farm's own bank account, where customers paying it directly send money (shown on invoices,
 * the pay page and the portal): the bank, the number, and the name on it (usually the business's),
 * then the sentence. Emptying the bank takes the account off.
 */
export function BankFlow({
  initial,
  name,
  busy,
  problem: failure,
  onClose,
  onSave,
  onChange,
}: {
  initial: Bank;
  name: string;
  busy: boolean;
  problem?: string;
  onClose: () => void;
  onSave: (bank: Bank) => void;
  onChange: () => void;
}) {
  const flow = useFlow(BANK_ORDER);
  const [bank, setBank] = React.useState<Bank>({
    bankName: initial.bankName,
    accountNumber: initial.accountNumber,
    accountName: initial.accountName,
  });
  const [tried, setTried] = React.useState(false);
  const set = (k: keyof Bank, v: string) => {
    onChange();
    setBank((b) => ({ ...b, [k]: v }));
  };
  const removing = !bank.bankName.trim();
  const errors = validateSettings({ ...EMPTY_REST, ...bank });
  const blocker =
    flow.at === "number"
      ? !bank.accountNumber
        ? "Type the 10-digit account number."
        : errors.accountNumber
      : flow.at === "bank"
        ? removing
          ? "Type the bank's name, like GTBank."
          : errors.bankName
        : errors.accountName;
  const next = () => {
    setTried(true);
    if (blocker) return;
    setTried(false);
    flow.next();
  };
  const tidy = (b: Bank): Bank =>
    removing
      ? { bankName: "", accountNumber: "", accountName: "" }
      : { bankName: b.bankName.trim(), accountNumber: b.accountNumber, accountName: b.accountName.trim() };

  return (
    <FlowSheet
      title="Change the bank account"
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={BANK_ORDER.length}
      step={flow.at}
      order={BANK_ORDER}
      bar={
        <FlowBar
          onBack={flow.back}
          busy={busy}
          problem={failure ?? (tried ? blocker : undefined)}
          primary={
            removing && flow.at === "bank" && initial.bankName
              ? { label: "Take the account off", onClick: () => onSave(tidy(bank)), loading: busy }
              : flow.at === "name"
                ? { label: "Save", onClick: () => (blocker ? setTried(true) : onSave(tidy(bank))), loading: busy }
                : nextAction(next)
          }
        />
      }
    >
      {flow.at === "bank" && (
        <Question
          title="Which bank do customers pay into?"
          hint="Shown on invoices, the pay page and the portal for customers paying you directly."
        >
          <TextStep
            id="bankName"
            label="Bank"
            value={bank.bankName}
            onChange={(v) => set("bankName", v)}
            onDone={next}
            placeholder="GTBank"
            maxLength={80}
            invalid={tried && !!blocker}
          />
        </Question>
      )}
      {flow.at === "number" && (
        <Question title={`The ${bank.bankName.trim()} account number?`}>
          <TextStep
            id="accountNumber"
            label="Account number"
            inputMode="numeric"
            maxLength={10}
            placeholder="0123456789"
            value={bank.accountNumber}
            onChange={(v) => set("accountNumber", v.replace(/\D/g, "").slice(0, 10))}
            onDone={next}
            invalid={tried && !!blocker}
          />
        </Question>
      )}
      {flow.at === "name" && (
        <Question title="Whose name is on it?" hint={`Leave it empty if it's ${name}.`}>
          <div className="space-y-5">
            <TextStep
              id="accountName"
              label="Account name"
              placeholder={name}
              maxLength={120}
              value={bank.accountName}
              onChange={(v) => set("accountName", v)}
              invalid={tried && !!blocker}
            />
            <ConfirmSentence>
              Customers paying you directly pay into {bank.accountName.trim() || name}, {bank.accountNumber} at{" "}
              {bank.bankName.trim()}.
            </ConfirmSentence>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}

/** Settings that pass, so only the bank's own mistakes are said while it's asked. */
const EMPTY_REST: Omit<SettingsInput, keyof Bank> = {
  businessName: "x",
  appName: "",
  address: "",
  phone: "",
  email: "",
  invoicePrefix: "INV",
  nextInvoiceNumber: 1,
  paymentTermsDays: 0,
  vatEnabled: false,
  remindOverdue: false,
  vatRateBps: 0,
  expenseApprovalLimitKobo: 0,
  defaultPricePerKgKobo: null,
  stockingDensity: 10,
  houseRestDays: 0,
};
