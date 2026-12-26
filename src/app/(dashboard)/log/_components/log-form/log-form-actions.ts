"use client";

import { toast } from "sonner";

import { type AuthError, apiRequest } from "@/lib/auth/client";
import { type LogInput, spanLabel, validateLog } from "@/lib/logs/rules";
import type { LogView } from "@/lib/logs/service";
import type { Paged } from "@/lib/paging";

import { day, newRequestId } from "./helpers";
import { type Values } from "./types";
import { type LogFormState } from "./use-log-form";

/** What the detailed log checks and does once there are batches: its errors, and saving it. */
export function logFormActions(f: LogFormState) {
  const {
    today,
    router,
    batchId,
    date,
    span,
    endDate,
    vaccines,
    setVaccines,
    others,
    setOthers,
    setFetched,
    setSaved,
    requestId,
    setRequestId,
    setBusy,
    failure,
    setFailure,
    submitted,
    setSubmitted,
    outbox,
    batch,
    known,
    existing,
    choices,
    fresh,
    values,
    setValues,
  } = f;
  const span_ = span === "day" ? null : endDate;
  const errors = validateLog(
    { ...values, batchId, date, endDate: span_ },
    {
      today,
      placedOn: batch?.placedOn,
      layer: batch?.type === "layer",
      breeder: !!batch?.breeder,
    },
  );
  const show = (name: keyof LogInput) =>
    failure?.field === name ? failure.message : submitted ? errors[name] : undefined;
  const set = <K extends keyof Values>(name: K, value: Values[K]) => setValues((v) => ({ ...v, [name]: value }));
  const loggedOn = (id: string) => known.some((l) => l.batchId === id && l.date === date);

  const save = async () => {
    setSubmitted(true);
    setFailure(null);
    if (Object.keys(errors).length) {
      document.getElementById(Object.keys(errors)[0])?.focus();
      return;
    }
    const body = {
      ...values,
      batchId,
      date,
      endDate: span_,
      vaccines: [
        ...Object.entries(vaccines).map(([scheduleKey, v]) => ({
          scheduleKey,
          itemId: v.itemId || null,
          quantity: v.itemId && Number(v.quantity) > 0 ? Number(v.quantity) : null,
        })),
        ...others
          .filter((o) => o.product.trim())
          .map((o) => ({
            product: o.product.trim(),
            kind: o.kind,
            itemId: o.itemId || null,
            quantity: o.itemId && Number(o.quantity) > 0 ? Number(o.quantity) : null,
          })),
      ],
    };
    setBusy(true);
    try {
      const log = existing
        ? await apiRequest<LogView>(`/api/logs/${existing.id}`, "PATCH", { ...body, version: existing.version })
        : await apiRequest<LogView>("/api/logs", "POST", { ...body, requestId });
      setSaved((s) => [log, ...s.filter((l) => l.id !== log.id)]);
      setVaccines({});
      setOthers([]);
      setRequestId(newRequestId());
      const when = span_
        ? (choices.find((c) => c.from === date)?.label.toLowerCase() ?? spanLabel(date, span_))
        : date === today
          ? "today"
          : day(date);
      toast.success(`${existing ? "Updated" : "Logged"} ${batch!.code} for ${when}.`);
      router.refresh();
    } catch (e) {
      const error = e as AuthError;
      if (error.status === 0 && !existing) {
        outbox.enqueue({
          requestId,
          body,
          label: `${batch!.code}, ${span_ ? spanLabel(date, span_) : day(date)}`,
          savedAt: new Date().toISOString(),
        });
        setRequestId(newRequestId());
        setValues(fresh());
        setSubmitted(false);
        toast.message("No signal: saved on this phone. It sends by itself when you're back online.");
      } else if (error.code === "already_logged") {
        // Logged from another phone a moment ago: load it to edit.
        const logs = await apiRequest<Paged<LogView>>(`/api/logs?batchId=${batchId}&date=${date}`, "GET").then(
          (page) => page.rows,
          () => [],
        );
        setFetched((f) => [...logs, ...f]);
        setFailure({
          ...error,
          message: "Someone just logged this day from another phone. It's open now: check it, then save.",
        });
      } else setFailure(error);
    } finally {
      setBusy(false);
    }
  };

  return { span_, errors, show, set, loggedOn, save };
}

export type LogFormModel = LogFormState & ReturnType<typeof logFormActions>;
