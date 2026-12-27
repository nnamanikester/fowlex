import { AttendanceSheet } from "./attendance-sheet";
import { PeopleBoard } from "./people-board";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { loadBatches } from "@/lib/page-data";
import { pageOfQuery } from "@/lib/paging";
import { advanceBalances } from "@/lib/people/advances";
import { attendanceDay, daysWorked } from "@/lib/people/attendance";
import { pageEmployees, peopleSummary } from "@/lib/people/service";

/**
 * People's parts (17.9): the staff list with its summary first; the advances each still owes are
 * sent on their way and fill in as they land. The day's attendance sheet is its own part.
 */
export async function PeoplePart({
  user,
  today,
  query,
}: {
  user: CurrentUser;
  today: string;
  query: Record<string, string | string[] | undefined>;
}) {
  const showLeft = query.left === "1";
  const [employees, summary, batches] = await Promise.all([
    pageEmployees(user.businessId, pageOfQuery(query), { left: showLeft }),
    peopleSummary(user.businessId),
    loadBatches(user.farmId),
  ]);
  return (
    <PeopleBoard
      employees={employees}
      summary={summary}
      showLeft={showLeft}
      owing={advanceBalances(
        user.businessId,
        employees.rows.map((e) => e.id),
      )}
      batches={batches.filter((b) => b.phase !== "closed").map((b) => ({ id: b.id, code: b.code }))}
      today={today}
      canWrite={can(user.role, "people.write")}
      canPay={can(user.role, "payout.send")}
    />
  );
}

/** The day's sheet: who came, and the month's days so far. */
export async function AttendancePart({ user, date, today }: { user: CurrentUser; date: string; today: string }) {
  const [rows, month] = await Promise.all([
    attendanceDay(user.businessId, date),
    daysWorked(user.businessId, `${date.slice(0, 7)}-01`, date),
  ]);
  return (
    <AttendanceSheet
      key={date}
      date={date}
      today={today}
      rows={rows}
      month={Object.fromEntries(month)}
      canWrite={can(user.role, "people.write")}
    />
  );
}
