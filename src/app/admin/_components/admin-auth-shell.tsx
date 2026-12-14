import Image from "next/image";

import { AdminBadge, AdminStripe } from "./admin-badge";
import { ThemeToggle } from "@/components/kit/theme-toggle";

/**
 * The console's sign-in frame: one calm column under the violet stripe, the logo with its Admin
 * badge, and nothing that looks like a business's sign-in page.
 */
export function AdminAuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <AdminStripe />
      <header className="flex h-header shrink-0 items-center gap-3 px-5 sm:px-10">
        <Image
          src="/brand/fowlex-logo-horizontal-color.svg"
          alt="Fowlex"
          width={113}
          height={40}
          loading="eager"
          className="dark:hidden"
        />
        <Image
          src="/brand/fowlex-logo-horizontal-reverse.svg"
          alt="Fowlex"
          width={113}
          height={40}
          loading="eager"
          className="hidden dark:block"
        />
        <AdminBadge />
      </header>
      <main className="flex flex-1 items-start justify-center px-5 pb-16 pt-8 sm:px-10 sm:pt-[max(2.5rem,9vh)]">
        <div className="w-full max-w-[26rem] animate-slide-up rounded-xl border border-line bg-surface p-6 shadow-card sm:p-8">
          {children}
        </div>
      </main>
      <footer className="flex items-center justify-between gap-3 px-5 py-5 text-xs text-fg-subtle sm:px-10">
        <span>Fowlex staff only</span>
        <ThemeToggle />
      </footer>
    </div>
  );
}
