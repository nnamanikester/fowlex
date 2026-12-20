"use client";

import * as React from "react";
import { Download } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit/panel";
import { Button } from "@/components/ui/button";
import { fallbackMessage } from "@/lib/auth/client";

type State =
  { kind: "idle" } | { kind: "saved" } | { kind: "queued"; email: string } | { kind: "error"; message: string };

/** The file name the server gave, from its Content-Disposition. */
const fileNameOf = (response: Response) =>
  /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "Fowlex export.zip";

/**
 * Export everything: one .zip of a spreadsheet per kind of record and every PDF (invoices,
 * statements, payslips, Fowlex's invoices) and receipt. Saved at once, or, for a big business,
 * emailed as a link when it's ready. Works when the business only reads, too.
 */
export function ExportPanel() {
  const [busy, setBusy] = React.useState(false);
  const [state, setState] = React.useState<State>({ kind: "idle" });

  const run = async () => {
    setBusy(true);
    setState({ kind: "idle" });
    try {
      const response = await fetch("/api/settings/export");
      if (response.status === 202) {
        const { email } = (await response.json()) as { email: string };
        setState({ kind: "queued", email });
      } else if (response.ok) {
        const url = URL.createObjectURL(await response.blob());
        const a = Object.assign(document.createElement("a"), { href: url, download: fileNameOf(response) });
        document.body.append(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        setState({ kind: "saved" });
      } else {
        const data = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
        setState({ kind: "error", message: data.error?.message ?? fallbackMessage(response.status) });
      }
    } catch {
      setState({ kind: "error", message: "Can't reach Fowlex. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      label="Export everything"
      title="Export everything"
      description="Everything your business keeps on Fowlex, in one file you can keep: a spreadsheet for each kind of record (opens in Excel), and the PDFs of your invoices, statements and payslips, with your receipts."
    >
      <div className="space-y-4">
        {state.kind === "saved" && <FormAlert tone="success" title="Your export is saved to this device." />}
        {state.kind === "queued" && (
          <FormAlert tone="info" title="There's a lot to put together.">
            We&apos;re making your export now and will email a link to {state.email} when it&apos;s ready, usually
            within a few minutes.
          </FormAlert>
        )}
        {state.kind === "error" && <FormAlert title={state.message} />}
        <Button variant="secondary" loading={busy} onClick={() => void run()}>
          <Download className="size-4" aria-hidden />
          {busy ? "Putting it together…" : "Export everything"}
        </Button>
      </div>
    </Panel>
  );
}
