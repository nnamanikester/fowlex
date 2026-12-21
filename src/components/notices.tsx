"use client";

import * as React from "react";

import { NoticeBanner } from "@/components/messages/notice-banner";
import { WhatsNewCard } from "@/components/messages/whats-new";
import { Modal } from "@/components/ui/modal";
import { authRequest } from "@/lib/auth/client";
import type { AppMessage } from "@/lib/messages/content";

const tell = (id: string, what: "seen" | "dismissed" | "clicked") =>
  // A visit from Fowlex's support, or no connection, just doesn't keep it.
  authRequest(`/api/announcements/${id}`, "POST", { what }).catch(() => undefined);

/**
 * Fowlex's messages to this person (7.8, 7.11), at the top of the page: notices as calm banners,
 * each until put away; and the newest What's new they haven't seen, once, in a sheet they swipe
 * through. Seeing, putting away and following a link are each told to Fowlex once. Nothing at all
 * when there's nothing to say.
 */
export function Notices() {
  const [messages, setMessages] = React.useState<AppMessage[]>([]);
  React.useEffect(() => {
    let live = true;
    authRequest<{ messages: AppMessage[] }>("/api/announcements", "GET")
      .then((r) => live && setMessages(r.messages))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const notices = messages.filter((m) => m.kind === "notice");
  const news = messages.find((m) => m.kind === "news") ?? null;
  const shown = React.useRef(new Set<string>());
  React.useEffect(() => {
    for (const m of [...notices, ...(news ? [news] : [])])
      if (!shown.current.has(m.id)) {
        shown.current.add(m.id);
        void tell(m.id, "seen");
      }
  }, [notices, news]);

  const away = (id: string) => {
    setMessages((all) => all.filter((x) => x.id !== id));
    void tell(id, "dismissed");
  };

  if (!messages.length) return null;
  return (
    <>
      {notices.length > 0 && (
        <section aria-label="From Fowlex" className="mb-6 space-y-3">
          {notices.map((n) => (
            <NoticeBanner
              key={n.id}
              message={n}
              onDismiss={() => away(n.id)}
              onLink={() => void tell(n.id, "clicked")}
            />
          ))}
        </section>
      )}
      {news && (
        <Modal open onClose={() => away(news.id)} compact={false}>
          <WhatsNewCard message={news} onDone={() => away(news.id)} className="-m-5" />
        </Modal>
      )}
    </>
  );
}
