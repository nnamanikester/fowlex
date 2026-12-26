"use client";

import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { ToggleSwitch } from "@/components/ui/toggle-switch";

import { Card } from "./card";
import { type Overview, changedBy } from "./helpers";
import { HistoryList } from "./history-list";
import { SaveBar } from "./save-bar";
import { useSave, useSectionForm } from "./use-section-form";

export function CompanySection({
  data,
  onSaved,
  onDirty,
}: {
  data: Overview;
  onSaved: (o: Overview) => void;
  onDirty: (d: boolean) => void;
}) {
  const saved = data.company.values as {
    companyName: string;
    address: string;
    taxNumber: string;
    vatOn: boolean;
    vatRate: number;
  };
  const form = useSectionForm(saved as Record<string, unknown>, onDirty);
  const v = form.values as typeof saved;
  const set = (k: keyof typeof saved, value: unknown) => form.setValues({ ...form.values, [k]: value });
  const last = data.company.lastChanged;
  const err = (f: string) => (form.problem?.field === f ? form.problem.message : null);
  const save = useSave("company", form, onSaved);
  return (
    <>
      <Card
        title="Company and tax"
        description="Fowlex's details on every invoice it issues, and VAT on subscriptions."
      >
        <Field id="set-company" label="Company name" hint={changedBy(last, "companyName")} error={err("companyName")}>
          {(a11y) => <Input {...a11y} value={v.companyName} onChange={(e) => set("companyName", e.target.value)} />}
        </Field>
        <Field id="set-address" label="Address" hint={changedBy(last, "address")} error={err("address")}>
          {(a11y) => <Input {...a11y} value={v.address} onChange={(e) => set("address", e.target.value)} />}
        </Field>
        <Field id="set-tax" label="Tax number" hint={changedBy(last, "taxNumber")} error={err("taxNumber")}>
          {(a11y) => <Input {...a11y} value={v.taxNumber} onChange={(e) => set("taxNumber", e.target.value)} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-fg">VAT</p>
            <label className="flex items-center gap-3">
              <ToggleSwitch
                checked={v.vatOn}
                onChange={(on) => set("vatOn", on)}
                ariaLabel="Charge VAT on subscriptions"
              />
              <span className="text-sm text-fg">{v.vatOn ? "Charged on subscriptions" : "Not charged"}</span>
            </label>
            <p className="text-xs text-fg-muted">{changedBy(last, "vatOn")}</p>
          </div>
          <Field id="set-vat" label="VAT rate (%)" hint={changedBy(last, "vatRate")} error={err("vatRate")}>
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="decimal"
                disabled={!v.vatOn}
                value={String(v.vatRate)}
                onChange={(e) =>
                  set("vatRate", e.target.value === "" ? "" : Number(e.target.value.replace(/[^\d.]/g, "")))
                }
              />
            )}
          </Field>
        </div>
        <SaveBar form={form} id="company" onSave={() => void save()} onDiscard={() => form.setValues(saved)} />
      </Card>
      <HistoryList history={data.company.history} />
    </>
  );
}
