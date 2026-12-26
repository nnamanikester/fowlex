"use client";

import Link from "next/link";

import { Card } from "./card";
import { type Overview } from "./helpers";
import { Row } from "./row";

export function SecuritySection({ data }: { data: Overview }) {
  return (
    <Card
      title="Security"
      description="How long a console session lasts. These are set in the code, the same for every staff member."
    >
      <dl className="divide-y divide-line rounded-xl border border-line text-sm">
        <Row label="Signed out after">{`${data.security.idleMinutes} minutes without using the console`}</Row>
        <Row label="“Keep me signed in”">{`${data.security.rememberDays} days on that device`}</Row>
        <Row label="Signing in">A password and an authenticator code (or a passkey) every time</Row>
      </dl>
      <p className="text-sm text-fg">
        Each person&rsquo;s sessions, passkeys and authenticator are on{" "}
        <Link href="/staff" className="font-semibold text-brand-fg hover:underline">
          Staff
        </Link>
        , where they can be signed out or reset.
      </p>
    </Card>
  );
}
