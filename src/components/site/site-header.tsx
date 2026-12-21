import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Menu } from "lucide-react";

import { MenuButton } from "./menu-button";
import { JobIcon } from "./job-icon";
import { JOBS } from "@/lib/site/jobs";
import { appUrl, signUpUrl } from "@/lib/site/links";

/** The site's pages beside the Features menu. */
export const SITE_NAV = [
  { href: "/pricing", label: "Pricing" },
  { href: "/security", label: "Security" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
] as const;

/** Every job Fowlex does, with a line each: the Features menu's panel, drawn on the server. */
function FeaturesPanel() {
  return (
    <div className="s-mega-inner">
      <div>
        <p className="s-mega-title">What Fowlex does</p>
        <ul className="s-mega-jobs">
          {JOBS.map((job) => (
            <li key={job.slug}>
              <Link href={`/features/${job.slug}`} className="s-mega-job">
                <JobIcon slug={job.slug} />
                <span>
                  <strong>{job.name}</strong>
                  <span>{job.menu}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div className="s-mega-side">
        <p className="s-mega-title">New to Fowlex?</p>
        <p>See every part of it on one page, and which plan has what.</p>
        <Link href="/features" className="s-mega-link">
          All features <ArrowRight aria-hidden className="size-4" />
        </Link>
        <Link href="/pricing" className="s-mega-link">
          Compare plans <ArrowRight aria-hidden className="size-4" />
        </Link>
      </div>
    </div>
  );
}

/**
 * The site's header: the logo home, the Features menu (every job), the pages, Sign in and Start
 * free. On a phone everything folds into one menu that opens with no script (a `<details>`).
 */
export function SiteHeader() {
  return (
    <header className="s-header">
      <div className="s-wrap s-header-row">
        <Link href="/" className="s-logo" aria-label="Fowlex home">
          <Image src="/brand/fowlex-logo-horizontal-color.svg" alt="Fowlex" width={125} height={44} preload />
        </Link>
        <nav className="s-nav" aria-label="Main">
          <MenuButton label="Features">
            <FeaturesPanel />
          </MenuButton>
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
              <p className="s-menu-group">Features</p>
              {JOBS.map((job) => (
                <Link key={job.slug} href={`/features/${job.slug}`}>
                  {job.name}
                </Link>
              ))}
              <p className="s-menu-group">Fowlex</p>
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
