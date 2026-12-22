import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";

import { JsonLd } from "@/components/site/json-ld";
import { Check } from "lucide-react";

import { CompareFocus } from "@/components/site/pages/compare-focus";
import { type CompareRow, compareRows, type PlanCard, planCards } from "@/lib/site/plan-cards";
import type { PriceSettings } from "@/lib/billing/price";
import type { PublicPlan } from "@/lib/plans/service";
import { pricingPlans } from "@/lib/site/pricing";
import { faqLd, softwareLd } from "@/lib/site/seo";

export const metadata: Metadata = {
  alternates: { canonical: "/pricing" },
  title: "Pricing",
  description:
    "Fowlex plans, monthly or yearly, with a free trial. Prices before VAT, every plan with the daily log, stock, sales and invoices.",
};

/**
 * Prices as the console has them (9.3): the public plans, priced by priceOf as checkout charges
 * them, monthly or yearly. The switch is two radio buttons and CSS, so it works with no script.
 */
export default function PricingPage({ searchParams }: PageProps<"/site/pricing">) {
  return (
    <>
      <section className="s-page s-pricing-head">
        <div className="s-wrap">
          <h1>One clear price. Every record.</h1>
          <p className="s-intro">
            Monthly or yearly. Try it with your own birds before you pay, change plan as the farm grows, and leave
            whenever you like with everything you recorded.
          </p>
        </div>
      </section>
      <Suspense fallback={<PlansLoading />}>
        <Plans searchParams={searchParams} />
      </Suspense>
    </>
  );
}

export async function Plans({ searchParams }: Pick<PageProps<"/site/pricing">, "searchParams">) {
  await connection();
  const [{ interval }, { plans, vat }] = await Promise.all([searchParams, pricingPlans()]);
  const cards = planCards(plans, vat);
  if (!cards.length) return <NoPlans />;
  const yearly = interval === "yearly";
  const saving = cards.find((c) => c.yearlySaving)?.yearlySaving;
  return (
    <>
      <section className="s-pricing" aria-label="Plans">
        <div className="s-wrap">
          <fieldset className="s-switch">
            <legend className="sr-only">How often to pay</legend>
            <input type="radio" name="interval" id="pay-monthly" value="monthly" defaultChecked={!yearly} />
            <label htmlFor="pay-monthly">Monthly</label>
            <input type="radio" name="interval" id="pay-yearly" value="yearly" defaultChecked={yearly} />
            <label htmlFor="pay-yearly">Yearly{saving && <span className="s-switch-note">{saving}</span>}</label>
          </fieldset>
          <ul className="s-plans" data-count={cards.length}>
            {cards.map((card) => (
              <Plan key={card.key} card={card} />
            ))}
          </ul>
          <p className="s-plans-note">
            {vat.vatOn && vat.vatRate > 0
              ? `Prices are before VAT. VAT at ${vat.vatRate}% is added at checkout, and every payment comes with a VAT invoice.`
              : "Prices are what you pay: there's no VAT to add."}{" "}
            Paystack&apos;s fee is shown before you pay by card or transfer.
          </p>
        </div>
      </section>
      <Promises />
      <Value cheapest={cards[0]} />
      <Compare plans={plans} vat={vat} />
      <ManyFarms />
      <JsonLd data={softwareLd(plans)} />
      <JsonLd data={faqLd(faqItems(vat))} />
      <Faq vat={vat} />
    </>
  );
}

