"use client";

import { toast } from "sonner";

import { type AuthError, apiRequest } from "@/lib/auth/client";
import { LOGS, waitingLogFor } from "@/lib/logs/offline";
import { sendOrKeep } from "@/lib/offline/outbox";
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
    waitingLogs,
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
    const label = `${batch!.code}, ${span_ ? spanLabel(date, span_) : day(date)}`;
    // These days already waiting on this phone: saving changes that log, never a second.
    const waiting = existing ? undefined : waitingLogFor(waitingLogs, batchId, date, span_);
    try {
      // A log already saved changes from the version it was opened at, so a change made on another
      // phone since is a conflict, not a silent overwrite.
      const sent = existing
        ? await sendOrKeep<LogView>(`${LOGS}/${existing.id}`, body, {
            requestId,
            label,
            method: "PATCH",
            version: existing.version,
          })
        : await sendOrKeep<LogView>(LOGS, body, { requestId: waiting?.requestId ?? requestId, label });
      setVaccines({});
      setOthers([]);
      setRequestId(newRequestId());
      if (sent.queued) {
        setValues(fresh());
        setSubmitted(false);
        toast.message("Saved on this phone. It sends by itself when you're online.");
        return;
      }
      const log = sent.result;
      setSaved((s) => [log, ...s.filter((l) => l.id !== log.id)]);
      const when = span_
        ? (choices.find((c) => c.from === date)?.label.toLowerCase() ?? spanLabel(date, span_))
        : date === today
          ? "today"
          : day(date);
      toast.success(`${existing ? "Updated" : "Logged"} ${batch!.code} for ${when}.`);
      router.refresh();
    } catch (e) {
      const error = e as AuthError;
      if (error.code === "already_logged") {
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
