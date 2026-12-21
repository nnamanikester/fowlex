import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowRight, BookOpen, Clock, Handshake, Mail, MessageCircle, Phone, Sprout } from "lucide-react";

import { EnquiryForm } from "@/components/site/enquiry-form";
import { supportContacts } from "@/lib/help/support";
import { COMPANY, phoneForPeople, whatsappLink } from "@/lib/site/company";
import { appUrl } from "@/lib/site/links";

export const metadata: Metadata = {
  alternates: { canonical: "/contact" },
  title: "Contact sales and support",
  description:
    "Book a free walkthrough of Fowlex, ask a question, or get help. People who farm reply the same working day, Monday to Saturday, 8am to 6pm Lagos time.",
};

/** When Fowlex answers: the promise the contact page makes, and keeps. */
export const HOURS = "Monday to Saturday, 8am to 6pm, Lagos time";

/**
 * Contact (enterprise-level): a clear promise of when we reply, three doors by need, what happens
 * next, the walkthrough form, and every direct line.
 */
export default function ContactPage() {
  return (
    <>
      <section className="s-contact-hero">
        <div className="s-wrap">
          <h1>Talk to the people who build Fowlex</h1>
          <p className="s-hero-lede">
            We farm too, so you won&apos;t have to explain what a batch is. Ask us anything, or let us show you Fowlex
            on your own farm&apos;s numbers.
          </p>
          <p className="s-promise">
            <Clock aria-hidden />
            <span>
              <strong>We reply the same working day.</strong> {HOURS}.
            </span>
          </p>
        </div>
      </section>

      <section className="s-section s-doors-band" aria-label="How we can help">
        <div className="s-wrap">
          <ul className="s-doors">
            <li>
              <Sprout aria-hidden />
              <h2>Thinking of using Fowlex?</h2>
              <p>
                Book a free walkthrough. We&apos;ll show you Fowlex on a call, answer your questions, and set up your
                first farm with you: houses, batches, stock and prices.
              </p>
              <a href="#enquiry" className="s-mega-link">
                Book a walkthrough <ArrowRight aria-hidden className="size-4" />
              </a>
            </li>
            <li>
              <BookOpen aria-hidden />
              <h2>Already using Fowlex?</h2>
              <p>
                Open Help inside the app for short guides on every screen, or send us a message from there: it comes
                with your farm&apos;s details, so we can help faster.
              </p>
              <a href={appUrl("/help")} className="s-mega-link">
                Open Help in the app <ArrowRight aria-hidden className="size-4" />
              </a>
            </li>
            <li>
              <Handshake aria-hidden />
              <h2>Partners and press</h2>
              <p>
                Feed mills, hatcheries, vets, banks, associations and journalists: tell us what you have in mind and the
                right person will reply.
              </p>
              <a href="#enquiry" className="s-mega-link">
                Write to us <ArrowRight aria-hidden className="size-4" />
              </a>
            </li>
          </ul>
        </div>
      </section>

      <section className="s-section" id="enquiry" aria-labelledby="enquiry-title">
        <div className="s-wrap s-contact-grid">
          <div>
            <h2 className="s-h2" id="enquiry-title">
              Tell us about your farm
            </h2>
            <p className="s-intro">A few details, and we take it from there.</p>
            <ol className="s-next">
              <li>
                <strong>You send this.</strong> It takes a minute.
              </li>
              <li>
                <strong>We call or WhatsApp you</strong> the same working day, at a time that suits the farm.
              </li>
              <li>
                <strong>We set up your first farm together,</strong> with your own houses, batches and prices, so you
                start on real numbers.
              </li>
            </ol>
            <Suspense fallback={<Lines />}>
              <DirectLines />
            </Suspense>
          </div>
          <div className="s-form-card">
            <EnquiryForm />
          </div>
        </div>
      </section>
    </>
  );
}

/** Every direct line: WhatsApp and email as set in the console, the phone always, and who we are. */
export async function DirectLines() {
  await connection();
  const { whatsapp, email } = await supportContacts();
  return <Lines whatsapp={whatsapp} email={email} />;
}

function Lines({ whatsapp = "", email = "" }: { whatsapp?: string; email?: string }) {
  return (
    <div className="s-lines">
      <h3>Or reach us directly</h3>
      <ul>
        {whatsapp && (
          <li>
            <MessageCircle aria-hidden />
            <a href={whatsappLink(whatsapp, "Hello Fowlex, I have a question.")} rel="noopener noreferrer">
              WhatsApp {phoneForPeople(whatsapp)}
            </a>
          </li>
        )}
        <li>
          <Phone aria-hidden />
          <a href={`tel:${COMPANY.phone}`}>Call {phoneForPeople(COMPANY.phone)}</a>
        </li>
        {email && (
          <li>
            <Mail aria-hidden />
            <a href={`mailto:${email}`}>{email}</a>
          </li>
        )}
      </ul>
      <p>
        {COMPANY.name}, RC {COMPANY.rcNumber}. {HOURS}. See how we look after{" "}
        <Link href="/security">your money and records</Link>.
      </p>
    </div>
  );
}
