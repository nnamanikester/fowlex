"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useFormik } from "formik";
import { MapPin, Plus, Warehouse } from "lucide-react";
import { toast } from "sonner";

import { Field, useFocusFirstError } from "@/components/auth";
import { ConfirmDialog, Fab } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import type { FarmView } from "@/lib/farms/manage";
import { DEFAULT_LOG_TIME, type FarmInput, LOG_TIMES, validateFarm } from "@/lib/farms/rules";

const count = (n: number) => n.toLocaleString("en-NG");
const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;

/**
 * The business's farms as cards: add one, edit one, close one that has no birds left (or open it
 * again), and go to a farm's houses. Owners only.
 */
export function FarmsManager({ farms }: { farms: FarmView[] }) {
  const router = useRouter();
  const [editing, setEditing] = React.useState<FarmView | "new" | null>(null);
  const [opening, setOpening] = React.useState<string | null>(null);
  const working = farms.filter((f) => f.status === "active");

  // A farm's houses are on the Houses page, for the farm in view: move to this farm, then go there.
  const openHouses = async (farm: FarmView) => {
    setOpening(farm.id);
    try {
      await apiRequest("/api/farms/current", "POST", { farm: farm.id });
      router.push("/settings/houses");
      router.refresh();
    } catch {
      toast.error(`${farm.name} couldn't be opened. Try again.`);
    } finally {
      setOpening(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">
          <span className="num font-semibold text-fg">{working.length}</span>{" "}
          {working.length === 1 ? "working farm" : "working farms"}
          {farms.length > working.length && <> · {farms.length - working.length} closed</>}
        </p>
        <Button size="sm" className="hidden lg:inline-flex" onClick={() => setEditing("new")}>
          <Plus /> Add farm
        </Button>
      </div>

      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {farms.map((farm) => (
          <li key={farm.id}>
            <button
              type="button"
              onClick={() => setEditing(farm)}
              aria-label={`${farm.name}${farm.status === "closed" ? ", closed" : ""}. Edit`}
              className="focus-ring flex w-full flex-col gap-3 rounded-xl border border-line bg-surface p-4 text-left shadow-card transition-colors hover:border-line-strong active:bg-surface-subtle"
            >
              <span className="flex items-start justify-between gap-3">
                <span className="text-lg font-bold text-fg-heading">{farm.name}</span>
                <Badge tone={farm.status === "closed" ? "neutral" : "success"}>
                  {farm.status === "closed" ? "Closed" : "Working"}
                </Badge>
              </span>
              <span className="num text-2xl font-semibold text-fg">
                {count(farm.liveBirds)} <span className="text-sm font-normal text-fg-muted">live birds</span>
              </span>
              <span className="text-xs text-fg-subtle">
                {[plural(farm.houses, "house", "houses"), farm.state, farm.address].filter(Boolean).join(" · ")}
              </span>
            </button>
            {farm.status === "active" && (
              <button
                type="button"
                disabled={opening !== null}
                onClick={() => void openHouses(farm)}
                className="focus-ring mt-1.5 inline-block rounded px-1 text-sm font-semibold text-brand-fg underline-offset-4 hover:underline disabled:opacity-60"
              >
                {opening === farm.id ? "Opening…" : `Houses on ${farm.name}`}
              </button>
            )}
          </li>
        ))}
      </ul>

      <Fab label="Add farm" icon={<Plus />} onClick={() => setEditing("new")} />

      <FarmSheet
        farm={editing}
        onClose={() => setEditing(null)}
        onSaved={(message) => {
          setEditing(null);
          toast.success(message);
          router.refresh();
        }}
      />
    </div>
  );
}

const EMPTY: FarmInput = { name: "", state: "", address: "", logTime: DEFAULT_LOG_TIME };

function FarmSheet({
  farm,
  onClose,
  onSaved,
}: {
  farm: FarmView | "new" | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const current = farm && farm !== "new" ? farm : null;
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [closing, setClosing] = React.useState(false);
  const [reopening, setReopening] = React.useState(false);

  const form = useFormik<FarmInput>({
    enableReinitialize: true,
    initialValues: current
      ? { name: current.name, state: current.state, address: current.address, logTime: current.logTime }
      : EMPTY,
    validate: (values) => validateFarm(values),
    onSubmit: async (values, helpers) => {
      setFailure(null);
      try {
        if (current) await apiRequest(`/api/farms/${current.id}`, "PATCH", values);
        else await apiRequest("/api/farms", "POST", values);
        onSaved(current ? `${values.name.trim()} saved.` : `${values.name.trim()} added.`);
        helpers.resetForm();
      } catch (e) {
        const error = e as AuthError;
        if (error.field) helpers.setFieldError(error.field, error.message);
        else setFailure(error);
      }
    },
  });
  useFocusFirstError(form, ["name", "state", "address", "logTime"]);

  // Each opening starts clean.
  const key = farm === "new" ? "new" : (current?.id ?? "");
  const [shown, setShown] = React.useState(key);
  if (key !== shown) {
    setShown(key);
    setFailure(null);
  }

  const error = (name: keyof FarmInput) =>
    (form.submitCount > 0 || form.touched[name]) && typeof form.errors[name] === "string"
      ? form.errors[name]
      : undefined;
  const busy = form.isSubmitting || reopening;

  const reopen = async () => {
    if (!current) return;
    setFailure(null);
    setReopening(true);
    try {
      await apiRequest(`/api/farms/${current.id}/reopen`, "POST");
      onSaved(`${current.name} is open again.`);
    } catch (e) {
      setFailure(e as AuthError);
    } finally {
      setReopening(false);
    }
  };

  return (
    <>
      <Sheet
        open={farm !== null}
        onClose={() => !busy && onClose()}
        title={current ? current.name : "Add a farm"}
        subtitle={
          current ? (current.status === "closed" ? "Closed farm" : "Edit farm") : "Another place you keep birds"
        }
        footer={
          <div className="space-y-2">
            <ActionFeedback action={{ failure }} />
            <div className="flex items-center gap-2">
              {current?.status === "active" && (
                <Button
                  changes
                  variant="ghost"
                  className="text-danger-fg"
                  disabled={busy}
                  onClick={() => setClosing(true)}
                >
                  Close farm
                </Button>
              )}
              {current?.status === "closed" && (
                <Button changes variant="secondary" loading={reopening} disabled={busy} onClick={() => void reopen()}>
                  Open again
                </Button>
              )}
              <Button type="submit" form="farm-form" fullWidth loading={form.isSubmitting} disabled={busy} size="lg">
                {current ? "Save changes" : "Add farm"}
              </Button>
            </div>
          </div>
        }
      >
        <form id="farm-form" noValidate onSubmit={form.handleSubmit} className="space-y-5">
          <Field id="name" label="Name" error={error("name")}>
            {(a11y) => (
              <Input
                {...a11y}
                {...form.getFieldProps("name")}
                placeholder="South site"
                autoComplete="off"
                maxLength={60}
              />
            )}
          </Field>
          <Field id="state" label="State" error={error("state")} hint="Optional">
            {(a11y) => (
              <Input {...a11y} {...form.getFieldProps("state")} placeholder="Ogun" autoComplete="off" maxLength={40} />
            )}
          </Field>
          <Field id="address" label="Address" error={error("address")} hint="Optional">
            {(a11y) => <Textarea {...a11y} {...form.getFieldProps("address")} rows={2} maxLength={200} />}
          </Field>
          <Field
            id="logTime"
            label="Daily log by"
            error={error("logTime")}
            hint="If a house isn't logged by then, whoever logs it gets a reminder on their phone."
          >
            {(a11y) => (
              <Select
                {...a11y}
                value={form.values.logTime ?? DEFAULT_LOG_TIME}
                onChange={(e) => void form.setFieldValue("logTime", e.target.value)}
              >
                {LOG_TIMES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {current?.status === "closed" && (
            <p className="flex items-start gap-2 rounded-xl bg-surface-subtle px-3 py-2.5 text-sm text-fg-muted">
              <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
              This farm is closed. Its history stays, but it isn&apos;t in the farm switcher. Open it again to use it.
            </p>
          )}
          {current?.status === "active" && current.houses === 0 && (
            <p className="flex items-start gap-2 rounded-xl bg-brand-subtle px-3 py-2.5 text-sm text-brand-fg">
              <Warehouse className="mt-0.5 size-4 shrink-0" aria-hidden />
              No houses yet. Add them from &ldquo;Houses on {current.name}&rdquo; once it&apos;s saved.
            </p>
          )}
        </form>
      </Sheet>

      <ConfirmDialog
        open={closing}
        onOpenChange={setClosing}
        title={`Close ${current?.name ?? "this farm"}?`}
        description="It leaves the farm switcher and nothing new happens on it. Its history stays, and you can open it again."
        confirmLabel="Close farm"
        onConfirm={async () => {
          if (!current) return;
          await apiRequest(`/api/farms/${current.id}/close`, "POST");
          onSaved(`${current.name} closed.`);
        }}
      />
    </>
  );
}
