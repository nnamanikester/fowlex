import type { Metadata } from "next";
import Link from "next/link";

import { ProductShot } from "@/components/site/product-shot";
import { COMPANY } from "@/lib/site/company";
import { signUpUrl } from "@/lib/site/links";

export const metadata: Metadata = {
  alternates: { canonical: "/about" },
  title: "About",
  description: "Fowlex was built on a Nigerian broiler farm to keep its own records, and now runs other farms too.",
};

/** Who makes Fowlex and why. */
export default function AboutPage() {
  return (
    <article className="s-page">
      <div className="s-wrap">
        <h1>Built on a farm, for farms</h1>
        <div className="s-aside">
          <div>
            <div className="s-prose">
              <p>
                Fowlex began as the records of our own broiler farm, which sells to restaurants and lounges in Nigeria.
              </p>
              <p>
                We built what a farm like ours needs: a daily log a farm hand can fill in on any phone, a store that
                counts itself down, sales that make their own invoices, and the money in one place. Our farm runs on it,
                and now other farms can too.
              </p>
              <h2>What we care about</h2>
              <ul>
                <li>
                  <strong>Plain words.</strong> If a farm hand can&apos;t use a screen without help, the screen is
                  wrong.
                </li>
                <li>
                  <strong>Record once.</strong> One action records everything it implies, so nobody types the same sale
                  twice.
                </li>
                <li>
                  <strong>Your records are yours.</strong> Export them any time, even if you stop paying.
                </li>
                <li>
                  <strong>Money done carefully.</strong> Every charge shown before you confirm, every naira in your
                  wallet accounted for. See <Link href="/security">how we keep it safe</Link>.
                </li>
              </ul>
              <h2>The company</h2>
              <p>
                Fowlex is made and sold by {COMPANY.name}, RC {COMPANY.rcNumber}, registered with the Corporate Affairs
                Commission in Nigeria. <Link href="/contact">Talk to us</Link> any time.
              </p>
            </div>
            <div className="s-actions">
              <a className="s-btn s-btn-go" href={signUpUrl()}>
                Start free
              </a>
            </div>
          </div>
          <ProductShot
            className="s-aside-shot"
            screen={{ src: "/marketing/app/finance.webp", alt: "Finance in Fowlex: a year's income, costs and profit" }}
            phone={{ src: "/marketing/app/phone-log.webp", alt: "The simple daily log on a phone" }}
          />
        </div>
      </div>
    </article>
  );
}
