import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { csvDownload } from "@/lib/csv-stream";
import { connectDb } from "@/lib/db";
import { screenOrdersAsked } from "@/lib/sales/asked";
import { CHANNEL_LABELS, channelOf, orderBirds, soldOn } from "@/lib/sales/insights";
import { ORDER_STATUS_LABELS } from "@/lib/sales/rules";
import { type OrderView, pageOrders } from "@/lib/sales/service";
import { CustomerModel } from "@/models/customer";
import { FarmModel } from "@/models/farm";

/**
 * The Sales list as a CSV: every order the screen's filters, search, period and order match
 * (`?status&channel&farm&q&period&from&to&sort&dir`, as in its address), not just the page shown.
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("sales.read");
  const { filters, sort } = screenOrdersAsked(new URL(request.url).searchParams);
  await connectDb();
  const [walkIns, farms] = await Promise.all([
    CustomerModel.find({ businessId: actor.businessId, walkIn: true }, { _id: 1 })
      .setOptions({ withDeleted: true })
      .lean(),
    FarmModel.find({ businessId: actor.businessId }, { name: 1 }).setOptions({ withDeleted: true }).lean(),
  ]);
  const walkIn = new Set(walkIns.map((c) => String(c._id)));
  const farmName = new Map(farms.map((f) => [String(f._id), f.name]));
  return csvDownload({
    filename: "fowlex-orders",
    header: ["Customer", "Number", "Delivery", "Birds", "Channel", "Farm", "Total", "Status"],
    line: (o: OrderView) => [
      o.customerName,
      o.number,
      soldOn(o),
      orderBirds(o),
      CHANNEL_LABELS[channelOf(o, walkIn)],
      (o.farmIds ?? [])
        .map((id) => farmName.get(id))
        .filter(Boolean)
        .join(", "),
      o.totalKobo / 100,
      ORDER_STATUS_LABELS[o.status],
    ],
    read: async (ask) => (await pageOrders(actor.businessId, filters, ask, sort)).rows,
  });
});
