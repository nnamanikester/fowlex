import type * as React from "react";
import Link from "next/link";
import { Bird, ChevronRight, CircleCheck, ClipboardPen, Egg, HandCoins, ShoppingCart, Wheat } from "lucide-react";

import { NeedRow } from "./need-row";
import { Panel } from "@/components/kit";
import { Skeleton } from "@/components/ui/skeleton";
import { formatNaira } from "@/lib/money";
import type { Need, Today, TodayFarm } from "@/lib/today/service";
import { cn } from "@/lib/utils";

const n = (x: number) => x.toLocaleString("en-NG");
const days = (x: number) => `${x.toLocaleString("en-NG", { maximumFractionDigits: 1 })} ${x === 1 ? "day" : "days"}`;

/** One part of the farm: a number, a word on it, and the whole tile opens its screen. */
function Tile({
  href,
  label,
  value,
  note,
  icon: Icon,
  attention = false,
}: {
  href: string;
  label: string;
  value: string;
  note: string;
  icon: typeof Bird;
  attention?: boolean;
}) {
  return (
    <div role="listitem" className="min-w-0">
      <Link
        href={href}
        className="focus-ring group flex h-full min-w-0 flex-col rounded-xl border border-line bg-surface p-4 shadow-card transition-colors hover:bg-surface-subtle sm:p-5"
      >
        <span className="flex items-center gap-2 text-sm text-fg-muted">
          <Icon className="size-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 leading-snug">{label}</span>
          <ChevronRight className="size-4 shrink-0 text-fg-subtle group-hover:text-fg-muted" aria-hidden />
        </span>
        <span className="num mt-2 text-2xl font-extrabold tracking-tight text-fg-heading [overflow-wrap:anywhere] sm:text-3xl">
          {value}
        </span>
        <span className={cn("mt-1 text-xs", attention ? "font-medium text-warning-fg" : "text-fg-subtle")}>{note}</span>
      </Link>
    </div>
  );
}

/** What needs someone today, each a tap from where to do it; calm when nothing does. */
export function NeedsPanel({ needs }: { needs: Need[] }) {
  return (
    <Panel title="Needs you" flush>
      {needs.length ? (
        <ul className="divide-y divide-line" aria-label="Needs you">
          {needs.map((need) => (
            <li key={need.key}>
              <NeedRow need={need} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-2 px-5 py-4 text-sm text-fg-muted">
          <CircleCheck className="size-4 text-success-fg" aria-hidden /> Nothing needs you right now.
        </p>
      )}
    </Panel>
  );
}

/** The tiles' grid: each part of the farm drops its tiles in as it's ready. */
export function TodayTiles({ children }: { children: React.ReactNode }) {
  return (
    <div role="list" className="grid grid-cols-2 gap-3 lg:grid-cols-3" aria-label="The farm today">
      {children}
    </div>
  );
}

/** A tile arriving: the same size as the tile, so nothing jumps. */
export function TileSkeleton() {
  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-line bg-surface p-4 shadow-card sm:p-5">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-3 h-7 w-20 sm:h-8" />
      <Skeleton className="mt-2 h-3 w-28" />
    </div>
  );
}

/** Birds alive, houses logged and, on a farm with layers, eggs today. */
export function FarmTiles({ farm: { birds, logged, eggs } }: { farm: TodayFarm }) {
  return (
    <>
      {birds && (
        <Tile
          href="/batches"
          label="Birds alive"
          value={n(birds.alive)}
          note={birds.diedToday ? `${n(birds.diedToday)} died today` : "None died today"}
          icon={Bird}
          attention={birds.diedToday > 0}
        />
      )}
      {logged && (
        <Tile
          href="/log"
          label="Logged today"
          value={
            !logged.farms
              ? "–"
              : logged.farms === 1
                ? logged.missing.length
                  ? "Not yet"
                  : "Yes"
                : `${n(logged.done)} of ${n(logged.farms)}`
          }
          note={
            !logged.farms
              ? "No birds to log"
              : logged.missing.length
                ? logged.farms === 1
                  ? "The farm's day takes a minute"
                  : `${logged.missing.length === 1 ? logged.missing[0] : `${n(logged.missing.length)} farms`} still to log`
                : logged.farms === 1
                  ? "The farm's day is in"
                  : "Every farm is logged"
          }
          icon={ClipboardPen}
          attention={logged.missing.length > 0}
        />
      )}
      {eggs && (
        <Tile href="/batches" label="Eggs today" value={n(eggs.today)} note="Collected, cracked ones too" icon={Egg} />
      )}
    </>
  );
}

/** How long the feed lasts, and what's been used today. */
export function FeedTile({ feed }: { feed: Today["feed"] }) {
  if (!feed) return null;
  return (
    <Tile
      href="/inventory"
      label="Feed left"
      value={feed.daysLeft === null ? "–" : days(feed.daysLeft)}
      note={feed.usedTodayKg ? `${n(feed.usedTodayKg)} kg used today` : "None used today yet"}
      icon={Wheat}
      attention={feed.daysLeft !== null && feed.daysLeft < 7}
    />
  );
}

/** Sold in the last seven days; opens Sales on the same days, so its total matches. */
export function SalesTile({ sales, week }: { sales: Today["sales"]; week: Today["week"] }) {
  if (!sales) return null;
  return (
    <Tile
      href={`/sales?period=custom&from=${week.from}&to=${week.to}`}
      label="Sold, 7 days"
      value={formatNaira(sales.kobo, { compact: true })}
      note={sales.birds ? `${n(sales.birds)} birds` : "No birds sold"}
      icon={ShoppingCart}
    />
  );
}

/** What customers owe, and what's overdue. */
export function OwedTile({ owed }: { owed: Today["owed"] }) {
  if (!owed) return null;
  return (
    <Tile
      href="/invoices"
      label="Owed to you"
      value={formatNaira(owed.kobo, { compact: true })}
      note={owed.overdue ? `${formatNaira(owed.overdueKobo, { compact: true })} overdue` : "Nothing overdue"}
      icon={HandCoins}
      attention={owed.overdue > 0}
    />
  );
}
