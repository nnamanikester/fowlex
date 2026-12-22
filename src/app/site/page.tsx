import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowRight, BadgeCheck, Banknote, ShieldCheck, Smartphone } from "lucide-react";

import { JobIcon } from "@/components/site/job-icon";
import { type DayHour, DayHourCard, DaySky } from "@/components/site/home/day-art";
import { DayMotion } from "@/components/site/home/day-motion";
import { FarmArt } from "@/components/site/home/farm-art";
import { FarmMotion } from "@/components/site/home/farm-motion";
import { TeaserMotion } from "@/components/site/home/teaser-motion";
import { ChainArt } from "@/components/site/home/chain-art";
import { ChainMotion, MoneyMotion } from "@/components/site/home/flow-motion";
import { MoneyArt } from "@/components/site/home/money-art";
import { PainCard } from "@/components/site/home/pains";
import { TourArt } from "@/components/site/home/tour-art";
import { TourMotion } from "@/components/site/home/tour-motion";
import { HeroArt } from "@/components/site/hero/hero-art";
import { HeroMotion } from "@/components/site/hero/hero-motion";
import { JsonLd } from "@/components/site/json-ld";
import { jobBySlug } from "@/lib/site/jobs";
import { signUpUrl } from "@/lib/site/links";
import { INTERVALS, planCards } from "@/lib/site/plan-cards";
import { pricingPlans } from "@/lib/site/pricing";
import { softwareLd } from "@/lib/site/seo";

/** The hero section the story scrolls over (src/components/site/hero). */
const HERO_ID = "hero";

export const metadata: Metadata = { alternates: { canonical: "/" } };

/** A day on a farm with Fowlex, in the order it happens: whose hour it is, and their part on their phone. */
export const DAY: DayHour[] = [
  {
    hour: "6:30",
    title: "Log the morning",
    body: "Deaths, sick birds and bags of feed, one question a screen. Made for the farm hand in the house.",
    who: { name: "Musa", role: "farm hand" },
    label: "Musa's phone: the daily log, how many birds died today, 3",
    screen: "log",
  },
  {
    hour: "11:00",
    title: "Know what's in the store",
    body: "Feed and vaccines go down as they're used, with a warning before anything runs out.",
    who: { name: "Ada", role: "manager" },
    label: "Ada's phone: the store, 168 bags of finisher feed, 14 days left",
    screen: "store",
  },
  {
    hour: "15:00",
    title: "Sell 20 birds",
    body: "Birds, price and how they pay. The flock and the invoice update in the same tap.",
    who: { name: "Bisi", role: "sales" },
    label: "Bisi's phone: Sell now, 20 birds at ₦8,000, ₦160,000 in cash",
    screen: "sell",
  },
  {
    hour: "20:00",
    title: "See where the money went",
    body: "Income, costs and what needs you tomorrow, for one farm or the whole business.",
    who: { name: "You", role: "the owner" },
    label: "Your phone: the overview, live birds and this month's income",
    screen: "overview",
  },
];

/** The jobs the home page's tour shows, in order. */
const TOUR = ["broilers", "stock-feed", "sales-invoices", "payments-wallet", "reports", "staff-payroll"]
  .map(jobBySlug)
  .filter((j) => j !== null);

/** What goes wrong on a farm without its numbers, in the farmer's words, and what Fowlex changes. */
export const PAINS = [
  {
    pain: "The feed ran out on Sunday and nobody told me.",
    fix: "The store counts itself down as the farm hands log, and warns you before anything runs short.",
  },
  {
    pain: "The count is off by twenty birds, and nobody knows why.",
    fix: "Every death, cull and sale is logged by the person who saw it, so the flock has to add up.",
  },
  {
    pain: "Feed and eggs went out below my price.",
    fix: "Your price list fills in every sale, and every sale, bag and tray that leaves the store is on record.",
  },
  {
    pain: "A buyer still owes me from two batches ago.",
    fix: "Every invoice carries its due date, reminders go out, and you see who owes what at a glance.",
  },
  {
    pain: "The batch is sold. Did it make money?",
    fix: "Each batch's profit, with its chicks, feed and drugs and its fair share of the wages and diesel.",
  },
  {
    pain: "I only trust the numbers when I'm standing on the farm.",
    fix: "The whole farm on your phone, wherever you are, with each person seeing only their part.",
  },
] as const;

const CHAIN = [
  { what: "You sell 200 birds to a restaurant.", then: "" },
  { what: "The flock goes down by 200.", then: "Its numbers, its feed per bird and its profit move with it." },
  { what: "The invoice is made and sent.", then: "By email, with a link to pay, in your business's name." },
  {
    what: "The payment lands in your wallet.",
    then: "Every charge shown first, and any you carry booked as an expense.",
  },
  { what: "This month's profit is up to date.", then: "On the overview, the reports and the forecast." },
] as const;

