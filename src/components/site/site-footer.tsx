import Image from "next/image";
import Link from "next/link";

import { COMPANY } from "@/lib/site/company";

const COLUMNS = [
  {
    title: "Fowlex",
    links: [
      { href: "/#day", label: "Features" },
      { href: "/pricing", label: "Pricing" },
      { href: "/security", label: "Security" },
    ],
  },
  {
    title: "Company",
    links: [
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
] as const;

/** The site's foot: its pages, and who sells Fowlex, how payments are taken and how prices are given. */
export function SiteFooter() {
  return (
    <footer className="s-footer">
      <div className="s-wrap">
        <div className="s-footer-cols">
          <div>
            <Image src="/brand/fowlex-mark-color.svg" alt="" width={40} height={41} />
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
          <p>Payments by Paystack. Prices in naira, with VAT added at checkout.</p>
        </div>
      </div>
    </footer>
  );
}
