"use client";

import * as React from "react";

import { PayrollBoard } from "./payroll-board";
import { RunDetail } from "./run-detail";
import { Snapshotted } from "@/components/offline/snapshot-part";

/*
 * Payroll as this phone last saw it (docs/offline.md, "People and pay"): the months' pay and each
 * month's lines and payslips are kept as they're drawn and drawn from what's kept with no signal,
 * "As of 09:14". Working out a month's pay and paying through Paystack wait for a signal.
 */
type At = { at: string };

export function RunsOnPhone({ at, ...live }: At & React.ComponentProps<typeof PayrollBoard>) {
  return (
    <Snapshotted snapshot={{ part: "payroll.runs", args: { page: live.runs.page } }} live={live} at={at}>
      {(d) => <PayrollBoard {...d} />}
    </Snapshotted>
  );
}

export function RunOnPhone({ at, ...live }: At & React.ComponentProps<typeof RunDetail>) {
  return (
    <Snapshotted snapshot={{ part: "payroll.run", args: { id: live.run.id } }} live={live} at={at}>
      {(d) => <RunDetail {...d} />}
    </Snapshotted>
  );
}
