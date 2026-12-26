import type { GuideInput } from "../catalog";

export const financeAndReports: GuideInput = {
  slug: "finance-and-reports",
  title: "See your profit and download reports",
  summary: "Profit and loss, money in and out, who owes what, and reports you can download as PDF or CSV.",
  category: "reports",
  body: `[Finance](/finance) shows how the money is doing. [Reports](/reports) turns it into tables you can download.

![The Reports page with profit and loss by month](/help/shots/reports.webp)

## Finance

1. Open [Finance](/finance). The top shows **Income**, **Costs**, **Net profit**, **Money in**, **Money out** and **Margin**.
2. Scroll for **Profit and loss** by month, **Where the money goes**, and **Cash ahead**.
3. **Who owes the farm** and **What the farm owes** show money by how late it is.
4. Change the period at the top to look at any months.

## Reports

1. Open [Reports](/reports).
2. Choose a report: **Profit and loss**, **Cash flow**, **Expenses by category**, **Sales by customer**, **Who owes what** or **Payroll summary**.
3. For profit, choose **By month**, **By quarter** or **By batch**, and count income as **Invoiced** or **Cash received**.
4. Tap **CSV** for a spreadsheet or **PDF** to print or send.

> **Tip:** **By batch** shows what each batch cost a bird and a kg, so you can see which batches made money.`,
  keywords: ["profit", "loss", "p&l", "report", "finance", "money", "cash flow", "export", "pdf", "excel"],
  pages: ["/finance", "/reports"],
  roles: ["owner", "manager", "finance"],
  order: 2,
};
