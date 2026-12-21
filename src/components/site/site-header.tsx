import Image from "next/image";
import Link from "next/link";
import { Menu } from "lucide-react";

import { appUrl, signUpUrl } from "@/lib/site/links";

/** Where the site's header leads: the jobs Fowlex does, prices, help, and the way in. */
export const SITE_NAV = [
  { href: "/#day", label: "Features" },
  { href: "/pricing", label: "Pricing" },
  { href: "/contact", label: "Help" },
] as const;

/**
 * The site's header: the logo home, the pages, Sign in and Start free. On a phone the pages and
 * Sign in fold into a menu that opens with no script (a `<details>`), so the header costs no JS.
 */
export function SiteHeader() {
  return (
    <header className="s-header">
      <div className="s-wrap s-header-row">
        <Link href="/" className="s-logo" aria-label="Fowlex home">
          <Image src="/brand/fowlex-logo-horizontal-color.svg" alt="Fowlex" width={125} height={44} preload />
        </Link>
        <nav className="s-nav" aria-label="Main">
          {SITE_NAV.map((item) => (
            <Link key={item.href} href={item.href}>
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="s-header-end">
          <a className="s-signin" href={appUrl("/auth/login")}>
            Sign in
          </a>
          <a className="s-btn s-btn-go s-btn-small" href={signUpUrl()}>
            Start free
          </a>
          <details className="s-menu">
            <summary aria-label="Menu">
              <Menu aria-hidden className="size-6" />
            </summary>
            <nav className="s-menu-panel" aria-label="Menu">
              {SITE_NAV.map((item) => (
                <Link key={item.href} href={item.href}>
                  {item.label}
                </Link>
              ))}
              <a href={appUrl("/auth/login")}>Sign in</a>
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}
