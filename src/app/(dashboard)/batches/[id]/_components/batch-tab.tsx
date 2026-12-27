import { BatchStats } from "./batch-detail/batch-stats";
import type { Tab } from "./batch-detail/helpers";
import {
  BreakEvenPart,
  CostsPart,
  HeadingToSalePart,
  HealthAlertsPart,
  HealthPart,
  LayingPart,
  LogsPart,
  PerformancePart,
  PlacementPart,
  SalesPart,
} from "./batch-parts";
import { ChartSkeleton, ListCardSkeleton, Part, TableSkeleton } from "@/components/kit";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import type { BatchView } from "@/lib/batches/service";

/** The open tab of a batch's page, each card or tab its own part (17.3). */
export function BatchTab({ tab, ...part }: { user: CurrentUser; batch: BatchView; today: string; tab: Tab }) {
  const { user, batch } = part;
  if (tab === "logs")
    return (
      <Part fallback={<TableSkeleton rows={6} />} label="The daily logs">
        <LogsPart {...part} />
      </Part>
    );
  if (tab === "health")
    return (
      <Part fallback={<ListCardSkeleton rows={4} />} label="The health record">
        <HealthPart {...part} />
      </Part>
    );
  if (tab === "costs")
    return (
      <Part fallback={<TableSkeleton rows={6} />} label="The costs">
        <CostsPart {...part} />
      </Part>
    );
  if (tab === "sales")
    return (
      <Part fallback={<TableSkeleton rows={5} />} label="The sales">
        <SalesPart {...part} />
      </Part>
    );
  const layer = batch.type === "layer";
  const placed = batch.phase !== "planned";
  return (
    <>
      <Part fallback={null} label="Health alerts">
        <HealthAlertsPart {...part} />
      </Part>
      <BatchStats batch={batch} today={part.today} />
      {/* What to sell at, for those who see the money; a layer's birds earn by laying instead. */}
      {!layer && placed && can(user.role, "expense.read") && (
        <Part fallback={<ListCardSkeleton rows={2} />} label="Break-even">
          <BreakEvenPart {...part} />
        </Part>
      )}
      {/* Sale weight, FCR to it and the growth curve are a broiler's: a layer has none. */}
      {!layer && placed && (
        <Part fallback={<ChartSkeleton height={240} />} label="How it's growing">
          <PerformancePart {...part} />
        </Part>
      )}
      {!layer && can(user.role, "finance.read") && (
        <Part fallback={<ListCardSkeleton rows={2} />} label="Heading to sale">
          <HeadingToSalePart {...part} />
        </Part>
      )}
      {layer && placed && (
        <Part fallback={<ChartSkeleton height={240} />} label="Laying">
          <LayingPart {...part} />
        </Part>
      )}
      <Part
        fallback={
          <div className="grid gap-4 lg:grid-cols-2">
            <ListCardSkeleton rows={4} />
            <ListCardSkeleton rows={4} />
          </div>
        }
        label="Placement"
      >
        <PlacementPart {...part} />
      </Part>
    </>
  );
}
