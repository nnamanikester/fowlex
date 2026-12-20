"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Building2, CreditCard, History, LifeBuoy, Lock, Mail, Percent, Plus, ToggleRight, Trash2 } from "lucide-react";

import { FeeSettings } from "./fee-settings";
import { SlaSettings, SupportSettings } from "./support-settings";
import { Field, FormAlert } from "@/components/auth";
import { done } from "@/components/kit/notify";
import { PageHeader } from "@/components/kit/page-header";
import { DetailSkeleton } from "@/components/kit/skeletons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { PAUSED_MESSAGE, SWITCHES, type SwitchEntry } from "@/lib/plans/switches";
import { cn } from "@/lib/utils";

type Change = {
  id: string;
  at: string;
  byName: string;
  kind: string;
  reason: string;
  fields: string[];
  turned?: Record<string, boolean>;
};
type FeatureRow = SwitchEntry & { on: boolean; plans: string[]; businesses: number; everyone: boolean };
type LastChanged = Record<string, { byName: string; at: string }>;
type Overview = {
  can: { billing: boolean; support: boolean };
  company: { values: Record<string, unknown>; lastChanged: LastChanged; history: Change[] };
  billing: { values: Record<string, unknown>; lastChanged: LastChanged; history: Change[] };
  fees: { history: Change[] };
  support: {
    contacts: { whatsapp: string; email: string };
    macros: number;
    lastChanged: LastChanged;
    history: Change[];
  };
  email: { from: string; replyTo: string; sending: boolean };
  security: { idleMinutes: number; rememberDays: number };
  features: {
    rows: FeatureRow[];
    values: Record<string, boolean>;
    lastChanged: LastChanged;
    history: Change[];
  };
};

const SECTIONS = [
  { id: "company", label: "Company and tax", icon: Building2, needs: "billing" },
  { id: "billing", label: "Billing", icon: CreditCard, needs: "billing" },
  { id: "fees", label: "Fees", icon: Percent, needs: "billing" },
  { id: "support", label: "Support", icon: LifeBuoy, needs: "support" },
  { id: "email", label: "Email", icon: Mail, needs: null },
  { id: "security", label: "Security", icon: Lock, needs: null },
  { id: "features", label: "Features", icon: ToggleRight, needs: "billing" },
] as const;

const FIELD_WORDS: Record<string, string> = {
  companyName: "company name",
  address: "address",
  taxNumber: "tax number",
  vatOn: "VAT on or off",
  vatRate: "VAT rate",
  graceDays: "grace days",
  retryDays: "retries",
  retentionDays: "days data is kept",
  whatsapp: "WhatsApp",
  email: "support email",
  urgent: "urgent target",
  high: "high target",
  normal: "normal target",
  low: "low target",
  ...Object.fromEntries(SWITCHES.map((s) => [s.key, s.label])),
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });
/** "Changed by Sade, 3 Dec 2026": under each value. */
const changedBy = (l: LastChanged, f: string) =>
  l[f] ? `Changed by ${l[f].byName}, ${day(l[f].at)}` : "Not changed yet";

/**
 * The console's Settings (the settings redo): sections down the side (Company and tax, Billing,
 * Fees, Support, Email, Security, Features), each saved on its own with a reason; every value says
 * who changed it last and when; each section shows its history. Leaving a section, or the page,
 * with changes not saved asks first.
 */
