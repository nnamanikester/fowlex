import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Hourglass } from "lucide-react";

import { mayOpen, navItem } from "./admin-nav";
import { EmptyState } from "@/components/kit/empty-state";
import { PageHeader } from "@/components/kit/page-header";
import { requireAdminPage } from "@/lib/admin/guard";

/**
 * A console page that isn't built yet: its title, what it's for, and when it comes, calmly. Only
 * for roles that may open it (a 404 for the rest, as for any page they can't reach).
 */
export function ComingSoon({ href }: { href: string }) {
  const item = navItem(href);
  return (
    <Allowed href={href}>
      <PageHeader title={item.label} description={item.about} />
      <EmptyState
        icon={<Hourglass />}
        title={`Coming in phase ${item.phase}`}
        description="This page is planned, and arrives with that phase of the platform plan. Nothing to do here yet."
      />
    </Allowed>
  );
}

/** Shows `children` only to a role that may open the page at `href`; a 404 for anyone else. */
export function Allowed({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Suspense>
      <Check href={href}>{children}</Check>
    </Suspense>
  );
}

async function Check({ href, children }: { href: string; children: React.ReactNode }) {
  await connection();
  const admin = await requireAdminPage();
  if (!mayOpen(admin.role, navItem(href))) notFound();
  return children;
}
