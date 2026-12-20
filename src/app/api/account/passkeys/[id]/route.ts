import { apiRoute, HttpError } from "@/lib/auth/guard";
import { reauthenticate, requireSelf } from "@/lib/auth/self";
import { deletePasskey } from "@/lib/auth/two-step";
import { bodyOf } from "@/lib/request-body";
import { renamePasskey } from "@/lib/webauthn";

/** Renames one of their passkeys: `{ name }`. */
export const PATCH = apiRoute(async (request: Request, context: RouteContext<"/api/account/passkeys/[id]">) => {
  const user = await requireSelf();
  const { name } = await bodyOf(request);
  if (typeof name !== "string" || !name.trim()) throw new HttpError(400, "invalid", "Give it a name.", "name");
  const renamed = await renamePasskey({ type: "account", id: user.accountId }, (await context.params).id, name);
  if (!renamed) throw new HttpError(404, "not_found", "That passkey isn't one of yours.");
  return new Response(null, { status: 204 });
});

/** Removes one of their passkeys (their password again), unless it's their last strong method. */
export const DELETE = apiRoute(async (request: Request, context: RouteContext<"/api/account/passkeys/[id]">) => {
  const user = await requireSelf();
  await reauthenticate(request, user, (await bodyOf(request)).password);
  await deletePasskey(user.accountId, (await context.params).id);
  return new Response(null, { status: 204 });
});
