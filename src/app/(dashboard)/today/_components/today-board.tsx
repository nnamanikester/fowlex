import Link from "next/link";
import { Bird, ChevronRight, CircleCheck, ClipboardPen, Egg, HandCoins, ShoppingCart, Wheat } from "lucide-react";

import { Panel } from "@/components/kit";
import { formatNaira } from "@/lib/money";
import type { Today } from "@/lib/today/service";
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
    <li className="min-w-0">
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
    </li>
  );
}

/** Today on the farm: what needs someone, then each part as a tile that opens its own screen. */
export function TodayBoard({ data }: { data: Today }) {
  const { birds, logged, feed, eggs, sales, owed, needs, week } = data;
  return (
    <div className="space-y-4">
      <Panel title="Needs you" flush>
        {needs.length ? (
          <ul className="divide-y divide-line" aria-label="Needs you">
            {needs.map((need) => (
              <li key={need.key}>
                <Link
                  href={need.href}
                  className="focus-ring flex items-center gap-3 px-5 py-3 font-medium text-fg hover:bg-surface-subtle"
                >
                  <span className="size-2 shrink-0 rounded-full bg-warning" aria-hidden />
                  <span className="min-w-0 flex-1">{need.text}</span>
                  <ChevronRight className="size-4 text-fg-subtle" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex items-center gap-2 px-5 py-4 text-sm text-fg-muted">
            <CircleCheck className="size-4 text-success-fg" aria-hidden /> Nothing needs you right now.
          </p>
        )}
      </Panel>

      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3" aria-label="The farm today">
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
            value={logged.houses ? `${n(logged.done)} of ${n(logged.houses)}` : "–"}
            note={
              !logged.houses
                ? "No birds to log"
                : logged.missing.length
                  ? `${logged.missing.length === 1 ? "1 house" : `${n(logged.missing.length)} houses`} still to log`
                  : "Every house is logged"
            }
            icon={ClipboardPen}
            attention={logged.missing.length > 0}
          />
        )}
        {feed && (
          <Tile
            href="/inventory"
            label="Feed left"
            value={feed.daysLeft === null ? "–" : days(feed.daysLeft)}
            note={feed.usedTodayKg ? `${n(feed.usedTodayKg)} kg used today` : "None used today yet"}
            icon={Wheat}
            attention={feed.daysLeft !== null && feed.daysLeft < 7}
          />
        )}
        {eggs && (
          <Tile
            href="/batches"
            label="Eggs today"
            value={n(eggs.today)}
            note="Collected, cracked ones too"
            icon={Egg}
          />
        )}
        {sales && (
          <Tile
            href={`/sales?period=custom&from=${week.from}&to=${week.to}`}
            label="Sold, 7 days"
            value={formatNaira(sales.kobo, { compact: true })}
            note={sales.birds ? `${n(sales.birds)} birds` : "No birds sold"}
            icon={ShoppingCart}
          />
        )}
        {owed && (
          <Tile
            href="/invoices"
            label="Owed to you"
            value={formatNaira(owed.kobo, { compact: true })}
            note={owed.overdue ? `${formatNaira(owed.overdueKobo, { compact: true })} overdue` : "Nothing overdue"}
            icon={HandCoins}
            attention={owed.overdue > 0}
          />
        )}
      </ul>
    </div>
  );
}
