import type { Metadata } from "next";
import Link from "next/link";
import { StoryRail } from "@/components/site/pages/story-rail";

import { ProductShot } from "@/components/site/product-shot";
import { COMPANY } from "@/lib/site/company";
import { signUpUrl } from "@/lib/site/links";

export const metadata: Metadata = {
  alternates: { canonical: "/about" },
  title: "About",
  description:
    "Fowlex began on a broiler farm that needed to know where every bird, bag and payment went. Now it keeps the records for other farms too.",
};

/** What Fowlex believes, each in a line a farmer can hold us to. */
const BELIEFS = [
  {
    title: "Plain words",
    body: "If a farm hand can't use a screen without help, the screen is wrong, not the farm hand. So we write like we talk, one question at a time.",
  },
  {
    title: "Record once",
    body: "One action records everything it implies. Sell twenty birds and the flock, the invoice, the money and the profit all move. Nobody types it twice.",
  },
  {
    title: "Made for how farms really run",
    body: "Feed by the bag. Buyers who pay later. Cash, transfers and cards. A phone, not a desktop, and a network that comes and goes.",
  },
  {
    title: "Money done carefully",
    body: "Every charge shown before you confirm. Every payment in your wallet on its statement. Withdrawals only to your own bank, with a PIN and a code.",
  },
] as const;

/** What Fowlex will never do: the promises behind the beliefs. */
const NEVER = [
  "Sell your records, or anyone's in them.",
  "Hold your records hostage. Export them any time, even after you stop paying.",
  "Hide a charge. You see it before you pay it.",
  "Show a farm hand your money. Each person sees only what their job needs.",
] as const;

/** Who makes Fowlex and why: a farm's story, at length, and what it promises. */
export default function AboutPage() {
  return (
    <>
      <section className="s-about-hero">
        <div className="s-wrap s-about-grid">
          <div>
            <h1>We built the record book we couldn&apos;t find</h1>
            <p className="s-hero-lede">
              Fowlex began on our own broiler farm. We needed to know, every day and for certain, where every bird,
              every bag of feed and every payment went. Now it does that for other farms too.
            </p>
          </div>
          <ProductShot
            className="s-aside-shot"
            screen={{ src: "/marketing/app/finance.webp", alt: "Finance in Fowlex: a year's income, costs and profit" }}
            phone={{ src: "/marketing/app/phone-log.webp", alt: "The simple daily log on a phone" }}
          />
        </div>
      </section>

      <section className="s-section s-story" aria-labelledby="story-title">
        <div className="s-wrap s-story-grid">
          <h2 className="s-h2" id="story-title">
            Why we built it
          </h2>
          <StoryRail>
            <div className="s-prose s-story-text">
              <p className="s-story-lead">
                We raise broilers and sell them to restaurants and lounges. Like most farms, we always knew what we
                spent. What we couldn&apos;t see, quickly and for certain, was what each batch made.
              </p>
              <p>
                On most farms the numbers live in too many places: a notebook in the house, messages on a phone,
                receipts in a drawer, and the owner&apos;s memory. Each one is nearly right. Together they rarely add
                up. Where did the feed go? Did the count in the house match the count in the book? Who still owed us
                from the last batch, and how much?
              </p>
              <p>
                Feed is most of what a batch costs, and it kept getting dearer. In January 2024 a poultry farmers&apos;
                association said up to half of poultry farmers had closed their farms (
                <a href="https://nairametrics.com/2024/01/26/up-to-50-of-poultry-farmers-in-nigeria-have-closed-their-shops-poultry-association/">
                  Nairametrics
                </a>
                ). When margins are that thin, a bag that walks out unrecorded, a buyer who never pays or a batch sold
                below its cost is the difference between a good year and a hard one.
              </p>
              <p>
                Most farm software is made for big operations: desktops, large teams and perfect internet. Most farms
                aren&apos;t like that. So we built our own. A daily log a farm hand can fill in a minute on any phone. A
                store that counts itself down. Sales that make their own invoices. Money that lands, and leaves, where
                you can see it. Our farm runs on it.
              </p>
              <p>
                We&apos;re opening it to other farms because the problems we had aren&apos;t ours alone, and because
                every farm that knows its numbers makes better decisions: when to buy feed, what to charge, which batch
                to grow next.
              </p>
            </div>
          </StoryRail>
        </div>
      </section>

      <section className="s-section s-every" aria-labelledby="believe-title">
        <div className="s-wrap">
          <h2 className="s-h2" id="believe-title">
            What we believe
          </h2>
          <ul className="s-points">
            {BELIEFS.map((b) => (
              <li key={b.title}>
                <h3>{b.title}</h3>
                <p>{b.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="s-section" aria-labelledby="never-title">
        <div className="s-wrap s-split">
          <div>
            <h2 className="s-h2" id="never-title">
              What we&apos;ll never do
            </h2>
            <p className="s-intro">
              Your farm&apos;s records are your livelihood. These are the promises we hold ourselves to. See how we keep
              them on our <Link href="/security">security page</Link>.
            </p>
          </div>
          <ul className="s-never">
            {NEVER.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="s-section s-close" aria-labelledby="company-title">
        <div className="s-wrap s-close-grid">
          <div>
            <h2 className="s-h2" id="company-title">
              A farm, and a company you can hold to its word
            </h2>
            <p className="s-intro">
              Fowlex is made and sold by {COMPANY.name}, RC {COMPANY.rcNumber}, registered with the Corporate Affairs
              Commission.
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
