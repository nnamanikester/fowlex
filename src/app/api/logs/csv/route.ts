import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { csvDownload } from "@/lib/csv-stream";
import { logFilters, type LogView, pageLogs } from "@/lib/logs/service";

/**
 * A batch's logs as a CSV file (`?batchId=`), every one that matches `?date=` in the order asked
 * for (`?sort=&dir=`, newest first when unsaid), read a batch at a time.
 */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("batch.read");
  const { batchId, ...filters } = logFilters(new URL(request.url).searchParams);
  return csvDownload({
    filename: "fowlex-daily-logs",
    header: [
      "Day",
      "Last day",
      "Deaths",
      "Sick",
      "Culls",
      "Sold",
      "Feed (kg)",
      "Water (litres)",
      "Weight (g)",
      "Notes",
    ],
    line: (l: LogView) => [
      l.date,
      l.endDate,
      l.deaths,
      l.sick,
      l.culls,
      l.sold,
      l.feedKg,
      l.waterLitres,
      l.avgWeightGrams,
      l.notes,
    ],
    read: async (ask) => (await pageLogs(actor.farmId, batchId, filters, ask)).rows,
  });
});
