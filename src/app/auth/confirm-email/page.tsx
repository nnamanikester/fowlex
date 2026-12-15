import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";

import { ConfirmEmail } from "./_components/confirm-email";
import { AuthShell } from "@/components/auth";
import { SESSION_COOKIE, SIGNUP_COOKIE, verifySession, verifySignup } from "@/lib/auth/jwt";

export const metadata: Metadata = { title: "Confirm your email" };

/**
 * The button in the confirmation email opens this page; confirming takes one more tap here, so a
 * mail app or a link checker opening the link first confirms nothing. Then on to wherever they were.
 */
export default function ConfirmEmailPage({ searchParams }: PageProps<"/auth/confirm-email">) {
  return (
    <AuthShell>
      <Suspense>
        <Confirm searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function Confirm({ searchParams }: Pick<PageProps<"/auth/confirm-email">, "searchParams">) {
  await connection();
  const { token } = await searchParams;
  const jar = await cookies();
  const next = (await verifySession(jar.get(SESSION_COOKIE)?.value))
    ? "/"
    : (await verifySignup(jar.get(SIGNUP_COOKIE)?.value))
      ? "/auth/signup"
      : "/auth/login";
  return <ConfirmEmail token={typeof token === "string" ? token : ""} next={next} />;
}
