import { photoOf, removePhoto, setPhoto } from "@/lib/auth/account";
import { apiRoute, HttpError, requireSession } from "@/lib/auth/guard";
import { requireSelf } from "@/lib/auth/self";

/** The signed-in person's photo, or 404 when they have none. */
export const GET = apiRoute(async () => {
  const user = await requireSession();
  const photo = await photoOf(user.accountId);
  if (!photo) throw new HttpError(404, "not_found", "No photo.");
  return new Response(new Uint8Array(photo.bytes), {
    headers: { "Content-Type": photo.type, "Cache-Control": "private, max-age=86400" },
  });
});

/** A new photo: `photo` in a form, a small image the browser shrank first. */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireSelf();
  const form = await request.formData().catch(() => null);
  await setPhoto(user.accountId, form?.get("photo"));
  return new Response(null, { status: 204 });
});

export const DELETE = apiRoute(async () => {
  const user = await requireSelf();
  await removePhoto(user.accountId);
  return new Response(null, { status: 204 });
});
