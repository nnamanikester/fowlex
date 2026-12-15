import { Suspense } from "react";
import type { Metadata } from "next";

import { PageSkeleton } from "../../_components/require-permission";
import { ContactForm } from "@/components/help/contact-form";

export const metadata: Metadata = { title: "Contact Fowlex" };

/** Send Fowlex a message, with the page someone came from (`?from=`) attached. */
export default function ContactPage({ searchParams }: PageProps<"/help/contact">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Contact searchParams={searchParams} />
    </Suspense>
  );
}

async function Contact({ searchParams }: Pick<PageProps<"/help/contact">, "searchParams">) {
  const { from } = await searchParams;
  const page = typeof from === "string" && from.startsWith("/") && !from.startsWith("//") ? from.slice(0, 300) : "";
  return <ContactForm from={page} />;
}
