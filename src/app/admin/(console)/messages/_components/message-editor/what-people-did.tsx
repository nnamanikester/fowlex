"use client";

import { StatCard } from "@/components/kit/stat-card";
import type { MessageDetail } from "@/lib/messages/service";

/** What people did with a published message: who it reaches, seen, put away, clicked, emailed. */
export function WhatPeopleDid({ loaded }: { loaded: MessageDetail }) {
  return (
    <section aria-label="What people did" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <StatCard
        label="Reaches"
        value={loaded.reach.people.toLocaleString("en-NG")}
        hint={`${loaded.reach.businesses} businesses`}
      />
      <StatCard label="Seen" value={loaded.stats.seen.toLocaleString("en-NG")} />
      <StatCard label="Put away" value={loaded.stats.dismissed.toLocaleString("en-NG")} />
      <StatCard label="Clicked" value={loaded.stats.clicked.toLocaleString("en-NG")} />
      <StatCard
        label="Emailed"
        value={loaded.stats.emailedTo.toLocaleString("en-NG")}
        hint={loaded.email ? undefined : "Not emailed"}
      />
      <StatCard label="Emails opened" value={loaded.stats.emailsOpened.toLocaleString("en-NG")} />
    </section>
  );
}
