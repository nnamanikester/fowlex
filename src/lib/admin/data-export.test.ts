import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { csvOf, exportZip, fileNameOf, heading, lagosTime } from "./data-export";

const lines = (csv: string) => csv.replace(/^﻿/, "").trim().split("\r\n");

describe("a business's export, as owners open it (plan step 7.9)", () => {
  it("writes plain headings", () => {
    expect(heading("amountKobo")).toBe("Amount (₦)");
    expect(heading("_id")).toBe("ID");
    expect(heading("businessId")).toBe("Business ID");
    expect(heading("customer.farmId")).toBe("Customer farm ID");
    expect(heading("capMinor")).toBe("Cap (₦)");
    expect(heading("pay_rate")).toBe("Pay rate");
    expect(heading("amount", true)).toBe("Amount (₦)");
  });

  it("gives naira as naira, Lagos dates, yes and no, and lists plainly", () => {
    const csv = csvOf([
      {
        _id: "1",
        totalKobo: 7_000_000,
        paidAt: "2026-12-16T08:00:00.000Z",
        on: true,
        tags: ["a", "b"],
        lines: [{ birds: 10 }],
        address: { city: "Ikeja" },
        note: null,
        __v: 0,
      },
      { _id: "2", totalKobo: 50, on: false, extra: "x" },
    ]);
    expect(lines(csv)).toEqual([
      '"ID","Total (₦)","Paid at","On","Tags","Lines","Address city","Note","Extra"',
      '"1",70000,"2026-12-16 09:00","Yes","a; b","[{""birds"":10}]","Ikeja","",""',
      '"2",0.5,"","No","","","","","x"',
    ]);
    expect(lagosTime("2026-12-31T23:30:00.000Z")).toBe("2027-01-01 00:30");
  });

  it("reads the ledger's minor units, and the charges on transfers, as naira", () => {
    expect(lines(csvOf([{ amount: 1_000_000, charge: 2_500, balanceAfter: 5_000 }], "wallettransactions"))).toEqual([
      '"Amount (₦)","Charge (₦)","Balance after (₦)"',
      "10000,25,50",
    ]);
    expect(lines(csvOf([{ balance: 100, held: 0 }], "wallets"))[1]).toBe("1,0");
    expect(lines(csvOf([{ charges: { total: 2_550 } }], "payouts"))).toEqual(['"Charges total (₦)"', "25.5"]);
    // The same names elsewhere are counts, not money.
    expect(lines(csvOf([{ amount: 3 }], "dailylogs"))).toEqual(['"Amount"', "3"]);
  });

  it("zips a spreadsheet per kind of record, the business, a note and everything as JSON", () => {
    const zip = unzipSync(
      exportZip(
        {
          exportedAt: "2026-12-16T08:00:00.000Z",
          business: { _id: "b1", name: "Harbour Birds" },
          collections: { dailylogs: [{ businessId: "b1" }, { businessId: "b1" }], farms: [{ businessId: "b1" }] },
        },
        "Harbour Birds",
      ),
    );
    expect(Object.keys(zip).sort()).toEqual([
      "README.txt",
      "business.csv",
      "daily-logs.csv",
      "everything.json",
      "farms.csv",
    ]);
    const readme = strFromU8(zip["README.txt"]);
    expect(readme).toContain("Everything Harbour Birds keeps on Fowlex, exported 2026-12-16 09:00");
    expect(readme).toContain("daily-logs.csv: 2 records");
    expect(readme).toContain("farms.csv: 1 record");
    expect(JSON.parse(strFromU8(zip["everything.json"])).business.name).toBe("Harbour Birds");
    expect(fileNameOf("users")).toBe("people.csv");
  });
});
