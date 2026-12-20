import { apiRoute, HttpError } from "@/lib/auth/guard";
import { readMessageImage } from "@/lib/uploads";

/**
 * A picture in a message from Fowlex (a What's new slide, a notice): to anyone with the address,
 * since emails show it too and mail apps don't sign in. Its address never changes what it shows.
 */
export const GET = apiRoute(async (_request: Request, { params }: RouteContext<"/api/public/messages/images/[id]">) => {
  const image = await readMessageImage((await params).id);
  if (!image) throw new HttpError(404, "not_found", "That picture isn't here.");
  return new Response(image.body, {
    headers: { "Content-Type": image.type, "Cache-Control": "public, max-age=31536000, immutable" },
  });
});
