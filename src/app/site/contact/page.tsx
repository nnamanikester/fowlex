import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { supportContacts } from "@/lib/help/support";
import { COMPANY, phoneForPeople, whatsappLink } from "@/lib/site/company";
import { appUrl } from "@/lib/site/links";

export const metadata: Metadata = {
  alternates: { canonical: "/contact" },
  title: "Contact and help",
  description: "Talk to Fowlex on WhatsApp, by phone or by email. Real people who run a poultry farm.",
};

/** How to reach Fowlex: WhatsApp and email as set in the console, the phone, and help inside the app. */
export default function ContactPage() {
  return (
    <article className="s-page">
      <div className="s-wrap">
        <h1>Talk to us</h1>
        <p className="s-intro">
          Questions before you start, help setting up, or something that isn&apos;t working: ask the people who build
          Fowlex and use it on their own farm.
        </p>
        <div className="s-ways">
          <Suspense fallback={<WaysLoading />}>
            <ContactWays />
          </Suspense>
          <a className="s-way" href={appUrl("/help")}>
            <strong>Already using Fowlex?</strong>
            <span>Open Help in the app for short guides, or send us a message from there.</span>
          </a>
        </div>
      </div>
    </article>
  );
}

/** WhatsApp, the phone and email: the console's WhatsApp and email when set, the phone always. */
export async function ContactWays() {
  await connection();
  const { whatsapp, email } = await supportContacts();
  return (
    <>
      {whatsapp && (
        <a
          className="s-way"
          href={whatsappLink(whatsapp, "Hello Fowlex, I have a question.")}
          rel="noopener noreferrer"
        >
          <strong>WhatsApp</strong>
          <span>The quickest way. Send a message or a voice note.</span>
        </a>
      )}
      <Phone />
      {email && (
        <a className="s-way" href={`mailto:${email}`}>
          <strong>Email</strong>
          <span>{email}</span>
        </a>
      )}
    </>
  );
}

/** While the console's contacts load: the phone, with room kept for WhatsApp and email so nothing jumps. */
function WaysLoading() {
  return (
    <>
      <div className="s-way s-way-held" aria-hidden />
      <Phone />
      <div className="s-way s-way-held" aria-hidden />
    </>
  );
}

function Phone() {
  return (
    <a className="s-way" href={`tel:${COMPANY.phone}`}>
      <strong>Call</strong>
      <span>{phoneForPeople(COMPANY.phone)}</span>
    </a>
  );
}
