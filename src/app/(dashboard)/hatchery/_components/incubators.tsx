"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useFormik } from "formik";
import { Egg, Plus, ReceiptText, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Field, useFocusFirstError } from "@/components/auth";
import { ConfirmDialog, EmptyState, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import {
  INCUBATOR_ROLE_LABELS,
  INCUBATOR_STATUS_LABELS,
  type IncubatorInput,
  validateIncubator,
} from "@/lib/hatchery/rules";
import type { HatcheryCosts, IncubatorView } from "@/lib/hatchery/service";
import { formatNaira } from "@/lib/money";

const count = (n: number) => n.toLocaleString("en-NG");
const monthName = (month: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

/**
 * The hatchery's incubators as cards, each opening a sheet to edit it, and what running them
 * cost this month: power and fuel charged to the hatchery, and their depreciation. That cost is
 * shared by the eggs set in them by egg-days.
 */
export function Incubators({
  incubators,
  equipment,
  costs,
  canWrite,
  canSpend,
}: {
  incubators: IncubatorView[];
  /** Equipment bought as an Incubator, to link one to. */
  equipment: { id: string; name: string }[];
  costs: HatcheryCosts;
  canWrite: boolean;
  canSpend: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = React.useState<IncubatorView | "new" | null>(null);
  const inUse = incubators.filter((i) => i.status === "active");

  return (
    <div className="space-y-4">
      <Panel
        title="Incubators"
        description={
          incubators.length ? (
            <>
              <span className="num font-semibold text-fg">{inUse.length}</span> in use, holding{" "}
              <span className="num font-semibold text-fg">{count(inUse.reduce((n, i) => n + i.capacity, 0))}</span> eggs
            </>
          ) : (
            "Breeder flocks' eggs are set in incubators to hatch."
          )
        }
        actions={
          canWrite && incubators.length > 0 ? (
            <Button size="sm" onClick={() => setEditing("new")}>
              <Plus /> Add incubator
            </Button>
          ) : undefined
        }
      >
        {incubators.length === 0 ? (
          <EmptyState
            icon={<Egg />}
            title="No incubators yet"
            description="Add each incubator with how many eggs it holds. Eggs from breeder flocks are set in them."
            action={
              canWrite ? (
                <Button size="sm" onClick={() => setEditing("new")}>
                  <Plus /> Add an incubator
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {incubators.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  disabled={!canWrite}
                  onClick={() => setEditing(i)}
                  aria-label={`${i.name}, ${count(i.capacity)} eggs, ${INCUBATOR_STATUS_LABELS[i.status]}${canWrite ? ". Edit" : ""}`}
                  className="focus-ring flex w-full flex-col gap-3 rounded-xl border border-line bg-surface p-4 text-left shadow-card transition-colors enabled:hover:border-line-strong enabled:active:bg-surface-subtle"
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="text-lg font-bold text-fg-heading">{i.name}</span>
                    <Badge tone={i.status === "active" ? "success" : "neutral"}>
                      {INCUBATOR_STATUS_LABELS[i.status]}
                    </Badge>
                  </span>
                  <span className="num text-2xl font-semibold text-fg">
                    {count(i.capacity)} <span className="text-sm font-normal text-fg-muted">eggs</span>
                  </span>
                  <span className="text-xs text-fg-subtle">
                    {[INCUBATOR_ROLE_LABELS[i.role], i.assetName].filter(Boolean).join(" · ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        title={`Running costs in ${monthName(costs.month)}`}
        description="Shared by the eggs set this month, by how many eggs and for how many days."
        actions={
          canSpend && incubators.length > 0 ? (
            <LinkButton href="/expenses?spend=1&batch=hatchery" size="sm" variant="secondary">
              <ReceiptText /> Spend on the hatchery
            </LinkButton>
          ) : undefined
        }
      >
        <dl className="grid grid-cols-3 gap-4 text-sm">
          <div>
            <dt className="text-xs text-fg-subtle">Power, fuel and upkeep</dt>
            <dd className="num font-semibold text-fg">{formatNaira(costs.expensesKobo)}</dd>
          </div>
          <div>
            <dt className="text-xs text-fg-subtle">Depreciation</dt>
            <dd className="num font-semibold text-fg">{formatNaira(costs.depreciationKobo)}</dd>
          </div>
          <div>
            <dt className="text-xs text-fg-subtle">Total</dt>
            <dd className="num font-semibold text-fg-heading">{formatNaira(costs.totalKobo)}</dd>
          </div>
        </dl>
      </Panel>

      {canWrite && (
        <IncubatorSheet
          incubator={editing}
          equipment={equipment}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            toast.success(message);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

const EMPTY: IncubatorInput = {
  name: "",
  capacity: Number.NaN,
  role: "both",
  assetId: null,
  status: "active",
  notes: "",
};

function IncubatorSheet({
  incubator,
  equipment,
  onClose,
  onSaved,
}: {
  incubator: IncubatorView | "new" | null;
  equipment: { id: string; name: string }[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const current = incubator && incubator !== "new" ? incubator : null;
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const form = useFormik<IncubatorInput>({
    enableReinitialize: true,
    initialValues: current
      ? {
          name: current.name,
          capacity: current.capacity,
          role: current.role,
          assetId: current.assetId,
          status: current.status,
          notes: current.notes,
        }
      : EMPTY,
    validate: (values) => validateIncubator(values),
    onSubmit: async (values, helpers) => {
      setFailure(null);
      try {
        if (current)
          await apiRequest(`/api/incubators/${current.id}`, "PATCH", { ...values, version: current.version });
        else await apiRequest("/api/incubators", "POST", values);
        onSaved(current ? `${values.name.trim()} saved.` : `${values.name.trim()} added.`);
        helpers.resetForm();
      } catch (e) {
        const error = e as AuthError;
        if (error.field) helpers.setFieldError(error.field, error.message);
        else setFailure(error);
      }
    },
  });
  useFocusFirstError(form, ["name", "capacity", "role", "assetId", "status", "notes"]);

  // Each opening starts clean.
  const key = incubator === "new" ? "new" : (current?.id ?? "");
  const [shown, setShown] = React.useState(key);
  if (key !== shown) {
    setShown(key);
    setFailure(null);
  }

  const error = (name: keyof IncubatorInput) =>
    (form.submitCount > 0 || form.touched[name]) && typeof form.errors[name] === "string"
      ? form.errors[name]
      : undefined;

  return (
    <>
      <Sheet
        open={incubator !== null}
        onClose={() => !form.isSubmitting && onClose()}
        title={current ? current.name : "Add an incubator"}
        subtitle={current ? "Edit incubator" : "Where eggs are set to hatch"}
        footer={
          <div className="space-y-2">
            <ActionFeedback action={{ failure }} />
            <div className="flex items-center gap-2">
              {current && (
                <Button
                  changes
                  variant="ghost"
                  className="text-danger-fg"
                  disabled={form.isSubmitting}
                  onClick={() => setDeleting(true)}
                >
                  <Trash2 /> Delete
                </Button>
              )}
              <Button type="submit" form="incubator-form" fullWidth loading={form.isSubmitting} size="lg">
                {current ? "Save changes" : "Add incubator"}
              </Button>
            </div>
          </div>
        }
      >
        <form id="incubator-form" noValidate onSubmit={form.handleSubmit} className="space-y-5">
          <div className="grid grid-cols-2 gap-3">
            <Field id="name" label="Name" error={error("name")}>
              {(a11y) => (
                <Input
                  {...a11y}
                  {...form.getFieldProps("name")}
                  placeholder="Incubator 1"
                  autoComplete="off"
                  maxLength={40}
                />
              )}
            </Field>
            <Field id="capacity" label="Holds (eggs)" error={error("capacity")}>
              {(a11y) => (
                <Input
                  {...a11y}
                  name="capacity"
                  inputMode="numeric"
                  className="num"
                  placeholder="1056"
                  value={Number.isFinite(form.values.capacity) ? String(form.values.capacity) : ""}
                  onBlur={form.handleBlur}
                  onChange={(e) =>
                    void form.setFieldValue(
                      "capacity",
                      e.target.value === "" ? Number.NaN : Number(e.target.value.replace(/[,\s]/g, "")),
                    )
                  }
                />
              )}
            </Field>
          </div>
          <Field id="role" label="What it does" error={error("role")}>
            {(a11y) => (
              <Select {...a11y} {...form.getFieldProps("role")}>
                {Object.entries(INCUBATOR_ROLE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            id="assetId"
            label="The equipment it is"
            error={error("assetId")}
            hint={
              equipment.length
                ? "Optional: links it to what it cost, which spreads over the years it lasts."
                : "Optional: buy it through Spend money as equipment (Incubator) to spread its cost over its life."
            }
          >
            {(a11y) => (
              <Select
                {...a11y}
                value={form.values.assetId ?? ""}
                onChange={(e) => void form.setFieldValue("assetId", e.target.value || null)}
              >
                <option value="">Not linked</option>
                {equipment.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {current && (
            <Field id="status" label="Status" error={error("status")}>
              {(a11y) => (
                <Select {...a11y} {...form.getFieldProps("status")}>
                  {Object.entries(INCUBATOR_STATUS_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <Field id="notes" label="Notes" error={error("notes")} hint="Optional: make, trays, anything to remember.">
            {(a11y) => <Textarea {...a11y} {...form.getFieldProps("notes")} rows={2} maxLength={500} />}
          </Field>
        </form>
      </Sheet>

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${current?.name ?? "this incubator"}?`}
        description="It leaves your list of incubators."
        confirmLabel="Delete incubator"
        onConfirm={async () => {
          if (!current) return;
          await apiRequest(`/api/incubators/${current.id}`, "DELETE");
          onSaved(`${current.name} deleted.`);
        }}
      />
    </>
  );
}
