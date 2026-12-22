import { Suspense } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowRight, BadgeCheck, Banknote, ShieldCheck, Smartphone } from "lucide-react";

import { JobIcon } from "@/components/site/job-icon";
import { DaySlot } from "@/components/site/scenes/day-slot";
import { HeroSlot } from "@/components/site/scenes/hero-slot";
import { JsonLd } from "@/components/site/json-ld";
import { ProductShot } from "@/components/site/product-shot";
import { jobBySlug } from "@/lib/site/jobs";
import { signUpUrl } from "@/lib/site/links";
import { planCards } from "@/lib/site/plan-cards";
import { pricingPlans } from "@/lib/site/pricing";
import { softwareLd } from "@/lib/site/seo";
import { HERO_CHICKS, heroAt, heroNumbers } from "@/lib/site/hero-story";

/** The hero section the 3D story scrolls over (src/components/site/scenes/hero.tsx). */
const HERO_ID = "hero-story";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const shot = (name: string, alt: string) => ({ src: `/marketing/app/${name}.webp`, alt });

/**
 * One batch's numbers beside the hero: as a finished batch on day 42 (what reads with no script, or a
 * poster), counted up from the hatch as the 3D story plays (the scene writes into data-hero-stat).
 */
function HeroStats() {
  const n = heroNumbers(heroAt(1));
  const stats = [
    ["day", "Age", n.day],
    ["alive", "Birds alive", n.alive],
    ["weight", "Average weight", n.weight],
    ["feed", "Feed eaten", n.feed],
    ["mortality", "Mortality", n.mortality],
  ] as const;
  return (
    <div className="s-hero-stats" aria-label={`A batch of ${HERO_CHICKS.toLocaleString("en-NG")} broilers`}>
      <p className="s-hero-stats-title">
        A batch of {HERO_CHICKS.toLocaleString("en-NG")} broilers, as Fowlex keeps it
      </p>
      <dl>
        {stats.map(([key, label, value]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd data-hero-stat={key}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** A day on a farm with Fowlex, in the order it happens, each hour with the real screen on a phone. */
export const DAY = [
  {
    hour: "6:30",
    title: "Log the morning",
    body: "Deaths, sick birds and bags of feed, one question a screen. Made for the farm hand in the house.",
    phone: shot("phone-log", "The simple daily log asking which batch, with each batch's house, day and birds"),
  },
  {
    hour: "11:00",
    title: "Know what's in the store",
    body: "Feed and vaccines go down as they're used, with a warning before anything runs out.",
    phone: shot("phone-inventory", "The store on a phone, with feed, vaccines and what's running low"),
  },
  {
    hour: "15:00",
    title: "Sell 20 birds",
    body: "Birds, price and how they pay. The flock and the invoice update in the same tap.",
    phone: shot("phone-sell", "Sell now: 20 birds at ₦8,000 each, ₦160,000 in cash"),
  },
  {
    hour: "20:00",
    title: "See where the money went",
    body: "Income, costs and what needs you tomorrow, for one farm or the whole business.",
    phone: shot("phone-overview", "The overview on a phone: income and costs this month"),
  },
] as const;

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
              <HeroStats />
            </div>
            <HeroSlot
              poster={
                <ProductShot
                  screen={shot(
                    "overview",
                    "The overview of a poultry farm: income, costs, profit, live birds and what customers owe",
                  )}
                  phone={shot("phone-sell", "Sell now on a phone: 20 birds at ₦8,000, ₦160,000 in cash")}
                  priority
                />
              }
            />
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
              <li key={p.pain}>
                <p className="s-pain">&ldquo;{p.pain}&rdquo;</p>
                <p>{p.fix}</p>
              </li>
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
          <div className="s-tabs">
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
                <ProductShot screen={job.screen} />
              </div>
            ))}
          </div>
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
          <div className="s-day-story">
            <DaySlot />
            <ol className="s-day4">
              {DAY.map((moment) => (
                <li key={moment.hour}>
                  <div className="s-device s-device-flat">
                    <Image
                      src={moment.phone.src}
                      alt={moment.phone.alt}
                      width={720}
                      height={1558}
                      sizes="(min-width: 64rem) 15rem, 60vw"
                    />
                  </div>
                  <div className="s-hour">
                    <time>{moment.hour}</time>
                  </div>
                  <h3>{moment.title}</h3>
                  <p>{moment.body}</p>
                </li>
              ))}
            </ol>
          </div>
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
          <ol className="s-chain">
            {CHAIN.map((step) => (
              <li key={step.what}>
                {step.what}
                {step.then && <span>{step.then}</span>}
              </li>
            ))}
          </ol>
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
                <Link href={`/features/${f.slug}`} className="s-job-card">
                  <JobIcon slug={f.slug} />
                  <strong>{f.title}</strong>
                  <span>{f.body}</span>
                  <span className="s-job-card-go">
                    See how <ArrowRight aria-hidden className="size-4" />
                  </span>
                </Link>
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
          <ProductShot
            screen={shot(
              "wallet",
              "The wallet: what's in it, what's held, what can be spent, and withdrawing to the bank",
            )}
          />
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
        <ul className="s-teaser-plans">
          {cards.map((c) => (
            <li key={c.key}>
              <strong>{c.name}</strong>
              <span className="s-teaser-price">
                {c.prices.monthly.amount}
                <small> {c.prices.monthly.per}</small>
              </span>
              <span>{c.description}</span>
              <a href={c.prices.monthly.href} className="s-mega-link">
                {c.prices.monthly.action} <ArrowRight aria-hidden className="size-4" />
              </a>
            </li>
          ))}
        </ul>
        <p className="s-plans-note">
          {vat.vatOn && vat.vatRate > 0 ? `Before VAT at ${vat.vatRate}%. ` : ""}Monthly or yearly, and yearly costs
          less.
        </p>
      </div>
    </section>
  );
}
