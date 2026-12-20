"use client";

import * as React from "react";
import Link from "next/link";
import { CalendarRange, CircleStop, ExternalLink } from "lucide-react";

import { type DealTerms } from "./agree-deal";
import { APPLIES, dates, day, fromInputDay, inputDay, naira, STATE, terms as dealWords } from "./words";
import { Field, FormAlert } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { done } from "@/components/kit/notify";
import { DetailSkeleton } from "@/components/kit/skeletons";
import { Timeline } from "@/components/kit/timeline";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buttonClasses } from "@/components/ui/button-classes";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { DealView } from "@/lib/billing/deals";
import { priceOf } from "@/lib/billing/price";
import { cn } from "@/lib/utils";

type Story = {
  deal: DealView;
  business: { id: string; name: string };
  state: "active" | "scheduled" | "ended";
  hasSubscription: boolean;
  events: { id: string; at: string; title: string; reason: string; actor: string }[];
  payments: { id: string; reference: string; status: string; amountKobo: number; discountKobo: number; at: string }[];
};

/** One deal beside the list: its terms and dates, moving them, ending it, and its story. */
export function DealPanel({
  id,
  onClose,
  canChange,
  onChanged,
}: {
  id: string | null;
  onClose: () => void;
  canChange: boolean;
  onChanged: () => void;
}) {
  const [loaded, setLoaded] = React.useState<{ id: string; story: Story; terms: DealTerms | null } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [acting, setActing] = React.useState<"dates" | "end" | null>(null);
  const [turn, setTurn] = React.useState(0);

  React.useEffect(() => {
    if (!id) return;
    let live = true;
    authRequest<Story>(`/api/deals/${id}`, "GET")
      .then(async (story) => {
        const terms =
          story.state === "active"
            ? await authRequest<DealTerms>(`/api/deals/terms?businessId=${story.business.id}`, "GET").catch(() => null)
            : null;
        if (!live) return;
        setLoaded({ id, story, terms });
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [id, turn]);

  const data = loaded?.id === id ? loaded : null;
  const s = data?.story;
  const d = s?.deal;
  const changed = () => {
    setTurn((t) => t + 1);
    onChanged();
  };

  return (
    <Sheet
      open={!!id}
      onClose={onClose}
      title={s && d ? `${dealWords(d)} for ${s.business.name}` : "Deal"}
      subtitle={
        s && d ? (
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={STATE[s.state].tone}>{STATE[s.state].label}</Badge>
            <span>{dates(d)}</span>
          </span>
        ) : undefined
      }
      footer={
        s && canChange && s.state !== "ended" ? (
          <div className="flex w-full flex-wrap justify-end gap-3">
            <Button variant="secondary" onClick={() => setActing("dates")}>
              <CalendarRange aria-hidden /> Change dates
            </Button>
            <Button variant="danger" onClick={() => setActing("end")}>
              <CircleStop aria-hidden /> End now
            </Button>
          </div>
        ) : undefined
      }
    >
      {failure && <FormAlert title={failure.message} />}
      {!s || !d ? (
        !failure && <DetailSkeleton />
      ) : (
        <div className="space-y-6">
          <dl className="divide-y divide-line rounded-xl border border-line text-sm">
            <Fact label="Business">
              <Link href={`/businesses/${s.business.id}`} className="font-semibold text-brand-fg hover:underline">
                {s.business.name}
              </Link>
            </Fact>
            <Fact label="Deal">
              {d.kind === "percent" ? `${d.value}% off` : `${naira(d.value)} a period, before VAT`}
            </Fact>
            <Fact label="For">{APPLIES[d.applies]}</Fact>
            <Fact label="Starts">{day(d.startsAt)}</Fact>
            <Fact label="Ends">
              {d.endedAt ? `Ended ${day(d.endedAt)}` : d.endsAt ? day(d.endsAt) : "Until changed"}
            </Fact>
            <Fact label="Agreed by">{d.byName || "Fowlex"}</Fact>
            <Fact label="Why">
              <span className="text-left">“{d.reason}”</span>
            </Fact>
            {!s.hasSubscription && <Fact label="Subscription">None yet: it applies once they subscribe.</Fact>}
          </dl>

          <section aria-label="Payments it discounted">
            <h3 className="mb-2 text-sm font-semibold text-fg-heading">Payments it discounted</h3>
            {s.payments.length ? (
              <ul className="divide-y divide-line rounded-xl border border-line text-sm">
                {s.payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="min-w-0">
                      <span className="block">{day(p.at)}</span>
                      <span className="num block truncate text-xs text-fg-muted">{p.reference}</span>
                    </span>
                    <span className="num text-right">
                      {naira(p.amountKobo)}
                      <span className="block text-xs text-success-fg">{naira(p.discountKobo)} off</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-fg-muted">None yet.</p>
            )}
          </section>

          <section aria-label="History">
            <h3 className="mb-2 text-sm font-semibold text-fg-heading">History</h3>
            <Timeline
              events={s.events.map((e) => ({
                id: e.id,
                at: e.at,
                title: e.title,
                detail: e.reason,
                actor: e.actor,
                tone: e.title === "Ended early" ? "danger" : e.title.startsWith("Agreed") ? "success" : "neutral",
              }))}
              empty="Agreed before the console kept a history."
            />
          </section>

          <Link
            href={`/businesses/${s.business.id}?tab=billing`}
            className={cn(buttonClasses({ variant: "ghost", size: "sm" }), "w-fit")}
          >
            The business&rsquo;s billing <ExternalLink aria-hidden />
          </Link>
        </div>
      )}

      {s && d && acting === "dates" && (
        <MoveDates
          story={s}
          onClose={() => setActing(null)}
          onDone={() => {
            setActing(null);
            changed();
          }}
        />
      )}
      {s && d && (
        <ConfirmSheet
          open={acting === "end"}
          onClose={() => setActing(null)}
          destructive
          title={`End ${dealWords(d)} for ${s.business.name}`}
          consequences={[
            ...(data?.terms?.plan
              ? (() => {
                  const t = data.terms;
                  const plan = t.plan!;
                  const now = priceOf({ plan, interval: t.interval, farms: t.farms, deal: d, settings: t.vat }).total;
                  const full = priceOf({ plan, interval: t.interval, farms: t.farms, settings: t.vat }).total;
                  const per = t.interval === "yearly" ? "a year" : "a month";
                  return [
                    `From their next charge they pay ${naira(full)} ${per}, the plan's price, instead of ${naira(now)}.`,
                  ];
                })()
              : []),
            "It ends now; nothing already paid changes.",
            "It stays in their history and on this page under Ended.",
          ]}
          confirmLabel="End the deal"
          onConfirm={async (reason) => {
            await authRequest(`/api/businesses/${s.business.id}/deal`, "DELETE", { reason });
            done(`Deal ended for ${s.business.name}`);
            setActing(null);
            changed();
          }}
        />
      )}
    </Sheet>
  );
}

function MoveDates({ story, onClose, onDone }: { story: Story; onClose: () => void; onDone: () => void }) {
  const d = story.deal;
  const scheduled = story.state === "scheduled";
  const [starts, setStarts] = React.useState(inputDay(d.startsAt));
  const [lasts, setLasts] = React.useState<"changed" | "date">(d.endsAt ? "date" : "changed");
  const [ends, setEnds] = React.useState(inputDay(d.endsAt));
  const sameEnd = lasts === "changed" ? d.endsAt === null : inputDay(d.endsAt) === ends;
  const sameStart = !scheduled || inputDay(d.startsAt) === starts;
  return (
    <ConfirmSheet
      open
      onClose={onClose}
      title="Change the deal's dates"
      subtitle={`${dealWords(d)} for ${story.business.name}`}
      consequences={[
        lasts === "changed"
          ? "It runs until someone changes or ends it."
          : ends
            ? `It ends on ${day(fromInputDay(ends)!)}; their owners are told 7 days before.`
            : "Choose the day it ends.",
        ...(scheduled && starts ? [`It starts on ${day(fromInputDay(starts)!)}.`] : []),
      ]}
      ready={!(sameEnd && sameStart) && !(lasts === "date" && !ends)}
      notReadyReason={lasts === "date" && !ends ? "Choose the day it ends." : "Change a date first."}
      confirmLabel="Save the dates"
      onConfirm={async (reason) => {
        await authRequest(`/api/deals/${d.id}`, "PATCH", {
          ...(scheduled && !sameStart && { startsAt: fromInputDay(starts) }),
          endsAt: lasts === "changed" ? null : fromInputDay(ends),
          reason,
        });
        done("Deal's dates changed");
        onDone();
      }}
    >
      <div className="space-y-4">
        {scheduled && (
          <Field id="move-starts" label="Starts">
            {(a11y) => <Input {...a11y} type="date" value={starts} onChange={(e) => setStarts(e.target.value)} />}
          </Field>
        )}
        <Segmented
          label="How long"
          value={lasts}
          onChange={setLasts}
          options={[
            { value: "changed", label: "Until changed" },
            { value: "date", label: "Until a date" },
          ]}
        />
        {lasts === "date" && (
          <Field id="move-ends" label="Ends on">
            {(a11y) => <Input {...a11y} type="date" value={ends} onChange={(e) => setEnds(e.target.value)} />}
          </Field>
        )}
      </div>
    </ConfirmSheet>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-3 py-2.5">
      <dt className="shrink-0 text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-right text-fg">{children}</dd>
    </div>
  );
}
