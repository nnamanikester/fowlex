import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";

import { JsonLd } from "@/components/site/json-ld";
import { EVERY_PLAN, type PlanCard, planCards } from "@/lib/site/plan-cards";
import { pricingPlans } from "@/lib/site/pricing";
import { faqLd, softwareLd } from "@/lib/site/seo";

export const metadata: Metadata = {
  alternates: { canonical: "/pricing" },
  title: "Pricing",
  description:
    "Fowlex plans in naira, monthly or yearly, with a free trial. Prices before VAT, every plan with the daily log, stock, sales and invoices.",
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
          <h1>Pay for the farm you run</h1>
          <p className="s-intro">
            One price a month or a year, in naira. Start free, change plan whenever the farm grows, and keep every
            record you make.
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
      <EveryPlan />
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
      {card.description && <p className="s-plan-desc">{card.description}</p>}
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

/** The catalog's core: what no plan leaves out. */
function EveryPlan() {
  return (
    <section className="s-section s-every" aria-labelledby="every-title">
      <div className="s-wrap">
        <h2 className="s-h2" id="every-title">
          Every plan includes
        </h2>
        <dl className="s-facts">
          {EVERY_PLAN.map((f) => (
            <div key={f.key}>
              <dt>{f.label}</dt>
              <dd>{f.description}</dd>
            </div>
          ))}
        </dl>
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
