import Image from "next/image";
import Link from "next/link";

import { LiteSwitch } from "./scene/lite-switch";
import { COMPANY } from "@/lib/site/company";
import { JOBS } from "@/lib/site/jobs";

const COLUMNS = [
  {
    title: "Features",
    links: [
      ...JOBS.map((j) => ({ href: `/features/${j.slug}`, label: j.name })),
      { href: "/features", label: "All features" },
    ],
  },
  {
    title: "Fowlex",
    links: [
      { href: "/pricing", label: "Pricing" },
      { href: "/security", label: "Security" },
      { href: "/about", label: "About" },
      { href: "/contact", label: "Contact" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/terms", label: "Terms of service" },
      { href: "/privacy", label: "Privacy policy" },
    ],
  },
];

/** The site's foot: its pages, and who sells Fowlex, how payments are taken and how prices are given. */
export function SiteFooter() {
  return (
    <footer className="s-footer">
      <div className="s-wrap">
        <div className="s-footer-cols">
          <div className="s-footer-brand">
            <Image src="/brand/fowlex-logo-horizontal-color.svg" alt="Fowlex" width={125} height={44} />
            <p>Records, sales and money for poultry farms, on any phone.</p>
          </div>
          {COLUMNS.map((column) => (
            <nav key={column.title} aria-label={column.title}>
              <h2>{column.title}</h2>
              <ul>
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href}>{link.label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="s-trust">
          <p>
            {COMPANY.name}, RC {COMPANY.rcNumber}, registered with the Corporate Affairs Commission.
          </p>
          <p>Payments by Paystack. VAT added at checkout.</p>
          <LiteSwitch />
        </div>
      </div>
    </footer>
  );
}
