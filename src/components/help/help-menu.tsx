"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, CircleHelp, Inbox, Mail, MessageCircle, Send } from "lucide-react";

import { Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/menu";
import { SEEN_EVENT } from "./write-back";
import { apiRequest } from "@/lib/auth/client";
import { contactHref, mailtoHref, type SupportContacts, whatsappHref } from "@/lib/help/contact-links";
import { useWorkspace } from "@/lib/workspace";

const NONE: SupportContacts = { whatsapp: "", email: "" };
let known: Promise<SupportContacts> | null = null;
/** Fowlex's WhatsApp and email, asked for once a visit. */
export function supportContactsOnce() {
  known ??= apiRequest<{ contacts: SupportContacts }>("/api/help/contact", "GET")
    .then((r) => r.contacts ?? NONE)
    .catch(() => {
      known = null;
      return NONE;
    });
  return known;
}
/** Forgets them (tests). */
export const forgetSupportContacts = () => {
  known = null;
};

/** Fowlex's contacts, once loaded (empty until then, and when not set). */
export function useSupportContacts() {
  const [contacts, setContacts] = React.useState<SupportContacts>(NONE);
  React.useEffect(() => {
    let live = true;
    void supportContactsOnce().then((c) => live && setContacts(c));
    return () => {
      live = false;
    };
  }, []);
  return contacts;
}

/** How many of Fowlex's replies this person hasn't read: asked once a page, cleared when they read them. */
export function useUnreadReplies() {
  const [unread, setUnread] = React.useState(0);
  const pathname = usePathname();
  React.useEffect(() => {
    let live = true;
    apiRequest<{ unread: number }>("/api/help/support/unread", "GET")
      .then((r) => live && setUnread(r.unread ?? 0))
      .catch(() => undefined);
    const seen = () => setUnread(0);
    window.addEventListener(SEEN_EVENT, seen);
    return () => {
      live = false;
      window.removeEventListener(SEEN_EVENT, seen);
    };
  }, [pathname]);
  return unread;
}

/** The business someone is working in, for the first line of a WhatsApp or an email's subject. */
export function useBusinessName() {
  const { me, businesses, farmName } = useWorkspace();
  return businesses.find((b) => b.id === me.id)?.businessName || farmName;
}

/**
 * Help in the header: the help centre, then the ways to reach Fowlex (WhatsApp with a first
 * message naming the business, email, or a message from the app with the page attached), and your
 * messages. A way Fowlex hasn't set up yet isn't offered.
 */
export function HelpMenu() {
  const router = useRouter();
  const pathname = usePathname();
  const contacts = useSupportContacts();
  const business = useBusinessName();
  const unread = useUnreadReplies();
  return (
    <Menu
      label="Help"
      align="end"
      className="w-64"
      trigger={({ ref, ...props }) => (
        <button
          ref={ref}
          type="button"
          {...props}
          aria-label={unread ? `Help, ${unread === 1 ? "a new reply" : `${unread} new replies`} from Fowlex` : "Help"}
          title="Help"
          className="focus-ring relative grid size-10 place-items-center rounded-xl text-fg-muted hover:bg-surface-subtle hover:text-fg"
        >
          <CircleHelp className="size-5" aria-hidden />
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute right-1.5 top-1.5 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold leading-4 text-white"
            >
              {unread}
            </span>
          )}
        </button>
      )}
    >
      <MenuItem icon={<BookOpen />} onSelect={() => router.push("/help")}>
        Help centre
      </MenuItem>
      <MenuSeparator />
      <MenuLabel>Talk to Fowlex</MenuLabel>
      {contacts.whatsapp && (
        <MenuItem
          icon={<MessageCircle />}
          onSelect={() => window.open(whatsappHref(contacts.whatsapp, business), "_blank", "noopener")}
        >
          Chat on WhatsApp
        </MenuItem>
      )}
      {contacts.email && (
        <MenuItem icon={<Mail />} onSelect={() => window.location.assign(mailtoHref(contacts.email, business))}>
          Email us
        </MenuItem>
      )}
      <MenuItem icon={<Send />} onSelect={() => router.push(contactHref(pathname))}>
        Send us a message
      </MenuItem>
      <MenuItem icon={<Inbox />} onSelect={() => router.push("/help/messages")}>
        {unread ? `Your messages (${unread} new)` : "Your messages"}
      </MenuItem>
    </Menu>
  );
}
