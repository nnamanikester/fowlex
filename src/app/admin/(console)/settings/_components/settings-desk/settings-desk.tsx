"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { FeeSettings } from "../fee-settings";
import { SlaSettings, SupportSettings } from "../support-settings";
import { FormAlert } from "@/components/auth";
import { PageHeader } from "@/components/kit/page-header";
import { DetailSkeleton } from "@/components/kit/skeletons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { cn } from "@/lib/utils";

import { BillingSection } from "./billing-section";
import { Card } from "./card";
import { CompanySection } from "./company-section";
import { EmailSection } from "./email-section";
import { FeaturesSection } from "./features-section";
import { type Overview, SECTIONS } from "./helpers";
import { HistoryList } from "./history-list";
import { SecuritySection } from "./security-section";

/**
 * The console's Settings (the settings redo): sections down the side (Company and tax, Billing,
 * Fees, Support, Email, Security, Features), each saved on its own with a reason; every value says
 * who changed it last and when; each section shows its history. Leaving a section, or the page,
 * with changes not saved asks first.
 */
export function SettingsDesk() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [data, setData] = React.useState<Overview | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [turn, setTurn] = React.useState(0);
  const [dirty, setDirty] = React.useState(false);
  const [leaving, setLeaving] = React.useState<string | null>(null);

  React.useEffect(() => {
    let live = true;
    authRequest<Overview>("/api/settings", "GET")
      .then((r) => live && setData(r))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [turn]);

  // Closing the tab, or going elsewhere, with changes not saved: the browser asks.
  React.useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);

  const visible = SECTIONS.filter((s) => !s.needs || data?.can[s.needs]);
  const asked = params.get("section");
  const section = visible.find((s) => s.id === asked)?.id ?? visible[0]?.id ?? "email";
  const open = (id: string) => router.replace(`${path}?section=${id}`, { scroll: false });
  const choose = (id: string) => {
    if (id === section) return;
    if (dirty) setLeaving(id);
    else open(id);
  };
  const reload = () => setTurn((t) => t + 1);
  const markDirty = React.useCallback((d: boolean) => setDirty(d), []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Fowlex's own settings: each section saves on its own, with why, and keeps its history."
      />
      {failure && <FormAlert title={failure.message} />}
      {!data && !failure ? (
        <DetailSkeleton />
      ) : (
        data && (
          <div className="grid gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
            <nav aria-label="Sections" className="-mx-4 flex gap-1 overflow-x-auto px-4 md:mx-0 md:flex-col md:px-0">
              {visible.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-current={section === s.id ? "page" : undefined}
                  onClick={() => choose(s.id)}
                  className={cn(
                    "focus-ring flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm",
                    section === s.id
                      ? "bg-brand-subtle font-semibold text-brand-fg"
                      : "text-fg-muted hover:bg-surface-subtle hover:text-fg",
                  )}
                >
                  <s.icon className="size-4" aria-hidden /> {s.label}
                  {s.id === "features" && data.features.rows.some((r) => !r.on) && (
                    <Badge tone="warning" className="ml-auto">
                      {data.features.rows.filter((r) => !r.on).length} paused
                    </Badge>
                  )}
                </button>
              ))}
            </nav>

            <div key={section} className="min-w-0 space-y-6">
              {section === "company" && <CompanySection data={data} onSaved={setData} onDirty={markDirty} />}
              {section === "billing" && <BillingSection data={data} onSaved={setData} onDirty={markDirty} />}
              {section === "fees" && (
                <>
                  <FeeSettings onDirty={markDirty} />
                  <HistoryList history={data.fees.history} onReload={reload} />
                </>
              )}
              {section === "support" && (
                <>
                  <SupportSettings onDirty={markDirty} />
                  <SlaSettings onDirty={markDirty} />
                  <Card
                    title="Saved replies"
                    description="Answers the team gives often, used from any reply in the Support inbox."
                  >
                    <p className="text-sm text-fg">
                      {data.support.macros === 1 ? "1 saved reply" : `${data.support.macros} saved replies`}.{" "}
                      <Link href="/support?tab=replies" className="font-semibold text-brand-fg hover:underline">
                        Manage them in Support
                      </Link>
                    </p>
                  </Card>
                  <HistoryList history={data.support.history} onReload={reload} />
                </>
              )}
              {section === "email" && <EmailSection data={data} />}
              {section === "security" && <SecuritySection data={data} />}
              {section === "features" && <FeaturesSection data={data} onSaved={setData} onDirty={markDirty} />}
            </div>
          </div>
        )
      )}

      <Modal open={!!leaving} onClose={() => setLeaving(null)} title="Leave without saving?">
        <p className="text-sm text-fg">
          This section has changes that aren&rsquo;t saved. Leave, and they&rsquo;re lost.
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <Button variant="secondary" onClick={() => setLeaving(null)}>
            Keep editing
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              const to = leaving!;
              setLeaving(null);
              setDirty(false);
              open(to);
            }}
          >
            Leave without saving
          </Button>
        </div>
      </Modal>
    </div>
  );
}