export function SettingsDesk() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [data, setData] = React.useState<Overview | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [turn, setTurn] = React.useState(0);
  const [dirty, setDirty] = React.useState(false);
  const [leaving, setLeaving] = React.useState<string | null>(null);

  React.useEffect(() => {
    let live = true;
    authRequest<Overview>("/api/settings", "GET")
      .then((r) => live && setData(r))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [turn]);

  // Closing the tab, or going elsewhere, with changes not saved: the browser asks.
  React.useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);

  const visible = SECTIONS.filter((s) => !s.needs || data?.can[s.needs]);
  const asked = params.get("section");
  const section = visible.find((s) => s.id === asked)?.id ?? visible[0]?.id ?? "email";
  const open = (id: string) => router.replace(`${path}?section=${id}`, { scroll: false });
  const choose = (id: string) => {
    if (id === section) return;
    if (dirty) setLeaving(id);
    else open(id);
  };
  const reload = () => setTurn((t) => t + 1);
  const markDirty = React.useCallback((d: boolean) => setDirty(d), []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Fowlex's own settings: each section saves on its own, with why, and keeps its history."
      />
      {failure && <FormAlert title={failure.message} />}
      {!data && !failure ? (
        <DetailSkeleton />
      ) : (
        data && (
          <div className="grid gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
            <nav aria-label="Sections" className="-mx-4 flex gap-1 overflow-x-auto px-4 md:mx-0 md:flex-col md:px-0">
              {visible.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-current={section === s.id ? "page" : undefined}
                  onClick={() => choose(s.id)}
                  className={cn(
                    "focus-ring flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm",
                    section === s.id
                      ? "bg-brand-subtle font-semibold text-brand-fg"
                      : "text-fg-muted hover:bg-surface-subtle hover:text-fg",
                  )}
                >
                  <s.icon className="size-4" aria-hidden /> {s.label}
                  {s.id === "features" && data.features.rows.some((r) => !r.on) && (
                    <Badge tone="warning" className="ml-auto">
                      {data.features.rows.filter((r) => !r.on).length} paused
                    </Badge>
                  )}
                </button>
              ))}
            </nav>

            <div key={section} className="min-w-0 space-y-6">
              {section === "company" && <CompanySection data={data} onSaved={setData} onDirty={markDirty} />}
              {section === "billing" && <BillingSection data={data} onSaved={setData} onDirty={markDirty} />}
              {section === "fees" && (
                <>
                  <FeeSettings onDirty={markDirty} />
                  <HistoryList history={data.fees.history} onReload={reload} />
                </>
              )}
              {section === "support" && (
                <>
                  <SupportSettings onDirty={markDirty} />
                  <SlaSettings onDirty={markDirty} />
                  <Card
                    title="Saved replies"
                    description="Answers the team gives often, used from any reply in the Support inbox."
                  >
                    <p className="text-sm text-fg">
                      {data.support.macros === 1 ? "1 saved reply" : `${data.support.macros} saved replies`}.{" "}
                      <Link href="/support?tab=replies" className="font-semibold text-brand-fg hover:underline">
                        Manage them in Support
                      </Link>
                    </p>
                  </Card>
                  <HistoryList history={data.support.history} onReload={reload} />
                </>
              )}
              {section === "email" && <EmailSection data={data} />}
              {section === "security" && <SecuritySection data={data} />}
              {section === "features" && <FeaturesSection data={data} onSaved={setData} onDirty={markDirty} />}
            </div>
          </div>
        )
      )}

      <Modal open={!!leaving} onClose={() => setLeaving(null)} title="Leave without saving?">
        <p className="text-sm text-fg">
          This section has changes that aren&rsquo;t saved. Leave, and they&rsquo;re lost.
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <Button variant="secondary" onClick={() => setLeaving(null)}>
            Keep editing
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              const to = leaving!;
              setLeaving(null);
              setDirty(false);
              open(to);
            }}
          >
            Leave without saving
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function Card({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-card">
      <div>
        <h2 className="text-base font-bold text-fg-heading">{title}</h2>
        {description && <p className="mt-1 text-sm text-fg-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** A section's form: its fields, then (once something changes) why and Save, apart from the history. */
function useSectionForm(saved: Record<string, unknown>, onDirty: (d: boolean) => void) {
  const [values, setValues] = React.useState<Record<string, unknown>>(saved);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  const changed = JSON.stringify(values) !== JSON.stringify(saved);
  React.useEffect(() => onDirty(changed), [changed, onDirty]);
  return { values, setValues, reason, setReason, busy, setBusy, problem, setProblem, changed };
}

function SaveBar({
  form,
  id,
  onSave,
  onDiscard,
}: {
  form: ReturnType<typeof useSectionForm>;
  id: string;
  onSave: () => void;
  onDiscard: () => void;
}) {
  if (!form.changed) return null;
  return (
    <div className="space-y-3 rounded-xl border border-brand-line bg-brand-subtle/50 p-4">
      <p className="text-sm font-semibold text-fg-heading">Changes not saved</p>
      <Field
        id={`${id}-reason`}
        label="Why"
        hint="Kept in the audit log with your name."
        error={form.problem?.field === "reason" ? form.problem.message : null}
      >
        {(a11y) => <Input {...a11y} value={form.reason} onChange={(e) => form.setReason(e.target.value)} />}
      </Field>
      {form.problem && !form.problem.field && <FormAlert title={form.problem.message} />}
      <div className="flex flex-wrap gap-3">
        <Button loading={form.busy} onClick={onSave}>
          Save
        </Button>
        <Button variant="ghost" onClick={onDiscard}>
          Discard changes
        </Button>
      </div>
    </div>
  );
}

function useSave(section: string, form: ReturnType<typeof useSectionForm>, onSaved: (o: Overview) => void) {
  return async () => {
    form.setBusy(true);
    form.setProblem(null);
    try {
      const o = await authRequest<Overview>(`/api/settings/sections/${section}`, "PATCH", {
        values: form.values,
        reason: form.reason,
      });
      form.setReason("");
      done("Saved");
      onSaved(o);
    } catch (e) {
      form.setProblem(asProblem(e));
    } finally {
      form.setBusy(false);
    }
  };
}

function CompanySection({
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

function BillingSection({
  data,
  onSaved,
  onDirty,
}: {
  data: Overview;
  onSaved: (o: Overview) => void;
  onDirty: (d: boolean) => void;
}) {
  const saved = data.billing.values as { graceDays: number; retryDays: number[]; retentionDays: number };
  const form = useSectionForm(saved as Record<string, unknown>, onDirty);
  const v = form.values as typeof saved;
  const set = (k: keyof typeof saved, value: unknown) => form.setValues({ ...form.values, [k]: value });
  const last = data.billing.lastChanged;
  const err = (f: string) => (form.problem?.field === f ? form.problem.message : null);
  const num = (s: string) => (s === "" ? Number.NaN : Number(s.replace(/\D/g, "")));
  const save = useSave("billing", form, onSaved);
  return (
    <>
      <Card
        title="Billing"
        description="What happens when a renewal is refused, and how long a business's data is kept once it only reads."
      >
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-fg">Retries after a refused renewal</legend>
          <p className="text-xs text-fg-muted">
            Days after the first failure; the card is tried again on each, and the owners emailed.
          </p>
          <ol aria-label="Retries" className="flex flex-wrap items-end gap-2">
            {v.retryDays.map((d, i) => (
              <li key={i} className="flex items-end gap-1">
                <Field id={`retry-${i}`} label={`Try ${i + 2}, day`}>
                  {(a11y) => (
                    <Input
                      {...a11y}
                      className="w-20"
                      inputMode="numeric"
                      value={Number.isNaN(d) ? "" : String(d)}
                      onChange={(e) =>
                        set(
                          "retryDays",
                          v.retryDays.map((x, j) => (j === i ? num(e.target.value) : x)),
                        )
                      }
                    />
                  )}
                </Field>
                {v.retryDays.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove try ${i + 2}`}
                    onClick={() =>
                      set(
                        "retryDays",
                        v.retryDays.filter((_, j) => j !== i),
                      )
                    }
                    className="focus-ring mb-2 grid size-8 place-items-center rounded-lg text-fg-muted hover:bg-surface-subtle"
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                )}
              </li>
            ))}
            {v.retryDays.length < 4 && (
              <li>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => set("retryDays", [...v.retryDays, Math.min(14, (v.retryDays.at(-1) || 0) + 2)])}
                >
                  <Plus aria-hidden /> Add a try
                </Button>
              </li>
            )}
          </ol>
          <p className="text-xs text-fg-muted">{changedBy(last, "retryDays")}</p>
          {err("retryDays") && <p className="text-sm text-danger-fg">{err("retryDays")}</p>}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="set-grace"
            label="Grace days after the last try"
            hint={changedBy(last, "graceDays")}
            error={err("graceDays")}
          >
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                value={Number.isNaN(v.graceDays) ? "" : String(v.graceDays)}
                onChange={(e) => set("graceDays", num(e.target.value))}
              />
            )}
          </Field>
          <Field
            id="set-retention"
            label="Days data is kept once it only reads"
            hint={changedBy(last, "retentionDays")}
            error={err("retentionDays")}
          >
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                value={Number.isNaN(v.retentionDays) ? "" : String(v.retentionDays)}
                onChange={(e) => set("retentionDays", num(e.target.value))}
              />
            )}
          </Field>
        </div>
        <SaveBar form={form} id="billing" onSave={() => void save()} onDiscard={() => form.setValues(saved)} />
      </Card>
      <HistoryList history={data.billing.history} />
    </>
  );
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-NG")} ${n === 1 ? one : many}`;
const listed = (names: string[]) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** How far a switch reaches: "On Growth and Pro: 12 businesses", or every business. */
function reachOf(r: FeatureRow) {
  const n = plural(r.businesses, "business", "businesses");
  if (r.group === "platform") return `Every business: ${n}`;
  if (r.everyone) return `No plans yet, so every business has it: ${n}`;
  if (!r.plans.length) return "In no plan yet";
  return `On ${listed(r.plans)}: ${n}`;
}

/** Who a pause reaches, as the confirm says it: "12 businesses on Growth and Pro". */
function whoOf(r: FeatureRow) {
  const n = plural(r.businesses, "business", "businesses");
  if (r.group === "platform" || r.everyone) return `Every business (${n})`;
  if (!r.plans.length) return "No business has it in its plan now; any that gets it";
  return `${n} on ${listed(r.plans)}`;
}

/**
 * Features: Fowlex-wide switches above every plan, in plans first, then Fowlex-wide. Turning one
 * off asks first, saying what businesses will see, with why, and saves at once; turning one back
 * on is a change like any other section's, saved with why.
 */
function FeaturesSection({
  data,
  onSaved,
  onDirty,
}: {
  data: Overview;
  onSaved: (o: Overview) => void;
  onDirty: (d: boolean) => void;
}) {
  const saved = data.features.values;
  const form = useSectionForm(saved, onDirty);
  const [asking, setAsking] = React.useState<FeatureRow | null>(null);
  const [why, setWhy] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  const v = form.values as Record<string, boolean>;
  const last = data.features.lastChanged;
  const save = useSave("features", form, onSaved);
  // A pause being asked about, with why typed, is a change not saved too.
  React.useEffect(() => onDirty(form.changed || !!asking), [form.changed, asking, onDirty]);

  const flip = (r: FeatureRow, on: boolean) => {
    // Pausing something that's on for businesses now asks first; anything else is a change to save.
    if (!on && saved[r.key]) {
      setWhy("");
      setProblem(null);
      setAsking(r);
    } else form.setValues({ ...v, [r.key]: on });
  };

  const pause = async () => {
    const r = asking!;
    if (why.trim().length < 10) {
      setProblem({ message: "Say why, in at least 10 characters.", field: "reason" });
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const o = await authRequest<Overview>("/api/settings/sections/features", "PATCH", {
        values: { [r.key]: false },
        reason: why,
      });
      form.setValues({ ...v, [r.key]: false });
      setAsking(null);
      done(`${r.label} paused for every business`);
      onSaved(o);
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  const group = (g: FeatureRow["group"], title: string, description: string) => (
    <section aria-label={title} className="space-y-2">
      <div>
        <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-fg-subtle">{title}</h3>
        <p className="text-sm text-fg-muted">{description}</p>
      </div>
      <ul className="divide-y divide-line rounded-xl border border-line">
        {data.features.rows
          .filter((r) => r.group === g)
          .map((r) => {
            const on = v[r.key] !== false;
            return (
              <li key={r.key} className="flex items-start gap-3 px-3 py-3 sm:px-4">
                <div className="pt-0.5">
                  <ToggleSwitch
                    checked={on}
                    onChange={(next) => flip(r, next)}
                    ariaLabel={`${r.label} for every business`}
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
                    {r.label}
                    {!on && <Badge tone="warning">Paused</Badge>}
                    {on !== (saved[r.key] !== false) && <Badge>Not saved</Badge>}
                  </p>
                  <p className="text-sm text-fg-muted">Off: {r.off}</p>
                  <p className="text-xs text-fg-subtle">
                    {reachOf(r)} · {changedBy(last, r.key)}
                  </p>
                </div>
              </li>
            );
          })}
      </ul>
    </section>
  );

  return (
    <>
      <Card
        title="Features"
        description="Pause a feature for every business at once, whatever its plan: during an outage, a Paystack problem or a staged launch. Plans still decide who has it once it's back on."
      >
        {group("plans", "In plans", "What plans include. Paused, nobody has it, whatever their plan says.")}
        {group("platform", "Fowlex-wide", "Parts of Fowlex no plan sells, on or off for everyone.")}
        <SaveBar form={form} id="features" onSave={() => void save()} onDiscard={() => form.setValues(saved)} />
      </Card>
      <HistoryList history={data.features.history} />

      <Modal open={!!asking} onClose={() => !busy && setAsking(null)} title={asking ? `Pause ${asking.label}?` : ""}>
        {asking && (
          <div className="space-y-4">
            <p className="text-sm text-fg">
              {whoOf(asking)} will see <span className="font-semibold">&ldquo;Paused by Fowlex for now&rdquo;</span>{" "}
              where {asking.label} was, whatever their plan, and anything that uses it answers &ldquo;
              {PAUSED_MESSAGE}&rdquo;
            </p>
            <div className="rounded-xl border border-line bg-surface-subtle p-3 text-sm">
              <p className="font-semibold text-fg">What turning it off does</p>
              <p className="mt-1 text-fg-muted">{asking.off}</p>
            </div>
            <p className="text-sm text-fg-muted">
              Nothing is deleted. Switching it back on brings it back as it was, and no plan offers it while it&rsquo;s
              paused.
            </p>
            <Field
              id="pause-reason"
              label="Why"
              hint="At least 10 characters. Kept in the audit log with your name."
              error={problem?.field === "reason" ? problem.message : null}
            >
              {(a11y) => <Input {...a11y} value={why} onChange={(e) => setWhy(e.target.value)} />}
            </Field>
            {problem && !problem.field && <FormAlert title={problem.message} />}
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="secondary" disabled={busy} onClick={() => setAsking(null)}>
                Keep it on
              </Button>
              <Button variant="danger" loading={busy} onClick={() => void pause()}>
                Pause for every business
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

function EmailSection({ data }: { data: Overview }) {
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  return (
    <Card
      title="Email"
      description="Who Fowlex's emails come from. These are set on the server (EMAIL_FROM, EMAIL_REPLY_TO), not here."
    >
      <dl className="divide-y divide-line rounded-xl border border-line text-sm">
        <Row label="From">{data.email.from}</Row>
        <Row label="Replies go to">{data.email.replyTo || "The sender"}</Row>
        <Row label="Sending">
          {data.email.sending ? (
            <Badge tone="success">On (Resend)</Badge>
          ) : (
            <Badge tone="warning">Off: emails are only logged</Badge>
          )}
        </Row>
      </dl>
      {problem && <FormAlert title={problem} />}
      <Button
        variant="secondary"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setProblem(null);
          try {
            const r = await authRequest<{ sentTo: string }>("/api/settings/email/test", "POST");
            done(`Test email sent to ${r.sentTo}`);
          } catch (e) {
            setProblem(asProblem(e).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Mail aria-hidden /> Send me a test email
      </Button>
    </Card>
  );
}

function SecuritySection({ data }: { data: Overview }) {
  return (
    <Card
      title="Security"
      description="How long a console session lasts. These are set in the code, the same for every staff member."
    >
      <dl className="divide-y divide-line rounded-xl border border-line text-sm">
        <Row label="Signed out after">{`${data.security.idleMinutes} minutes without using the console`}</Row>
        <Row label="“Keep me signed in”">{`${data.security.rememberDays} days on that device`}</Row>
        <Row label="Signing in">A password and an authenticator code (or a passkey) every time</Row>
      </dl>
      <p className="text-sm text-fg">
        Each person&rsquo;s sessions, passkeys and authenticator are on{" "}
        <Link href="/staff" className="font-semibold text-brand-fg hover:underline">
          Staff
        </Link>
        , where they can be signed out or reset.
      </p>
    </Card>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="text-fg sm:text-right">{children}</dd>
    </div>
  );
}

/** A section's history: each change, who made it, when, why, and what changed. */
function HistoryList({ history, onReload }: { history: Change[]; onReload?: () => void }) {
  return (
    <section aria-label="History" className="space-y-3 rounded-2xl border border-line bg-surface p-5 shadow-card">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-bold text-fg-heading">
          <History className="size-4" aria-hidden /> History
        </h2>
        {onReload && (
          <Button size="sm" variant="ghost" onClick={onReload}>
            Refresh
          </Button>
        )}
      </div>
      {history.length ? (
        <ol className="space-y-3">
          {history.map((h) => (
            <li key={h.id} className="border-l-2 border-line pl-3 text-sm">
              <p className="text-fg">
                <span className="font-semibold">{h.byName}</span>{" "}
                {h.turned
                  ? `turned ${h.fields.map((f) => `${FIELD_WORDS[f] ?? f} ${h.turned![f] ? "on" : "off"}`).join(", ")}`
                  : `changed ${h.fields.length ? h.fields.map((f) => FIELD_WORDS[f] ?? f).join(", ") : h.kind.replace(/_/g, " ")}`}
              </p>
              {h.reason && <p className="text-fg-muted">“{h.reason}”</p>}
              <p className="text-xs text-fg-subtle">{day(h.at)}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-fg-muted">Nothing changed here yet.</p>
      )}
    </section>
  );
}
