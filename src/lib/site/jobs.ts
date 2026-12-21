// Safe for the browser: data only.

import type { FeatureKey } from "@/lib/plans/features";

/**
 * The jobs Fowlex does, one page each on fowlex.com (/features/<slug>, 9.4), and the Features menu.
 * Words are the farmer's; every claim is something the app does today. `features` are the catalog's
 * keys the job needs, so which plans include it comes from the plans themselves and can't drift.
 */
export type Job = {
  slug: string;
  /** In the menu and the page's title. */
  name: string;
  /** One line in the menu. */
  menu: string;
  headline: string;
  lede: string;
  features: FeatureKey[];
  /** A real screen at desktop size, and one on a phone (public/marketing/app). */
  screen: { src: string; alt: string };
  phone: { src: string; alt: string };
  /** What it does, four ways. */
  points: { title: string; body: string }[];
  /** One action, and everything Fowlex records from it. */
  records: { action: string; then: string[] };
};

const app = (name: string) => `/marketing/app/${name}.webp`;

export const JOBS: Job[] = [
  {
    slug: "broilers",
    name: "Broilers and the daily log",
    menu: "Batches from chicks to sale, logged in a minute a day",
    headline: "Every batch, from day-old chicks to the last bird sold",
    lede: "Book chicks, place them in a house, and log the day in a minute: deaths, sick birds, feed by the bag, weights and vaccines. Fowlex keeps the numbers that tell you if a batch is on track.",
    features: ["broilers"],
    screen: { src: app("overview"), alt: "The overview: income, costs, profit, live birds and what customers owe" },
    phone: {
      src: app("phone-log"),
      alt: "The simple daily log asking which batch, each with its house, day and birds",
    },
    points: [
      {
        title: "A log a farm hand can fill",
        body: "One question a screen, in plain words, with bags of feed shown as bags. Or the detailed log on one page, for a manager.",
      },
      {
        title: "Vaccines on time",
        body: "Newcastle and Gumboro come up on the right day for each batch, and the overview says what's due or late.",
      },
      {
        title: "Numbers that matter",
        body: "Live birds, mortality, feed per bird, weight against the target and what the batch has cost so far, worked out from the logs.",
      },
      {
        title: "Close a batch cleanly",
        body: "When the last bird is sold, Fowlex checks every bird is accounted for and keeps the batch's profit for next time.",
      },
    ],
    records: {
      action: "A farm hand logs 3 deaths and 12 bags of feed",
      then: ["The flock count goes down by 3", "12 bags leave the store", "Feed per bird and the batch's cost update"],
    },
  },
  {
    slug: "stock-feed",
    name: "Stock and feed",
    menu: "The store counts itself down, with reorder alerts",
    headline: "Know what's in the store without walking to it",
    lede: "Feed, drugs, vaccines and litter go down as the logs use them and up as you buy. Fowlex says how long the feed will last and what to reorder before it runs out.",
    features: ["stock"],
    screen: {
      src: app("inventory"),
      alt: "Inventory: days of feed left, feed in stock, stock value and feed used each day",
    },
    phone: { src: app("phone-inventory"), alt: "The store on a phone, with feed and vaccines and what's running low" },
    points: [
      {
        title: "Buying is one step",
        body: "Record a purchase once: the stock goes up, the cost is booked and the supplier's balance moves.",
      },
      {
        title: "Alerts before it runs out",
        body: "Each item has its reorder level, and the menu shows how many are running low.",
      },
      {
        title: "Count the store",
        body: "A guided count, one item at a time, that a manager checks before the numbers change.",
      },
      {
        title: "Every farm's store",
        body: "Each farm keeps its own stock, and moving bags between farms keeps their value.",
      },
    ],
    records: {
      action: "You buy 180 bags of finisher feed on credit",
      then: [
        "The store goes up by 180 bags",
        "The expense is booked at the price paid",
        "The feed mill's balance shows what you owe",
      ],
    },
  },
  {
    slug: "sales-invoices",
    name: "Sales and invoices",
    menu: "Sell now, orders, invoices and who owes you",
    headline: "Sell in one tap, invoice without typing it twice",
    lede: "Sell to anyone walking in, take orders from restaurants and lounges, and let invoices make themselves. Fowlex keeps who owes you, and for how long.",
    features: ["sales", "invoices"],
    screen: { src: app("sales"), alt: "Sales: money sold, birds sold, price a bird and sales by month" },
    phone: { src: app("phone-sell"), alt: "Sell now: 20 birds at ₦8,000 each, paid in cash, ₦160,000" },
    points: [
      {
        title: "Sell now",
        body: "Birds, price and how they pay: cash, transfer or later. No customer details needed.",
      },
      {
        title: "Orders that invoice themselves",
        body: "Delivering an order makes its invoice, sends it by email with a link to pay, and moves the stock.",
      },
      { title: "Your own order page", body: "A link customers order from, with the birds you'll have ready." },
      { title: "Who owes you", body: "Statements, overdue reminders and a portal where customers see their invoices." },
    ],
    records: {
      action: "You sell 200 birds to a restaurant on credit",
      then: [
        "The flock goes down by 200",
        "The invoice is made and emailed",
        "The customer's balance and this month's sales update",
      ],
    },
  },
  {
    slug: "payments-wallet",
    name: "Payments and the wallet",
    menu: "Customers pay online, you pay out from one wallet",
    headline: "Get paid online, and pay everyone from one place",
    lede: "Customers pay your invoices by card or bank transfer through Paystack. The money lands in your Fowlex wallet, and from there you pay staff and suppliers or withdraw to your bank.",
    features: ["online_payments"],
    screen: { src: app("wallet"), alt: "The wallet: in the wallet, held, can be spent, and withdrawing to the bank" },
    phone: { src: app("phone-sell"), alt: "Sell now with a transfer account for the sale" },
    points: [
      {
        title: "Charges shown first",
        body: "Paystack's fee and ours are on screen before anyone pays, and on every receipt.",
      },
      {
        title: "Matched for you",
        body: "A payment that lands marks the invoice paid and books any charge you carry, with no bank statement to read.",
      },
      {
        title: "Pay out from the wallet",
        body: "Pay suppliers and the month's wages to their bank accounts, with the charges shown before you confirm.",
      },
      {
        title: "Withdrawals you control",
        body: "Only to your own bank account, with a PIN and a code each time, and a second owner for large amounts.",
      },
    ],
    records: {
      action: "A customer pays a ₦640,000 invoice by transfer",
      then: [
        "The invoice is marked paid",
        "The money lands in your wallet",
        "Any charge you carry is booked as an expense",
      ],
    },
  },
  {
    slug: "staff-payroll",
    name: "Staff and payroll",
    menu: "Your team's roles, attendance and the month's pay",
    headline: "Your team, each seeing only what their job needs",
    lede: "Invite managers, farm hands, sales and accounts by email. Each gets their role and their farms. Pay the month's wages from the wallet in one run.",
    features: ["payroll"],
    screen: { src: app("finance"), alt: "Finance: income, costs, net profit, money in and out" },
    phone: { src: app("phone-overview"), alt: "The overview on a phone" },
    points: [
      {
        title: "Roles in plain words",
        body: "Owner, manager, farm hand, sales, accounts or partner, on every farm or just the ones you choose.",
      },
      { title: "Farm hands log, not browse", body: "A farm hand sees the daily log and the store, never the money." },
      {
        title: "Pay day in one run",
        body: "Each person's pay with advances taken off, paid to their bank from the wallet, with payslips.",
      },
      { title: "Who did what", body: "Every change is kept with who made it, on plans with the audit log." },
    ],
    records: {
      action: "You run December's pay for 8 people",
      then: [
        "Each person is paid to their bank",
        "Advances are taken off their pay",
        "The wages are booked as the farm's labour cost",
      ],
    },
  },
  {
    slug: "reports",
    name: "Reports and finance",
    menu: "Profit, cash and forecasts for each farm or all",
    headline: "Know if the farm made money, and why",
    lede: "Profit and loss by month, quarter or batch, money in and out, what's owed both ways and the cash ahead. For one farm or the whole business, ready to export.",
    features: ["reports"],
    screen: { src: app("finance"), alt: "Finance: income ₦75M, costs ₦54.7M, net profit ₦20.3M" },
    phone: { src: app("phone-overview"), alt: "The overview on a phone: income and costs this month" },
    points: [
      {
        title: "Profit by batch",
        body: "What each batch earned against its chicks, feed, drugs and its share of the farm's costs.",
      },
      {
        title: "Shared costs shared fairly",
        body: "Wages, diesel and rent are spread across batches by bird-days, so every batch carries its part.",
      },
      {
        title: "The cash ahead",
        body: "On plans with analytics and forecasts: income expected from the birds in the houses and the orders booked, with a likely range.",
      },
      { title: "Ready to export", body: "Every report as a spreadsheet or a PDF in your business's name." },
    ],
    records: {
      action: "The month ends",
      then: [
        "Its profit and loss is ready, by farm",
        "Each batch's margin is worked out",
        "The forecast moves on a month",
      ],
    },
  },
  {
    slug: "layers",
    name: "Layers and eggs",
    menu: "Point of lay, eggs collected, trays and crates",
    headline: "Layers and eggs, counted by the tray",
    lede: "Log eggs collected and cracked each day, keep egg stock in trays, and sell trays alone or with birds. Fowlex works out hen-day production and feed per dozen.",
    features: ["layers"],
    screen: { src: app("overview"), alt: "The overview, with live birds and money this month" },
    phone: { src: app("phone-log"), alt: "The daily log on a phone" },
    points: [
      { title: "From pullet to layer", body: "Each layer batch knows its point of lay and its weeks of lay." },
      { title: "Eggs in, trays out", body: "Good eggs go into stock as trays; sales and orders take them out." },
      { title: "Production you can trust", body: "Hen-day percentage and feed per dozen, from the daily log." },
      { title: "Spent hens sell too", body: "When a flock is done, its birds sell like any other." },
    ],
    records: {
      action: "A farm hand logs 2,700 eggs, 40 cracked",
      then: ["88 trays go into egg stock", "Hen-day production updates", "Feed per dozen is worked out"],
    },
  },
  {
    slug: "hatchery",
    name: "Hatchery",
    menu: "Breeders, incubators, candling and hatch day",
    headline: "From breeder eggs to day-old chicks",
    lede: "Set eggs from your breeder flocks into incubators, candle them, move them to the hatcher, and on hatch day the chicks become a new batch, or stock to sell.",
    features: ["hatchery"],
    screen: { src: app("batches"), alt: "Batches growing in their houses, with days to target" },
    phone: { src: app("phone-batches"), alt: "Batches on a phone" },
    points: [
      { title: "Settings tracked", body: "Each setting knows its eggs, incubator and the day it hatches." },
      { title: "Candling and fertility", body: "Clears are taken off and fertility worked out for each flock." },
      { title: "Hatch day", body: "Chicks go straight into a new batch, with no chick bill, or into stock to sell." },
      { title: "Reminders", body: "Candling, transfer and hatch days come up on time." },
    ],
    records: {
      action: "A setting hatches 4,100 chicks",
      then: [
        "A new batch starts in its house",
        "Hatchability is worked out",
        "The incubator is free for the next setting",
      ],
    },
  },
];

export const jobBySlug = (slug: string) => JOBS.find((j) => j.slug === slug) ?? null;
