import { BrandForm } from "./brand-form";
import type { CurrentUser } from "@/lib/auth/current-user";
import { loadSettings } from "@/lib/page-data";
import { appNameOf } from "@/lib/settings/rules";
import { readBrand } from "@/lib/settings/service";

/** The business's brand: its colours and logo, with the name it goes by (a part, 17.10). */
export async function BrandPart({ user }: { user: CurrentUser }) {
  const [{ brand, logoUrl }, settings] = await Promise.all([readBrand(user.businessId), loadSettings(user.businessId)]);
  return <BrandForm initial={brand} name={appNameOf(settings)} logoUrl={logoUrl} />;
}