const FARMS = [
  {
    slug: "broilers",
    title: "Broiler farms",
    body: "Batches from day-old chicks to sale, every six weeks, with the cost of each bird.",
  },
  {
    slug: "layers",
    title: "Layer farms",
    body: "Eggs collected each day, stock in trays and crates, and production you can trust.",
  },
  {
    slug: "hatchery",
    title: "Hatcheries",
    body: "Breeder flocks, incubators, candling and hatch day, straight into new batches.",
  },
  {
    slug: "reports",
    title: "Many farms",
    body: "Each farm on its own and the whole business together, with shared costs split fairly.",
  },
] as const;

/** fowlex.com's home: the product first, then every job, a day on the farm, money, and the prices. */
export default function SiteHome() {
  return (
    <>
      <section className="s-home-hero s-hero-story" id={HERO_ID} aria-labelledby="hero-title">
        <div className="s-hero-sticky">
          <div className="s-wrap s-home-hero-grid">
            <div className="s-hero-copy">
              <h1 id="hero-title">Know where every bird, bag and payment went.</h1>
              <p className="s-hero-lede">
                Fowlex is the record book your poultry farm keeps by itself. Farm hands log the day on their phones; you
                see the birds, the feed, the sales and the money as it happens, from wherever you are.
              </p>
              <div className="s-actions">
                <a className="s-btn s-btn-go" href={signUpUrl()}>
                  Start free
                </a>
                <Link className="s-btn s-btn-quiet" href="/features">
                  See what it does
                </Link>
              </div>
            </div>
            <HeroMotion>
              <HeroArt />
            </HeroMotion>
          </div>
        </div>
      </section>

      <section className="s-facts-strip" aria-label="What every farm gets">
        <ul className="s-wrap">
          <li>
            <Banknote aria-hidden />
            <span>
              <strong>Invoices in your name</strong> With your logo, emailed to the customer in one tap
            </span>
          </li>
          <li>
            <BadgeCheck aria-hidden />
            <span>
              <strong>Payments by Paystack</strong> Card and bank transfer, charges shown first
            </span>
          </li>
          <li>
            <ShieldCheck aria-hidden />
            <span>
              <strong>Two-step sign-in</strong> Owners and accounts staff, by passkey or app
            </span>
          </li>
          <li>
            <Smartphone aria-hidden />
            <span>
              <strong>Any phone</strong> On the home screen like an app, even on a poor network
            </span>
          </li>
        </ul>
      </section>

      <section className="s-section s-pains" aria-labelledby="pains-title">
        <div className="s-wrap">
          <h2 className="s-h2" id="pains-title">
            You know what you spent. Do you know what you made?
          </h2>
          <p className="s-intro">
            Most farms run on an exercise book, a WhatsApp group and the owner&apos;s memory. It works, until the day it
            doesn&apos;t.
          </p>
          <ul className="s-pain-list">
            {PAINS.map((p) => (
              <PainCard key={p.pain} pain={p.pain} fix={p.fix} />
            ))}
          </ul>
        </div>
      </section>

      <section className="s-section s-tour" id="tour" aria-labelledby="tour-title">
        <div className="s-wrap">
          <h2 className="s-h2" id="tour-title">
            Everything the farm does, in one place
          </h2>
          <p className="s-intro">
            Each part works on its own and records into the others, so the numbers always agree.
          </p>
          <TourMotion>
            <div className="s-tab-list" role="radiogroup" aria-label="Choose a part of Fowlex">
              {TOUR.map((job, i) => (
                <label key={job.slug} className="s-tab">
                  <input type="radio" name="tour" value={job.slug} defaultChecked={i === 0} />
                  <JobIcon slug={job.slug} />
                  <span>{job.name}</span>
                </label>
              ))}
            </div>
            {TOUR.map((job) => (
              <div key={job.slug} className="s-tab-panel" data-tab={job.slug}>
                <div className="s-tab-text">
                  <h3>{job.headline}</h3>
                  <ul>
                    {job.points.slice(0, 3).map((p) => (
                      <li key={p.title}>
                        <strong>{p.title}.</strong> {p.body}
                      </li>
                    ))}
                  </ul>
                  <Link href={`/features/${job.slug}`} className="s-mega-link">
                    More about {job.name.toLowerCase()} <ArrowRight aria-hidden className="size-4" />
                  </Link>
                </div>
                <TourArt slug={job.slug} />
              </div>
            ))}
          </TourMotion>
        </div>
      </section>

      <section className="s-section s-day-band" id="day" aria-labelledby="day-title">
        <div className="s-wrap">
          <h2 className="s-h2" id="day-title">
            A day on the farm, kept for you
          </h2>
          <p className="s-intro">
            The farm hand logs from the house, the manager watches the store and you see the money: each on their own
            phone, each seeing only what their job needs.
          </p>
          <DayMotion>
            <DaySky />
            <ol className="s-day4">
              {DAY.map((moment) => (
                <DayHourCard key={moment.hour} moment={moment} />
              ))}
            </ol>
          </DayMotion>
        </div>
      </section>

      <section className="s-section s-earth" aria-labelledby="chain-title">
        <div className="s-wrap s-split">
          <div>
            <h2 className="s-h2" id="chain-title">
              Do it once. Fowlex records the rest.
            </h2>
            <p className="s-intro">No copying a sale into a book, then a spreadsheet, then a bank app.</p>
          </div>
          <ChainMotion>
            <ChainArt steps={CHAIN} />
          </ChainMotion>
        </div>
      </section>

      <section className="s-section" aria-labelledby="farms-title">
        <div className="s-wrap">
          <h2 className="s-h2" id="farms-title">
            Made for the farm you run
          </h2>
          <ul className="s-job-cards s-job-cards-all">
            {FARMS.map((f) => (
              <li key={f.title}>
                <FarmMotion>
                  <Link href={`/features/${f.slug}`} className="s-job-card s-farm-card">
                    <FarmArt slug={f.slug} />
                    <strong>{f.title}</strong>
                    <span>{f.body}</span>
                    <span className="s-job-card-go">
                      See how <ArrowRight aria-hidden className="size-4" />
                    </span>
                  </Link>
                </FarmMotion>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="s-section s-money" aria-labelledby="money-title">
        <div className="s-wrap s-money-grid">
          <div>
            <h2 className="s-h2" id="money-title">
              Your money, kept carefully
            </h2>
            <ul className="s-ticks">
              <li>Customers pay by card or transfer through Paystack, into your Fowlex wallet.</li>
              <li>Pay suppliers and the month&apos;s wages from it, with every charge shown before you confirm.</li>
              <li>Withdraw only to your own bank account, with a PIN and a code each time.</li>
              <li>Each business sees only its own records, and every payment in the wallet is on its statement.</li>
            </ul>
            <Link href="/security" className="s-mega-link">
              How we keep it safe <ArrowRight aria-hidden className="size-4" />
            </Link>
          </div>
          <MoneyMotion>
            <MoneyArt />
          </MoneyMotion>
        </div>
      </section>

      <Suspense fallback={null}>
        <PlansTeaser />
      </Suspense>

      <section className="s-section s-close" aria-labelledby="close-title">
        <div className="s-wrap s-close-grid">
          <div>
            <h2 className="s-h2" id="close-title">
              Your farm is your livelihood. Run it on numbers you can trust.
            </h2>
            <p className="s-intro">
              Try it free with your own batches, with us beside you to set it up. Everything you record stays yours.
            </p>
          </div>
          <div className="s-actions">
            <a className="s-btn s-btn-go" href={signUpUrl()}>
              Start free
            </a>
            <Link className="s-btn s-btn-quiet" href="/contact">
              Talk to us
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

/** The plans in brief, from the console: name, a month's price and what it's for, then the full page. */
export async function PlansTeaser() {
  await connection();
  const { plans, vat } = await pricingPlans();
  const cards = planCards(plans, vat);
  if (!cards.length) return null;
  const saving = cards.find((c) => c.yearlySaving)?.yearlySaving;
  return (
    <section className="s-section s-teaser" aria-labelledby="plans-title">
      <JsonLd data={softwareLd(plans)} />
      <div className="s-wrap">
        <div className="s-teaser-head">
          <h2 className="s-h2" id="plans-title">
            One price, from one farm to many
          </h2>
          <Link href="/pricing" className="s-mega-link">
            Compare plans <ArrowRight aria-hidden className="size-4" />
          </Link>
        </div>
        <TeaserMotion>
          <fieldset className="s-switch s-teaser-switch">
            <legend className="sr-only">How often to pay</legend>
            <input type="radio" name="teaser-interval" id="teaser-monthly" value="monthly" defaultChecked />
            <label htmlFor="teaser-monthly">Monthly</label>
            <input type="radio" name="teaser-interval" id="teaser-yearly" value="yearly" />
            <label htmlFor="teaser-yearly">Yearly{saving && <span className="s-switch-note">{saving}</span>}</label>
          </fieldset>
          <ul className="s-teaser-plans">
            {cards.map((c) => (
              <li key={c.key} data-recommended={c.recommended || undefined}>
                <strong>
                  {c.name}
                  {c.recommended && <span className="s-plan-tag">Recommended</span>}
                </strong>
                {INTERVALS.map((interval) => (
                  <span key={interval} className={`s-when-${interval} s-teaser-when`}>
                    <span className="s-teaser-price" data-price>
                      {c.prices[interval].amount}
                      <small> {c.prices[interval].per}</small>
                    </span>
                    <span>{c.description}</span>
                    <a href={c.prices[interval].href} className="s-mega-link">
                      {c.prices[interval].action} <ArrowRight aria-hidden className="size-4" />
                    </a>
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </TeaserMotion>
        <p className="s-plans-note">
          {vat.vatOn && vat.vatRate > 0 ? `Before VAT at ${vat.vatRate}%. ` : ""}Monthly or yearly, and yearly costs
          less.
        </p>
      </div>
    </section>
  );
}
