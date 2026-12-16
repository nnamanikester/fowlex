"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, CircleHelp, Inbox, Mail, MessageCircle, Send } from "lucide-react";

import { Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/menu";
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
          aria-label="Help"
          title="Help"
          className="focus-ring grid size-10 place-items-center rounded-xl text-fg-muted hover:bg-surface-subtle hover:text-fg"
        >
          <CircleHelp className="size-5" aria-hidden />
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
        Your messages
      </MenuItem>
    </Menu>
  );
}
