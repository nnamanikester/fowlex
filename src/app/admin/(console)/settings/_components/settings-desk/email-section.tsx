"use client";

import * as React from "react";
import { Mail } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { done } from "@/components/kit/notify";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { asProblem, authRequest } from "@/lib/auth/client";

import { Card } from "./card";
import { type Overview } from "./helpers";
import { Row } from "./row";

export function EmailSection({ data }: { data: Overview }) {
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  return (
    <Card
      title="Email"
      description="Who Fowlex's emails come from. These are set on the server (EMAIL_FROM, EMAIL_REPLY_TO), not here."
    >
      <dl className="divide-y divide-line rounded-xl border border-line text-sm">
        <Row label="From">{data.email.from}</Row>
        <Row label="Replies go to">{data.email.replyTo || "The sender"}</Row>
        <Row label="Sending">
          {data.email.sending ? (
            <Badge tone="success">On (Resend)</Badge>
          ) : (
            <Badge tone="warning">Off: emails are only logged</Badge>
          )}
        </Row>
      </dl>
      {problem && <FormAlert title={problem} />}
      <Button
        variant="secondary"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setProblem(null);
          try {
            const r = await authRequest<{ sentTo: string }>("/api/settings/email/test", "POST");
            done(`Test email sent to ${r.sentTo}`);
          } catch (e) {
            setProblem(asProblem(e).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Mail aria-hidden /> Send me a test email
      </Button>
    </Card>
  );
}
