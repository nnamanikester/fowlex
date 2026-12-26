"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import {
  AmountStep,
  AnswerRow,
  Answers,
  ConfirmSentence,
  CountStep,
  FlowBar,
  FlowSheet,
  nextAction,
  Question,
  QuestionSheet,
  TextStep,
  useFlow,
  YesNo,
} from "@/components/flow";
import { Field } from "@/components/auth";
import { Panel } from "@/components/kit";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Input, Textarea } from "@/components/ui/input";
import { apiRequest } from "@/lib/auth/client";
import { naira, unbroken } from "@/lib/flows/words";
import { businessNameOf, formatInvoiceNumber, type SettingsInput, validateSettings } from "@/lib/settings/rules";
import { useAction } from "@/lib/use-action";
import { useToday } from "@/lib/use-today";

type Values = SettingsInput & { overheadMethod: string };
type Key =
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
const FIELDS: Record<Key, (keyof SettingsInput)[]> = {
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
const percent = (bps: number) => `${(bps / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}%`;

/**
 * The business's settings in small groups (docs/flows.md, "Settings and account"): each one an
 * answer, and a tap asks that one question again and saves it. The farm's bank account is a short
 * flow of its own. Owners only.
 */
export function BusinessSettings({ initial }: { initial: Values }) {
  const router = useRouter();
  const year = useToday()?.slice(0, 4);
  const [values, setValues] = React.useState(initial);
  const [asking, setAsking] = React.useState<Key | null>(null);
  const [draft, setDraft] = React.useState(initial);
  const [tried, setTried] = React.useState(false);
  const action = useAction();

  const ask = (key: Key) => {
    action.clear();
    setTried(false);
    setDraft(values);
    setAsking(key);
  };
  const close = () => setAsking(null);
  const set = <K extends keyof Values>(k: K, value: Values[K]) => {
    action.clear();
    setDraft((d) => ({ ...d, [k]: value }));
  };
  const errors = validateSettings(draft);
  const error = asking ? FIELDS[asking].map((f) => errors[f]).find(Boolean) : undefined;

  const save = (next: Values = draft) => {
    setTried(true);
    const wrong = asking ? FIELDS[asking].map((f) => validateSettings(next)[f]).find(Boolean) : undefined;
    if (wrong) return;
    void action.run(() => apiRequest<Values>("/api/settings", "PATCH", next), {
      success: "Saved.",
      onSuccess: (saved) => {
        setValues(saved);
        setAsking(null);
        router.refresh();
      },
    });
  };

  const name = businessNameOf(values);
  const card = {
    onClose: close,
    busy: action.busy,
    problem: action.failure?.message ?? (tried ? error : undefined),
    save: { label: "Save", onClick: () => save(), loading: action.busy },
  };
  const text = (
    key: "businessName" | "appName" | "phone" | "email",
    props: Partial<React.ComponentProps<typeof TextStep>>,
  ) => (
    <TextStep
      id={key}
      label={props.label ?? key}
      value={draft[key]}
      onChange={(v) => set(key, v)}
      onDone={() => save()}
      invalid={tried && !!errors[key]}
      {...props}
    />
  );

  return (
    <div className="space-y-6">
      <Answers title="Business" description="Your names, and how customers reach you.">
        <AnswerRow
          label="Business name"
          value={values.businessName}
          hint="On invoices, receipts, statements, payslips, contracts and reports."
          onChange={() => ask("businessName")}
        />
        <AnswerRow
          label="App name"
          value={values.appName}
          empty={`The business name, ${name}`}
          hint="In the app, on your order link, the customer portal and emails."
          onChange={() => ask("appName")}
        />
        <AnswerRow label="Address" value={values.address} onChange={() => ask("address")} />
        <AnswerRow label="Phone" value={values.phone} onChange={() => ask("phone")} />
        <AnswerRow label="Email" value={values.email} onChange={() => ask("email")} />
      </Answers>

      <Answers title="Invoices" description="Numbering, days to pay, VAT and where customers pay.">
        <AnswerRow
          label="Next invoice number"
          value={year ? unbroken(formatInvoiceNumber(values.invoicePrefix, year, values.nextInvoiceNumber)) : "…"}
          onChange={() => ask("numbers")}
        />
        <AnswerRow
          label="Days customers have to pay"
          value={daysWords(values.paymentTermsDays)}
          hint="Unless their contract says otherwise."
          onChange={() => ask("paymentTermsDays")}
        />
        <AnswerRow
          label="VAT"
          value={values.vatEnabled ? `${percent(values.vatRateBps)} on invoices` : "Not charged"}
          onChange={() => ask("vat")}
        />
        <AnswerRow
          label="Payment reminders"
          value={values.remindOverdue ? "On" : "Off"}
          hint={
            values.remindOverdue
              ? "Customers get an email the day after an invoice is due, then a week, two weeks and a month on."
              : "No reminders sent."
          }
          onChange={() => ask("remindOverdue")}
        />
        <AnswerRow
          label="Bank account customers pay into"
          value={
            values.bankName && values.accountNumber
              ? `${values.bankName} · ${values.accountNumber} · ${values.accountName || name}`
              : ""
          }
          onChange={() => ask("bank")}
        />
      </Answers>

      <Answers title="Approvals and pricing">
        <AnswerRow
          label="Expenses need an owner's approval above"
          value={naira(values.expenseApprovalLimitKobo)}
          onChange={() => ask("expenseApprovalLimitKobo")}
        />
        <AnswerRow
          label="Price per kg to start a sale with"
          value={values.defaultPricePerKgKobo === null ? "" : naira(values.defaultPricePerKgKobo)}
          empty="Set each time"
          hint="When the customer has no contract."
          onChange={() => ask("defaultPricePerKgKobo")}
        />
      </Answers>

      <Answers title="Houses and biosecurity" description="Used when adding houses and placing batches.">
        <AnswerRow
          label="Stocking density"
          value={`${values.stockingDensity.toLocaleString("en-NG")} birds per m²`}
          hint="A house's size is suggested from its floor area at this."
          onChange={() => ask("stockingDensity")}
        />
        <AnswerRow
          label="Rest between batches"
          value={daysWords(values.houseRestDays).replace("On delivery", "None")}
          hint="Cleaning and downtime after a batch leaves. Placing sooner asks to be sure."
          onChange={() => ask("houseRestDays")}
        />
      </Answers>

      <Panel title="Costing">
        <p className="text-sm font-semibold text-fg">Shared costs are split by bird-days</p>
        <p className="mt-1 max-w-2xl text-sm text-fg-muted">
          Rent, power, salaried staff and depreciation for a month are shared across the batches on the farm that month,
          in proportion to how many birds each had and for how many days. A batch of 1,000 birds for 30 days carries
          three times the share of 1,000 birds for 10 days.
        </p>
      </Panel>

      {asking === "businessName" && (
        <QuestionSheet
          {...card}
          title="Change the business name"
          question="What's the business's registered name?"
          hint="On invoices, receipts, statements, payslips, contracts and reports."
        >
          {text("businessName", { label: "Business name", maxLength: 120, autoComplete: "organization" })}
        </QuestionSheet>
      )}
      {asking === "appName" && (
        <QuestionSheet
          {...card}
          title="Change the app name"
          question="What does the farm go by?"
          hint={`In the app, on your order link, the customer portal and emails. Leave it empty to use ${name}.`}
        >
          {text("appName", { label: "App name", maxLength: 60, placeholder: name })}
        </QuestionSheet>
      )}
      {asking === "address" && (
        <QuestionSheet {...card} title="Change the address" question="What's the business's address?">
          <label htmlFor="address" className="sr-only">
            Address
          </label>
          <Textarea
            id="address"
            rows={3}
            autoFocus
            autoComplete="street-address"
            value={draft.address}
            onChange={(e) => set("address", e.target.value)}
            className="text-lg sm:text-lg"
          />
        </QuestionSheet>
      )}
      {asking === "phone" && (
        <QuestionSheet {...card} title="Change the phone" question="Which number do customers call?">
          {text("phone", {
            label: "Phone",
            type: "tel",
            inputMode: "tel",
            autoComplete: "tel",
            placeholder: "0803 000 0000",
          })}
        </QuestionSheet>
      )}
      {asking === "email" && (
        <QuestionSheet {...card} title="Change the email" question="Which email do customers write to?">
          {text("email", { label: "Email", type: "email", inputMode: "email", placeholder: "hello@yourfarm.com" })}
        </QuestionSheet>
      )}
      {asking === "numbers" && (
        <QuestionSheet
          {...card}
          title="Change invoice numbers"
          question="How should invoice numbers go?"
          hint={
            <span aria-live="polite">
              The next one:{" "}
              <strong className="text-fg">
                {year && Number.isSafeInteger(draft.nextInvoiceNumber)
                  ? unbroken(formatInvoiceNumber(draft.invoicePrefix || "INV", year, draft.nextInvoiceNumber))
                  : "…"}
              </strong>
            </span>
          }
        >
          <div className="space-y-5">
            <Field id="invoicePrefix" label="It starts with" hint="1 to 6 capital letters or digits, like INV.">
              {(a11y) => (
                <Input
                  {...a11y}
                  value={draft.invoicePrefix}
                  maxLength={6}
                  onChange={(e) => set("invoicePrefix", e.target.value.toUpperCase())}
                  className="h-14 font-mono text-xl uppercase sm:text-xl"
                />
              )}
            </Field>
            <CountStep
              id="nextInvoiceNumber"
              label="The next number"
              unit="number"
              min={1}
              value={draft.nextInvoiceNumber}
              onChange={(n) => set("nextInvoiceNumber", n)}
            />
          </div>
        </QuestionSheet>
      )}
      {asking === "paymentTermsDays" && (
        <QuestionSheet
          {...card}
          title="Change the days to pay"
          question="How many days do customers have to pay an invoice?"
          hint="0 is on delivery. A customer's contract can say otherwise."
        >
          <CountStep
            id="paymentTermsDays"
            label="Days to pay"
            unit="days"
            min={0}
            max={365}
            quick={[0, 7, 14, 30]}
            value={draft.paymentTermsDays}
            onChange={(n) => set("paymentTermsDays", n)}
          />
        </QuestionSheet>
      )}
      {asking === "vat" && (
        <QuestionSheet {...card} title="Change VAT" question="Do you charge VAT on invoices?">
          <div className="space-y-5">
            <YesNo
              value={draft.vatEnabled}
              onAnswer={(yes) => set("vatEnabled", yes)}
              yes="Yes, charge VAT"
              no="No VAT"
            />
            {draft.vatEnabled && (
              <Field id="vatRateBps" label="At what rate? (%)">
                {(a11y) => (
                  <DecimalInput
                    {...a11y}
                    decimals={2}
                    className="num h-14 text-xl sm:text-xl"
                    value={Number.isFinite(draft.vatRateBps) ? draft.vatRateBps / 100 : null}
                    onValueChange={(n) => set("vatRateBps", n === null ? Number.NaN : Math.round(n * 100))}
                  />
                )}
              </Field>
            )}
          </div>
        </QuestionSheet>
      )}
      {asking === "remindOverdue" && (
        <QuestionSheet
          {...card}
          save={null}
          title="Change payment reminders"
          question="Email customers when an invoice is overdue?"
          hint="The day after it's due, then a week, two weeks and a month on."
        >
          <YesNo
            value={draft.remindOverdue}
            yes="Yes, remind them"
            no="No reminders"
            onAnswer={(yes) => {
              set("remindOverdue", yes);
              save({ ...draft, remindOverdue: yes });
            }}
          />
        </QuestionSheet>
      )}
      {asking === "bank" && (
        <BankFlow
          initial={values}
          name={name}
          busy={action.busy}
          problem={action.failure?.message}
          onClose={close}
          onSave={(bank) => save({ ...values, ...bank })}
          onChange={action.clear}
        />
      )}
      {asking === "expenseApprovalLimitKobo" && (
        <QuestionSheet
          {...card}
          title="Change the approval limit"
          question="Above what amount does an expense wait for an owner's approval?"
          hint="Until it's approved it doesn't count."
        >
          <AmountStep
            id="expenseApprovalLimitKobo"
            label="The amount"
            value={draft.expenseApprovalLimitKobo}
            onChange={(k) => set("expenseApprovalLimitKobo", k ?? Number.NaN)}
            invalid={tried && !!errors.expenseApprovalLimitKobo}
          />
        </QuestionSheet>
      )}
      {asking === "defaultPricePerKgKobo" && (
        <QuestionSheet
          {...card}
          title="Change the price per kg"
          question="What price per kg should a sale start with?"
          hint="When the customer has no contract. Leave it empty to set it each time."
        >
          <AmountStep
            id="defaultPricePerKgKobo"
            label="Price per kg"
            value={draft.defaultPricePerKgKobo}
            onChange={(k) => set("defaultPricePerKgKobo", k)}
            invalid={tried && !!errors.defaultPricePerKgKobo}
          />
        </QuestionSheet>
      )}
      {asking === "stockingDensity" && (
        <QuestionSheet
          {...card}
          title="Change the stocking density"
          question="How many birds go in a square metre?"
          hint="10 to 12 suits open-sided houses; less in the hot season."
        >
          <Field id="stockingDensity" label="Birds per m²">
            {(a11y) => (
              <DecimalInput
                {...a11y}
                className="num h-16 text-3xl sm:text-3xl"
                value={Number.isFinite(draft.stockingDensity) ? draft.stockingDensity : null}
                onValueChange={(n) => set("stockingDensity", n ?? Number.NaN)}
              />
            )}
          </Field>
        </QuestionSheet>
      )}
      {asking === "houseRestDays" && (
        <QuestionSheet
          {...card}
          title="Change the rest between batches"
          question="How many days does a house rest between batches?"
          hint="Cleaning, disinfection and downtime. At least 7 is advised."
        >
          <CountStep
            id="houseRestDays"
            label="Days of rest"
            unit="days"
            min={0}
            max={120}
            quick={[7, 14, 21]}
            value={draft.houseRestDays}
            onChange={(n) => set("houseRestDays", n)}
          />
        </QuestionSheet>
      )}
    </div>
  );
}

type Bank = Pick<SettingsInput, "bankName" | "accountNumber" | "accountName">;
type BankStep = "bank" | "number" | "name";
const BANK_ORDER: readonly BankStep[] = ["bank", "number", "name"];

/**
 * The farm's own bank account, where customers paying it directly send money (shown on invoices,
 * the pay page and the portal): the bank, the number, and the name on it (usually the business's),
 * then the sentence. Emptying the bank takes the account off.
 */
function BankFlow({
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
