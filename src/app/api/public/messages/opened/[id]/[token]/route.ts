import { recordEmailOpen } from "@/lib/messages/service";

/** A transparent 1×1 GIF. */
const GIF = Uint8Array.from(Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"));

/**
 * A message email's open pixel: counts the open once per person, and always answers with the
 * picture (an error never shows in anyone's mail).
 */
export async function GET(_request: Request, { params }: RouteContext<"/api/public/messages/opened/[id]/[token]">) {
  const { id, token } = await params;
  await recordEmailOpen(id, token).catch((error) => console.error("[messages] counting an open", error));
  return new Response(GIF, { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store" } });
}
