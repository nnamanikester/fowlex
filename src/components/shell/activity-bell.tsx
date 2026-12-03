"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, CalendarClock, CreditCard, ShieldAlert, Store, Wrench } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover } from "@/components/ui/popover";
import type { Activity, ActivityPage } from "@/lib/activity/service";
import { apiRequest } from "@/lib/auth/client";
import { can } from "@/lib/auth/permissions";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";

/** How often the bell asks if there's anything new, while the app is open and in view. */
export const POLL_MS = 30_000;

const initials = (name: string) =>
  name
    .replace(/\(.*\)/, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

/** "just now", "5 min ago", "3 h ago", "yesterday", then the date. */
export function ago(iso: string, now = Date.now()) {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 172_800) return "yesterday";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" }).format(
    new Date(iso),
  );
}

/** Who did it, at a glance: a person's initials, or what a customer, Paystack or a job is. */
function Who({ activity }: { activity: Activity }) {
  const { origin, name } = activity.actor;
  const icon =
    activity.tone === "warning" && origin === "system" ? (
      <ShieldAlert />
    ) : origin === "paystack" ? (
      <CreditCard />
    ) : origin === "schedule" ? (
      <CalendarClock />
    ) : origin === "customer" ? (
      <Store />
    ) : origin === "system" ? (
      <Wrench />
    ) : null;
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-full text-xs font-bold [&_svg]:size-4",
        activity.tone === "warning" ? "bg-danger-subtle text-danger-fg" : "bg-surface-subtle text-fg",
      )}
    >
      {icon ?? initials(name)}
    </span>
  );
}

/**
 * The bell in the header, for owners: a number for what others did since they last looked, and
 * the list of everything done on the farm, newest first. Each opens the record it was about. Asks
 * for news every half minute while the app is in view, and when it comes back into view.
 */
export function ActivityBell() {
  const { me } = useWorkspace();
  if (!can(me.role, "activity.watch")) return null;
  return <ActivityPanel />;
}

function ActivityPanel() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const [count, setCount] = React.useState(0);
  const [items, setItems] = React.useState<Activity[] | null>(null);
  const [next, setNext] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  const refreshCount = React.useCallback(async () => {
    if (document.visibilityState !== "visible" || navigator.onLine === false) return;
    try {
      setCount((await apiRequest<{ count: number }>("/api/activity/unread", "GET")).count);
    } catch {
      // Asked again on the next tick.
    }
  }, []);

  React.useEffect(() => {
    // On arriving (and on each page change), then every half minute and on coming back into view.
    const first = window.setTimeout(() => void refreshCount(), 0);
    const tick = window.setInterval(() => void refreshCount(), POLL_MS);
    const back = () => void refreshCount();
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [refreshCount, pathname]);

  const load = async (before: string | null) => {
    setLoading(true);
    setFailed(false);
    try {
      const page = await apiRequest<ActivityPage>(
        `/api/activity${before ? `?before=${encodeURIComponent(before)}` : ""}`,
        "GET",
      );
      setItems((now) => (before && now ? [...now, ...page.items] : page.items));
      setNext(page.next);
      if (!before) {
        // Opened: what's here is seen. The dots stay until it's closed, to show what was new.
        await apiRequest("/api/activity/seen", "POST").catch(() => undefined);
        setCount(0);
      }
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const toggle = () => {
    const opening = !open;
    setOpen(opening);
    if (opening) void load(null);
  };

  const go = (href: string | null) => {
    setOpen(false);
    if (href) router.push(href);
  };

  const label = count ? `Notifications: ${count === 99 ? "99+" : count} new` : "Notifications";
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label="Notifications"
      align="end"
      className="flex max-h-[min(36rem,calc(100dvh-6rem))] w-[min(26rem,calc(100vw-1.5rem))] flex-col p-0"
      anchor={
        <button
          type="button"
          aria-expanded={open}
          aria-label={label}
          onClick={toggle}
          className="focus-ring relative grid size-10 place-items-center rounded-xl text-fg-muted hover:bg-surface-subtle"
        >
          <Bell className="size-5" aria-hidden />
          {count > 0 && (
            <span
              aria-hidden
              className="num absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold leading-none text-white"
            >
              {count === 99 ? "99+" : count}
            </span>
          )}
        </button>
      }
    >
      <div className="flex items-baseline justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="text-base font-bold text-fg-heading">Notifications</h2>
        <Link
          href="/settings/audit"
          onClick={() => setOpen(false)}
          className="focus-ring rounded text-sm font-semibold text-brand hover:underline"
        >
          Audit log
        </Link>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {items === null ? (
          <p className="px-4 py-6 text-sm text-fg-muted">{failed ? "Couldn't load. Try again." : "Loading…"}</p>
        ) : items.length === 0 ? (
          <p className="px-4 py-6 text-sm text-fg-muted">Nothing has happened on the farm yet.</p>
        ) : (
          <ul aria-label="What happened" className="divide-y divide-line">
            {items.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => go(a.href)}
                  disabled={!a.href}
                  aria-label={`${a.actor.you ? "You" : a.actor.name} ${a.summary}, ${ago(a.at)}${a.unread ? ", new" : ""}`}
                  className={cn(
                    "focus-ring flex w-full gap-3 px-4 py-3 text-left transition-colors enabled:hover:bg-surface-subtle",
                    a.unread && "bg-brand-subtle/40",
                  )}
                >
                  <Who activity={a} />
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block text-sm text-fg">
                      <strong className="font-semibold">{a.actor.you ? "You" : a.actor.name}</strong> {a.summary}
                    </span>
                    {a.entries
                      .flatMap((e) => e.changes)
                      .slice(0, 2)
                      .map((c) => (
                        <span key={c.field} className="block truncate text-xs text-fg-muted">
                          {c.field}: {c.before} → {c.after}
                        </span>
                      ))}
                    <span className="flex items-center gap-1.5 text-xs text-fg-subtle">
                      {a.unread && <span aria-hidden className="size-1.5 rounded-full bg-brand" />}
                      {ago(a.at)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {next && (
        <div className="border-t border-line p-2">
          <Button variant="ghost" size="sm" fullWidth loading={loading} onClick={() => void load(next)}>
            Show earlier
          </Button>
        </div>
      )}
    </Popover>
  );
}
