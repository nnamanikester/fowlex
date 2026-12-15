import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { storeHelpImage } from "@/lib/uploads";

/** Keeps a picture for a guide (multipart `file`) and returns the address to show it from. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("help.edit");
  const form = await request.formData().catch(() => null);
  return NextResponse.json(await storeHelpImage(form?.get("file")), { status: 201 });
});