function Plan({ card }: { card: PlanCard }) {
  return (
    <li className="s-plan" data-recommended={card.recommended || undefined}>
      <div className="s-plan-top">
        <h2>{card.name}</h2>
        {card.recommended && <span className="s-plan-tag">Recommended</span>}
      </div>
      <p className="s-plan-desc">
        {card.audience && <strong className="s-plan-for">{card.audience} </strong>}
        {card.description}
      </p>
      {(["monthly", "yearly"] as const).map((interval) => {
        const price = card.prices[interval];
        return (
          <div key={interval} className={`s-when-${interval}`}>
            <p className="s-price">
              <span className="s-price-amount">{price.amount}</span>
              <span className="s-price-per">
                {price.per}
                {price.vat && " + VAT"}
              </span>
            </p>
            <p className="s-price-total">
              {price.vat ? `${price.total} ${price.per} with VAT` : " "}
              {interval === "yearly" && card.yearlySaving && <strong> {card.yearlySaving}</strong>}
            </p>
            <a className="s-btn s-btn-go s-plan-go" href={price.href}>
              {price.action}
            </a>
          </div>
        );
      })}
      {card.trial && <p className="s-plan-trial">{card.trial}</p>}
      <ul className="s-plan-lines">
        <li className="s-when-monthly">{card.farms.monthly}</li>
        <li className="s-when-yearly">{card.farms.yearly}</li>
        {card.limits.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {card.adds.length > 0 && (
        <>
          <p className="s-plan-adds-title">{card.below ? `Everything in ${card.below}, plus` : "Also includes"}</p>
          <ul className="s-plan-lines s-plan-adds">
            {card.adds.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </>
      )}
    </li>
  );
}

/** What makes trying it safe, in plain promises. */
function Promises() {
  const items = [
    {
      title: "Try it with your own birds",
      body: "Start free and log real batches. You see what it does on your farm before you pay anything.",
    },
    {
      title: "Leave whenever you like",
      body: "Cancel in Settings, Billing: no calls, no forms. Your plan runs to the end of what you paid for.",
    },
    {
      title: "Your records stay yours",
      body: "Export everything any time, even after you stop paying. We keep it a year in case you come back.",
    },
    {
      title: "We set it up with you",
      body: "Book a free walkthrough and we'll set up your first farm with you on a call.",
    },
  ];
  return (
    <section className="s-section s-promises" aria-labelledby="promises-title">
      <div className="s-wrap">
        <h2 className="s-h2" id="promises-title">
          Try it before you trust it
        </h2>
        <ul className="s-points">
          {items.map((i) => (
            <li key={i.title}>
              <h3>{i.title}</h3>
              <p>{i.body}</p>
            </li>
          ))}
        </ul>
        <p className="s-faq-more">
          <Link href="/contact#enquiry">Book a free walkthrough</Link>
        </p>
      </div>
    </section>
  );
}

/** A 25 kg bag of broiler feed in December 2024 (Nairametrics, 9 February 2025), in kobo. */
const FEED_BAG_KOBO = 2_780_000;

/** What not knowing costs: a farm's real losses, beside the price of knowing. */
function Value({ cheapest }: { cheapest: PlanCard }) {
  const cheaper = cheapest.prices.monthly.totalKobo < FEED_BAG_KOBO;
  return (
    <section className="s-section s-earth" aria-labelledby="value-title">
      <div className="s-wrap s-split">
        <div>
          <h2 className="s-h2" id="value-title">
            What does not knowing cost?
          </h2>
          <p className="s-intro">
            Feed is most of what a batch costs. One bag that leaves the store unrecorded, one buyer who never pays, one
            batch sold below its cost: any of them costs more than a month of knowing.
          </p>
        </div>
        <ol className="s-chain">
          <li>
            ₦27,800 for one bag of feed.
            <span>
              A 25 kg bag of broiler feed in December 2024, as reported by{" "}
              <a href="https://nairametrics.com/2025/02/09/nigerian-poultry-farmers-struggle-to-make-profit-as-rising-cost-of-feed-threatens-livelihood/">
                Nairametrics
              </a>
              .
            </span>
          </li>
          {cheaper && (
            <li>
              {cheapest.prices.monthly.total} for a month of {cheapest.name}.
              <span>With VAT. The store, the sales, the money and every batch&apos;s profit, recorded.</span>
            </li>
          )}
          <li>
            Know your true cost per bird.
            <span>So you set your price with confidence, and never sell a batch at a loss without knowing it.</span>
          </li>
        </ol>
      </div>
    </section>
  );
}

/** Every plan side by side, from the plans themselves. */
function Compare({ plans, vat }: { plans: PublicPlan[]; vat: PriceSettings }) {
  const { plans: head, limits, features } = compareRows(plans, vat);
  const cell = (v: string | boolean, plan: string) =>
    v === true ? (
      <Check aria-label={`In ${plan}`} className="s-yes" />
    ) : v === false ? (
      <span aria-label={`Not in ${plan}`} className="s-no">
        –
      </span>
    ) : (
      v
    );
  const body = (rows: CompareRow[]) =>
    rows.map((r) => (
      <tr key={r.label}>
        <th scope="row">{r.label}</th>
        {r.values.map((v, i) => (
          <td key={head[i].key} data-changed={i > 0 && v !== r.values[i - 1] ? "" : undefined}>
            {cell(v, head[i].name)}
          </td>
        ))}
      </tr>
    ));
  return (
    <section className="s-section" aria-labelledby="compare-title">
      <div className="s-wrap">
        <h2 className="s-h2" id="compare-title">
          Every plan, side by side
        </h2>
        <p className="s-intro">Point at a plan to see what it adds over the one before.</p>
        <CompareFocus>
          <table className="s-compare">
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">What it includes</span>
                </th>
                {head.map((p) => (
                  <th scope="col" key={p.key}>
                    {p.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="s-compare-group">
                <th colSpan={head.length + 1}>Room to grow</th>
              </tr>
              {body(limits)}
              <tr className="s-compare-group">
                <th colSpan={head.length + 1}>What it does</th>
              </tr>
              {body(features)}
            </tbody>
          </table>
        </CompareFocus>
      </div>
    </section>
  );
}

/** A deal for the whole business, for those who've outgrown a plan. */
function ManyFarms() {
  return (
    <section className="s-section s-close" aria-labelledby="deal-title">
      <div className="s-wrap s-close-grid">
        <div>
          <h2 className="s-h2" id="deal-title">
            Running many farms?
          </h2>
          <p className="s-intro">
            We&apos;ll agree one price for your whole business, set up every farm with you, and help your managers
            start.
          </p>
        </div>
        <div className="s-actions">
          <Link className="s-btn s-btn-go" href="/contact#enquiry">
            Talk to us about a deal
          </Link>
        </div>
      </div>
    </section>
  );
}

/** While the plans load: the same room, so nothing jumps. */
function PlansLoading() {
  return (
    <section className="s-pricing" aria-busy>
      <div className="s-wrap">
        <div className="s-switch s-held" />
        <ul className="s-plans" data-count={3}>
          {[0, 1, 2].map((i) => (
            <li key={i} className="s-plan s-held" />
          ))}
        </ul>
      </div>
    </section>
  );
}

function NoPlans() {
  return (
    <section className="s-pricing">
      <div className="s-wrap">
        <p className="s-intro">
          Prices are being set. <Link href="/contact">Talk to us</Link> and we&apos;ll get your farm started.
        </p>
      </div>
    </section>
  );
}

/** What people ask before they pay, answered from how billing really works (and VAT as charged). */
export function faqItems(vat: { vatOn: boolean; vatRate: number }) {
  return [
    {
      q: "How does the free trial work?",
      a: "Plans with a trial are free for its days, with every feature of the plan. Some ask for a card first: we check it with ₦50 and give it back. We remind you 7, 3 and 1 days before it ends; then the card you saved is charged, or your records wait, read-only, until you pay.",
    },
    {
      q: "Is VAT included?",
      a:
        vat.vatOn && vat.vatRate > 0
          ? `Prices are shown before VAT. VAT at ${vat.vatRate}% is added at checkout, and each payment comes with a numbered VAT invoice from Fowlex Farms Ltd, booked in your expenses for you.`
          : "There's no VAT to add today. Each payment comes with an invoice from Fowlex Farms Ltd, booked in your expenses for you.",
    },
    {
      q: "Can I change plan later?",
      a: "Yes, from Settings → Billing. Moving up starts at once, and you pay only the difference for the days left. Moving down starts at your next renewal.",
    },
    {
      q: "What if I run more farms than a plan includes?",
      a: "Plans that sell extra farms show the price of each one more. Add or remove farms from Settings → Billing whenever you need to.",
    },
    {
      q: "How do my customers pay me?",
      a: "On plans with online payments, by card or bank transfer through Paystack, into your Fowlex wallet, with every charge shown first. Otherwise they pay into your own bank account and you record it in a tap.",
    },
    {
      q: "Can you help me move my records from a notebook or Excel?",
      a: "Yes: book a free walkthrough and we'll set up your farm with you on a call, starting from the batches in your houses today, your stock and your prices. There's no file import yet; most farms find starting from today the cleanest.",
    },
    {
      q: "Is my money safe in the wallet?",
      a: "Customers pay through Paystack, and every payment in your wallet is on its statement. It leaves only for your own bank account, with your PIN and a code each time, and owners are told of every withdrawal.",
    },
    {
      q: "What happens if I stop paying?",
      a: "Your business becomes read-only: you can still see and export everything, but not add or change records, until you pay. Nothing is deleted for a year.",
    },
  ];
}

function Faq({ vat }: { vat: { vatOn: boolean; vatRate: number } }) {
  const items = faqItems(vat);
  return (
    <section className="s-section s-faq" aria-labelledby="faq-title">
      <div className="s-wrap s-split">
        <h2 className="s-h2" id="faq-title">
          Questions farmers ask
        </h2>
        <div>
          {items.map((item) => (
            <details key={item.q} className="s-faq-item">
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
          <p className="s-faq-more">
            Something else? <Link href="/contact">Talk to us</Link>.
          </p>
        </div>
      </div>
    </section>
  );
}
