import { redirect } from "next/navigation";

/** An older link to one message (emails, the audit log): it opens in the inbox now. */
export default async function SupportThreadPage({ params }: PageProps<"/admin/support/[id]">) {
  const { id } = await params;
  redirect(`/support?queue=all&open=${encodeURIComponent(id)}`);
}
