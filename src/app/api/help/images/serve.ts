import { HttpError } from "@/lib/auth/guard";
import { readHelpImage } from "@/lib/uploads";

/** A help guide's picture. Its address never changes what it shows, so browsers keep it. */
export async function serveHelpImage(id: string) {
  const image = await readHelpImage(id);
  if (!image) throw new HttpError(404, "not_found", "That picture isn't here.");
  return new Response(image.body, {
    headers: { "Content-Type": image.type, "Cache-Control": "private, max-age=31536000, immutable" },
  });
}
