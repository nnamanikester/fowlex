"use client";

import Link from "next/link";
import { ClipboardPen } from "lucide-react";

import { EmptyState, Panel } from "@/components/kit";
import { LinkButton } from "@/components/ui/button";
import { ageOn } from "@/lib/batches/rules";
import type { BatchView } from "@/lib/batches/service";
import { bags, spanDays, spanLabel, trays } from "@/lib/logs/rules";
import { type Sign, SIGN_WORDS } from "@/lib/logs/farm-day/rules";
import type { LogView } from "@/lib/logs/service";

import { day, n } from "./helpers";

/** The batch's days, newest first: a card per day on phones. */
export function DailyLogs({ logs, batch, canLog }: { logs: LogView[]; batch: BatchView; canLog: boolean }) {
  const action = canLog ? (
    <LinkButton href={`/log?batch=${batch.id}`} size="sm">
      <ClipboardPen /> Log the farm&apos;s day
    </LinkButton>
  ) : undefined;
  if (!logs.length)
    return (
      <Panel>
        <EmptyState
          icon={<ClipboardPen />}
          title="No days logged yet"
          description="Each day's deaths, culls, feed and water, logged from a phone in the house."
          action={action}
        />
      </Panel>
    );
  return (
    <Panel title={`${logs.length} day${logs.length === 1 ? "" : "s"} logged`} actions={action} flush>
      <ul className="divide-y divide-line">
        {logs.map((l) => (
          <li key={l.id} className="grid gap-1 px-5 py-3.5 sm:grid-cols-[8rem_1fr] sm:gap-4">
            <span className="font-semibold text-fg">
              {l.endDate ? spanLabel(l.date, l.endDate) : day(l.date)}
              <span className="block text-xs font-normal text-fg-subtle">
                {l.endDate
                  ? `Days ${Math.max(0, ageOn(batch, l.date))} to ${ageOn(batch, l.endDate)} · ${spanDays(l.date, l.endDate)} days`
                  : `Day ${Math.max(0, ageOn(batch, l.date))}`}
              </span>
            </span>
            <span className="num flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-muted">
              <span>
                <strong className="text-fg">{l.deaths}</strong> dead
              </span>
              {l.sick > 0 && (
                <span>
                  <strong className="text-fg">{n(l.sick)}</strong> fell sick
                </span>
              )}
              <span>
                <strong className="text-fg">{l.culls}</strong> culled
              </span>
              {l.cockDeaths > 0 && (
                <span>
                  <strong className="text-fg">{l.cockDeaths}</strong> cock{l.cockDeaths === 1 ? "" : "s"} dead
                </span>
              )}
              {l.sold > 0 && (
                <span>
                  <strong className="text-fg">{n(l.sold)}</strong> taken for sale
                </span>
              )}
              {l.eggs && (
                <span>
                  <strong className="text-fg">{n(l.eggs.collected)}</strong> eggs ({trays(l.eggs.collected)})
                  {l.eggs.cracked ? `, ${n(l.eggs.cracked)} cracked` : ""}
                </span>
              )}
              {/* A breeder flock's day of eggs goes into an incubator in one tap. */}
              {canLog && batch.breeder && l.eggs && l.eggs.collected > l.eggs.cracked && (
                <Link
                  href={`/hatchery?set=1&flock=${batch.id}&collected=${l.date}`}
                  className="focus-ring rounded font-semibold text-brand-fg underline-offset-4 hover:underline"
                >
                  Set these eggs
                </Link>
              )}
              <span>
                <strong className="text-fg">{l.feedKg}</strong> kg {l.feedType.toLowerCase()} ({bags(l.feedKg)})
              </span>
              {l.waterLitres !== null && (
                <span>
                  <strong className="text-fg">{n(l.waterLitres)}</strong> L water
                </span>
              )}
              {l.avgWeightGrams !== null && (
                <span>
                  <strong className="text-fg">{(l.avgWeightGrams / 1000).toFixed(2)}</strong> kg average
                </span>
              )}
              {(l.signs ?? []).length > 0 && (
                <span className="basis-full text-fg">
                  {(l.signs ?? []).map((s) => SIGN_WORDS[s as Sign] ?? s).join(", ")}
                </span>
              )}
              {l.photo && (
                <a
                  href={l.photo.url}
                  target="_blank"
                  rel="noreferrer"
                  className="focus-ring rounded font-semibold text-brand-fg underline-offset-4 hover:underline"
                >
                  See the photo
                </a>
              )}
              {l.notes && <span className="basis-full text-fg-subtle">{l.notes}</span>}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
