"use client";

import * as React from "react";

import { Field, FormAlert } from "@/components/auth";
import { PageHeader, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";

export type BillingSettingsData = {
  vatOn: boolean;
  vatRate: number;
  taxNumber: string;
  companyName: string;
  address: string;
  graceDays: number;
  /** Days a read-only business's data is kept before its deletion is scheduled; a year when unset. */
  retentionDays?: number;
};

type Problem = { message: string; field?: string };

/**
 * Fowlex's billing settings in the console (plans.edit): VAT on subscriptions and its rate, the
 * company's name, address and tax number on its invoices, and the grace days a business has to pay
 * before it reads only. Saving asks why, and is audited.
 */
export function BillingSettings() {
  const [saved, setSaved] = React.useState<BillingSettingsData | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  React.useEffect(() => {
    let live = true;
    authRequest<{ settings: BillingSettingsData }>("/api/settings", "GET")
      .then((r) => live && setSaved(r.settings))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, []);

  return (
    <>
      <PageHeader
        title="Settings"
        description="VAT on subscriptions, Fowlex's details on its invoices, and the grace days before read-only."
      />
      {failure && <FormAlert title={failure.message} />}
      {saved ? (
        <SettingsForm initial={saved} onSaved={setSaved} />
      ) : (
        !failure && <p className="text-sm text-fg-muted">Loading the settings…</p>
      )}
    </>
  );
}

function SettingsForm({
  initial,
  onSaved,
}: {
  initial: BillingSettingsData;
  onSaved: (s: BillingSettingsData) => void;
}) {
  const [vatOn, setVatOn] = React.useState(initial.vatOn);
  const [vatRate, setVatRate] = React.useState(String(initial.vatRate));
  const [companyName, setCompanyName] = React.useState(initial.companyName);
  const [address, setAddress] = React.useState(initial.address);
  const [taxNumber, setTaxNumber] = React.useState(initial.taxNumber);
  const [graceDays, setGraceDays] = React.useState(String(initial.graceDays));
  const [retentionDays, setRetentionDays] = React.useState(String(initial.retentionDays ?? 365));
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<Problem | null>(null);
  const [done, setDone] = React.useState(false);
  const error = (field: string) => (problem?.field === field ? problem.message : null);
  const number = (text: string) => (text.trim() === "" ? null : Number(text.replace(",", ".")));

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setProblem(null);
        setDone(false);
        try {
          const { settings } = await authRequest<{ settings: BillingSettingsData }>("/api/settings", "PATCH", {
            settings: {
              vatOn,
              vatRate: number(vatRate),
              companyName,
              address,
              taxNumber,
              graceDays: number(graceDays),
              retentionDays: number(retentionDays),
            },
            reason,
          });
          onSaved(settings);
          setReason("");
          setDone(true);
        } catch (err) {
          setProblem(asProblem(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      {problem && !problem.field && <FormAlert title={problem.message} />}
      <Panel label="VAT" title="VAT" description="Charged on each subscription payment, on the price after any deal.">
        <div className="space-y-4 px-5 py-4">
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm font-semibold text-fg" id="vat-on">
              Charge VAT
            </span>
            <ToggleSwitch checked={vatOn} onChange={setVatOn} ariaLabel="Charge VAT" />
          </div>
          <Field id="vat-rate" label="Rate (%)" error={error("vatRate")}>
            {(a11y) => (
              <Input {...a11y} inputMode="decimal" value={vatRate} onChange={(e) => setVatRate(e.target.value)} />
            )}
          </Field>
        </div>
      </Panel>
      <Panel label="On invoices" title="On invoices" description="How Fowlex names itself on the invoices it sends.">
        <div className="space-y-4 px-5 py-4">
          <Field id="company-name" label="Company name" error={error("companyName")}>
            {(a11y) => <Input {...a11y} value={companyName} onChange={(e) => setCompanyName(e.target.value)} />}
          </Field>
          <Field id="company-address" label="Address" error={error("address")}>
            {(a11y) => <Textarea {...a11y} rows={2} value={address} onChange={(e) => setAddress(e.target.value)} />}
          </Field>
          <Field
            id="tax-number"
            label="Tax number"
            hint="Leave it empty if there's none yet."
            error={error("taxNumber")}
          >
            {(a11y) => <Input {...a11y} value={taxNumber} onChange={(e) => setTaxNumber(e.target.value)} />}
          </Field>
        </div>
      </Panel>
      <Panel
        label="Grace days"
        title="Grace days"
        description="After a renewal's retries, the days a business has to pay before it reads only."
      >
        <div className="px-5 py-4">
          <Field id="grace-days" label="Days" error={error("graceDays")}>
            {(a11y) => (
              <Input {...a11y} inputMode="numeric" value={graceDays} onChange={(e) => setGraceDays(e.target.value)} />
            )}
          </Field>
        </div>
      </Panel>
      <Panel
        label="Keeping data"
        title="Keeping data"
        description="How long a business that only reads (cancelled, or unpaid) keeps its data before its deletion is scheduled. Deleting still waits for staff to confirm it."
      >
        <div className="px-5 py-4">
          <Field
            id="retention-days"
            label="Days kept"
            hint="365 is a year, as the privacy policy says."
            error={error("retentionDays")}
          >
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                value={retentionDays}
                onChange={(e) => setRetentionDays(e.target.value)}
              />
            )}
          </Field>
        </div>
      </Panel>
      <Field
        id="settings-reason"
        label="Why"
        hint="At least 10 characters. It's kept in the audit log."
        error={error("reason")}
      >
        {(a11y) => <Textarea {...a11y} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
      <div className="flex items-center justify-end gap-3">
        {done && (
          <p role="status" className="text-sm text-success-fg">
            Saved.
          </p>
        )}
        <Button type="submit" loading={busy}>
          Save settings
        </Button>
      </div>
    </form>
  );
}
