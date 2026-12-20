import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { storeMessageImage } from "@/lib/uploads";

/** Keeps a picture for a message (multipart `file`, JPEG, PNG or WebP, up to 5 MB): the address to show it from. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("messages.send");
  const form = await request.formData().catch(() => null);
  return NextResponse.json(await storeMessageImage(form?.get("file")), { status: 201 });
});
