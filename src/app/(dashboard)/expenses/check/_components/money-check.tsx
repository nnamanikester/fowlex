"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck } from "lucide-react";
import { toast } from "sonner";

import { Field } from "@/components/auth";
import { EmptyState, Panel, StatCard } from "@/components/kit";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { formatNaira } from "@/lib/money";
import {
  CHECKABLE,
  FIX_OF,
  GAP_HEADINGS,
  GAP_HELP,
  GAP_KINDS,
  type Gap,
  PAID_WAY_LABELS,
  PAID_WAYS,
  type PaidWay,
} from "@/lib/money-check/rules";

type Category = { key: string; name: string };

/**
 * The money check: what cost money but isn't in spending, by kind, each with its fix. Fixed or
 * marked checked, it leaves the list.
 */
export function MoneyCheck({ gaps, today, categories }: { gaps: Gap[]; today: string; categories: Category[] }) {
  const router = useRouter();
  const [fixing, setFixing] = React.useState<Gap | null>(null);
  const [checking, setChecking] = React.useState<string | null>(null);
  const missing = gaps.filter((g) => g.kind !== "waiting");
  const known = missing.reduce((n, g) => n + (g.amountKobo ?? 0), 0);

  const markChecked = async (gap: Gap) => {
    setChecking(gap.key);
    try {
      await apiRequest("/api/money-check/checked", "POST", { key: gap.key });
      toast.success(`${gap.title}: marked checked.`);
      router.refresh();
    } catch (e) {
      toast.error((e as AuthError).message);
    } finally {
      setChecking(null);
    }
  };

  if (!gaps.length)
    return (
      <EmptyState
        icon={<CircleCheck />}
        title="Everything is in spending"
        description="Nothing on the farm cost money without an expense behind it."
      />
    );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <StatCard
          label="To put right"
          value={missing.length.toLocaleString("en-NG")}
          hint={missing.length === 1 ? "record with no spending" : "records with no spending"}
        />
        <StatCard label="Known missing" value={formatNaira(known)} hint="More where the price isn't known yet" />
      </div>

      {GAP_KINDS.map((kind) => {
        const rows = gaps.filter((g) => g.kind === kind);
        if (!rows.length) return null;
        return (
          <Panel key={kind} title={GAP_HEADINGS[kind]} description={GAP_HELP[kind]} flush>
            <ul aria-label={GAP_HEADINGS[kind]} className="divide-y divide-line">
              {rows.map((g) => (
                <li key={g.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-fg">
                      {g.href ? (
                        <Link href={g.href} className="focus-ring rounded hover:underline">
                          {g.title}
                        </Link>
                      ) : (
                        g.title
                      )}
                    </p>
                    <p className="text-sm text-fg-muted">{g.detail}</p>
                  </div>
                  {g.amountKobo !== null && (
                    <span className="num font-semibold text-fg">{formatNaira(g.amountKobo)}</span>
                  )}
                  <div className="flex gap-2">
                    {CHECKABLE.includes(kind) && (
                      <Button
                        changes
                        size="sm"
                        variant="ghost"
                        loading={checking === g.key}
                        aria-label={`Mark ${g.title} checked`}
                        onClick={() => void markChecked(g)}
                      >
                        It&apos;s fine
                      </Button>
                    )}
                    {FIX_OF[kind] !== "none" ? (
                      <Button size="sm" aria-label={`Put ${g.title} right`} onClick={() => setFixing(g)}>
                        Put right
                      </Button>
                    ) : (
                      kind === "waiting" &&
                      g.href && (
                        <Link
                          href={g.href}
                          className="focus-ring rounded text-sm font-semibold text-brand hover:underline"
                        >
                          Review them
                        </Link>
                      )
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        );
      })}

      {fixing && (
        <FixSheet
          gap={fixing}
          today={today}
          categories={categories}
          onClose={() => setFixing(null)}
          onDone={() => {
            setFixing(null);
            toast.success(`${fixing.title}: recorded in spending.`);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function FixSheet({
  gap,
  today,
  categories,
  onClose,
  onDone,
}: {
  gap: Gap;
  today: string;
  categories: Category[];
  onClose: () => void;
  onDone: () => void;
}) {
  const fix = FIX_OF[gap.kind];
  // Opening stock knows what one cost; the rest are asked.
  const askCost = fix === "purchase" && !(gap.kind === "opening" && gap.unitCostKobo);
  const [unitCostKobo, setUnitCostKobo] = React.useState<number | null>(gap.unitCostKobo ?? null);
  const [pricePerCockKobo, setPricePerCockKobo] = React.useState<number | null>(null);
  const [paidBy, setPaidBy] = React.useState<PaidWay>("cash");
  const [date, setDate] = React.useState(today);
  const [category, setCategory] = React.useState(
    gap.title.toLowerCase().includes("fee") || gap.detail.startsWith("Taken") ? "bank-charges" : "",
  );
  const [description, setDescription] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  const total =
    fix === "purchase" && gap.quantity && unitCostKobo
      ? Math.round(gap.quantity * unitCostKobo)
      : fix === "cocks" && gap.quantity && pricePerCockKobo
        ? gap.quantity * pricePerCockKobo
        : gap.amountKobo;

  const save = async () => {
    setFailure(null);
    setBusy(true);
    try {
      await apiRequest("/api/money-check/fix", "POST", {
        key: gap.key,
        paidBy,
        ...(askCost && { unitCostKobo }),
        ...(gap.kind === "short" && { date }),
        ...(fix === "cocks" && { pricePerCockKobo }),
        ...(fix === "paystack" && { category, description }),
      });
      onDone();
    } catch (e) {
      setFailure(e as AuthError);
    } finally {
      setBusy(false);
    }
  };
  const error = (field: string) => (failure?.field === field ? failure.message : undefined);

  return (
    <Sheet
      open
      onClose={() => !busy && onClose()}
      title="Put it right"
      subtitle={gap.title}
      footer={
        <div className="space-y-2">
          {total !== null && (
            <p className="num flex items-baseline justify-between text-sm" aria-live="polite">
              <span className="text-fg-muted">Goes into spending</span>
              <span className="text-lg font-semibold text-fg">{formatNaira(total)}</span>
            </p>
          )}
          <ActionFeedback action={{ failure }} />
          <Button size="lg" fullWidth loading={busy} onClick={() => void save()}>
            Record in spending
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-fg-muted">{gap.detail}</p>
        {askCost && (
          <Field
            id="unitCostKobo"
            label={`Cost per ${gap.unit ?? "one"}`}
            hint="What you paid"
            error={error("unitCostKobo")}
          >
            {(a11y) => <MoneyInput {...a11y} value={unitCostKobo} onChange={setUnitCostKobo} />}
          </Field>
        )}
        {gap.kind === "short" && (
          <Field id="date" label="Bought on" hint="Your best guess">
            {(a11y) => (
              <Input {...a11y} type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
            )}
          </Field>
        )}
        {fix === "cocks" && (
          <Field id="pricePerCockKobo" label="Price per cock" error={error("pricePerCockKobo")}>
            {(a11y) => <MoneyInput {...a11y} value={pricePerCockKobo} onChange={setPricePerCockKobo} />}
          </Field>
        )}
        {fix === "paystack" ? (
          <>
            <Field id="category" label="What it was for" error={error("category")}>
              {(a11y) => (
                <Select {...a11y} value={category} onChange={(e) => setCategory(e.target.value)}>
                  <option value="">Choose</option>
                  {categories.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field id="description" label="Details" error={error("description")}>
              {(a11y) => (
                <Input
                  {...a11y}
                  value={description}
                  maxLength={200}
                  placeholder="Paid the vet"
                  onChange={(e) => setDescription(e.target.value)}
                />
              )}
            </Field>
          </>
        ) : (
          <div className="space-y-1.5">
            <Segmented
              label="How it was paid"
              className="w-full"
              value={paidBy}
              onChange={setPaidBy}
              options={PAID_WAYS.map((w) => ({ value: w, label: PAID_WAY_LABELS[w] }))}
            />
            {failure?.field === "paidBy" && <p className="text-sm text-danger-fg">{failure.message}</p>}
          </div>
        )}
      </div>
    </Sheet>
  );
}
