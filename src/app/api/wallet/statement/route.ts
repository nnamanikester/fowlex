import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeatureOrPaused } from "@/lib/plans/guard";
import { walletStatement, walletStatementCsv, walletStatementPdf } from "@/lib/wallets/statement";

/** The wallet's statement for `?from=…&to=…`, as a PDF in the business's brand, or `&format=csv`. */
export const GET = apiRoute(async (request: Request) => {
  const user = await requirePermission("wallet.read");
  await requireFeatureOrPaused("online_payments");
  const params = new URL(request.url).searchParams;
  const range = { from: params.get("from") ?? undefined, to: params.get("to") ?? undefined };
  const headers = { "Cache-Control": "private, no-store" };
  if (params.get("format") === "csv") {
    const s = await walletStatement(user.businessId, range);
    return new Response(walletStatementCsv(s), {
      headers: {
        ...headers,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="Wallet statement ${s.range.from} to ${s.range.to}.csv"`,
      },
    });
  }
  const { bytes, filename } = await walletStatementPdf(user.businessId, range);
  return new Response(Buffer.from(bytes), {
    headers: {
      ...headers,
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
});
