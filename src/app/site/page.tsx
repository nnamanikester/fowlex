import Image from "next/image";
import Link from "next/link";

import { signUpUrl } from "@/lib/site/links";

/** A day on a farm with Fowlex, in the order it happens, each hour with the real screen. */
export const DAY = [
  {
    hour: "6:30",
    scene: "/marketing/farm-dawn.webp",
    title: "Log the morning",
    body: "Deaths, sick birds and bags of feed, one question a screen. Made for the farm hand in the house, not for an accountant.",
    shot: "/help/shots/simple-log.webp",
    alt: "The daily log asking which batch, with two batches to choose from",
  },
  {
    hour: "11:00",
    scene: "/marketing/farm-noon.webp",
    title: "Know what's in the store",
    body: "Feed, drugs and vaccines go down as they're used. Fowlex tells you what's running low before it runs out.",
    shot: "/help/shots/inventory.webp",
    alt: "The store's stock list, with what's running low marked",
  },
  {
    hour: "15:00",
    scene: "/marketing/farm-golden-mood.webp",
    title: "Sell 200 birds",
    body: "Birds, price and how they pay: cash, transfer or later. The birds leave the flock and the invoice is made in the same tap.",
    shot: "/help/shots/sell-now.webp",
    alt: "Sell now: the number of birds, the price per bird and how the buyer pays",
  },
  {
    hour: "20:00",
    scene: "/marketing/farm-night.webp",
    title: "See where the money went",
    body: "What came in, what went out and what needs you tomorrow, for one farm or the whole business.",
    shot: "/help/shots/overview.webp",
    alt: "The overview, listing the batches that need attention",
  },
] as const;

/** What one sale records, without anyone typing it twice. */
const CHAIN = [
  { what: "You sell 200 birds to a restaurant.", then: "" },
  { what: "The flock goes down by 200.", then: "Its numbers, its feed per bird and its profit move with it." },
  { what: "The invoice is made and sent.", then: "By email, with a link to pay, in your business's name." },
  { what: "The payment lands in your wallet.", then: "Paystack's charge shown first, then booked as your expense." },
  { what: "This month's profit is up to date.", then: "On the overview, the reports and the forecast." },
] as const;

/** fowlex.com's home: the farm at golden hour, a day on it with Fowlex, and the way in. */
export default function SiteHome() {
  return (
    <>
      <section className="s-hero" aria-labelledby="hero-title">
        <div className="s-wrap s-hero-copy">
          <h1 id="hero-title">Every bird, bag and naira, counted.</h1>
          <p className="s-hero-lede">
            Fowlex is where a poultry business keeps its day: deaths and feed in the morning, sales in the afternoon,
            the money at night. On any phone, in naira.
          </p>
          <div className="s-actions">
            <a className="s-btn s-btn-go" href={signUpUrl()}>
              Start free
            </a>
            <Link className="s-btn s-btn-quiet" href="/pricing">
              See prices
            </Link>
          </div>
        </div>
        <Image
          className="s-hero-img"
          src="/marketing/farm-golden-1440.webp"
          alt="Two poultry houses with red feeders on laterite earth, at golden hour"
          width={1440}
          height={900}
          sizes="100vw"
          quality={60}
          preload
          loading="eager"
          fetchPriority="high"
        />
      </section>

      <section className="s-section" id="day" aria-labelledby="day-title">
        <div className="s-wrap">
          <h2 className="s-h2" id="day-title">
            A day on the farm, kept for you
          </h2>
          <p className="s-intro">
            The farm hand logs from the house, the manager watches the store, and you see the money. Each on their own
            phone, each seeing only what their job needs.
          </p>
          <ol className="s-day">
            {DAY.map((moment) => (
              <li key={moment.hour} className="s-moment">
                <div className="s-scene">
                  <Image
                    className="s-scene-img"
                    src={moment.scene}
                    alt=""
                    fill
                    sizes="(min-width: 52rem) 50vw, 100vw"
                  />
                  <div className="s-phone">
                    <Image src={moment.shot} alt={moment.alt} width={585} height={1266} sizes="14rem" />
                  </div>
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

      <section className="s-section" aria-labelledby="here-title">
        <div className="s-wrap">
          <h2 className="s-h2" id="here-title">
            Made on a Nigerian farm
          </h2>
          <p className="s-intro">
            Fowlex started as the records of our own broiler farm. It still runs it, so it fits how farms here work.
          </p>
          <dl className="s-facts">
            <div>
              <dt>Naira, with VAT done for you</dt>
              <dd>Prices, invoices and reports in naira. Your subscription comes with a proper VAT invoice.</dd>
            </div>
            <div>
              <dt>Paid by card or transfer</dt>
              <dd>
                Customers pay your invoices through Paystack, and the money waits in your Fowlex wallet until you pay
                staff, suppliers or yourself.
              </dd>
            </div>
            <div>
              <dt>Any phone, even on bad network</dt>
              <dd>
                It opens in the browser and sits on the home screen like an app. Pages you&apos;ve opened still show
                when the network drops.
              </dd>
            </div>
            <div>
              <dt>Broilers, layers and the hatchery</dt>
              <dd>Batches, egg trays and crates, incubators and hatch days, on one farm or many.</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="s-section s-night" aria-labelledby="close-title">
        <Image className="s-night-img" src="/marketing/farm-night.webp" alt="" fill sizes="100vw" />
        <div className="s-wrap">
          <h2 className="s-h2" id="close-title">
            Start with one farm. Grow to many.
          </h2>
          <p className="s-intro">Try it free with your own batches, and keep everything you record.</p>
          <div className="s-actions">
            <a className="s-btn s-btn-go" href={signUpUrl()}>
              Start free
            </a>
            <Link className="s-btn s-btn-quiet" href="/pricing">
              See prices
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
