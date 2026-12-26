/**
 * The help centre's first guides, written from the app's own screens. The help-guides migration
 * seeds them once; after that they belong to staff, who edit them in the admin console.
 */
import type { GuideInput } from "./catalog";

export const SEED_GUIDES: GuideInput[] = [
  // ——— Getting started ———
  {
    slug: "set-up-your-farm",
    title: "Set up your farm",
    summary:
      "The first few questions after you sign up: your farm, its houses, what you buy and sell, and how you get paid.",
    category: "getting-started",
    body: `When you sign up, Fowlex asks a few short questions, one screen at a time. Most take a tap. Anything you skip waits for you on the Overview.

1. Type your **Farm name**, or tap your business name to use it. Tap **Continue**.
2. Choose the **State** the farm is in, then add an **Address or landmark** so your team and buyers can find it (or tap **Leave it empty**).
3. Say how many **Houses** (pens) are on the farm, then name each one and how many **Birds it holds**. A guess is fine.
4. Untick what you don't buy for the farm, like feed or drugs. Tap **Add** to put them in your store.
5. Check the expense categories and tap **Use these**.
6. Enter your usual **Price for one bird** or **Price per kg**, and tap **Save prices**.
7. Choose how customers pay you: **Online, through Fowlex** or **I'll record payments myself for now** (cash, transfer or POS).
8. Invite the people who work with you by email, and say **What do they do?**
9. Check the summary and tap **Open my farm**.

> **Tip:** Everything here can be changed later in [Settings](/settings). Don't worry about getting it perfect today.`,
    keywords: ["setup", "start", "new farm", "sign up", "houses", "pens", "first time", "onboarding", "begin"],
    pages: [],
    roles: ["owner"],
    order: 1,
  },
  {
    slug: "book-a-batch",
    title: "Book a new batch of chicks",
    summary: "Book chicks from the hatchery, then put them in a house when you pick them up.",
    category: "getting-started",
    body: `A batch is one group of chicks, from booking them to selling the birds. Fowlex asks one question at a time, and starts from your last batch, so a batch like the last one takes a few taps.

1. Open [Batches](/batches) and tap **Book chicks**.
2. Choose the house they'll go into. Only empty houses show; tap **Show the houses with birds in them** if they'll share one. A new house? Tap **Add a new house** at the end: its name and how many birds it holds, and the booking carries on.
3. Say how many chicks you're booking. It starts at last time's number: tap **+** or **−**, or type it, then **Next**.
4. **Same as last time?** Tap **Yes** to buy from the same hatchery at the same price, or **No** to choose another hatchery and type the price for one chick.
5. Choose when you'll pick them up: **Tomorrow**, **In 2 days**, **In 3 days** or **Another day**.
6. Say how they're paid for: **Paid by transfer**, **Paid in cash**, **Paid by POS**, **Still owed**, or **Pay now with Paystack** when it's offered.
7. Read the sentence, and tap **Book chicks**.

![Book chicks asking “Same as last time?”, with last time's hatchery and price](/help/shots/book-chicks.webp)

What you paid is saved under Expenses as the batch's chicks. Your first batch also asks what the chicks are for (broilers or layers) and the breed.

## When the chicks arrive

1. On [Batches](/batches), find the booked batch and tap **Chicks picked up**.
2. Say how many came. Fewer than you paid for shows as the hatchery owing you the rest.
3. Choose the day they went in, then tap **Put … in**.

Dead on arrival, free extras and a different house are under **More detail** before you save.

## Chicks already on the farm

Tap **Chicks already here** instead (or **Chicks go in** on the [Daily log](/log) when there are no birds to log yet). It asks the same questions without the pick-up day. Under **More detail** you can change the breed, the targets, the day they arrived, dead on arrival and free extras. A layer flock kept with cocks for hatching uses **Use the full form** there.`,
    keywords: ["chicks", "doc", "day old", "birds", "flock", "batch", "hatchery", "placement", "book", "new batch"],
    pages: ["sheet:book-batch", "sheet:chicks-in", "sheet:pick-up"],
    roles: ["owner", "manager"],
    order: 2,
    popular: true,
  },
  {
    slug: "follow-a-batch",
    title: "See how a batch is doing",
    summary: "Each batch's birds, age, deaths, feed, health and costs, from the Batches page.",
    category: "getting-started",
    body: `[Batches](/batches) shows every group of chicks on the farm, youngest first, with how many birds are left.

![The Batches page, with two broiler batches in House 1 and House 2](/help/shots/batches.webp)

1. Open [Batches](/batches). Use **Show** to switch between **In the houses** and **Closed**.
2. Tap a batch to open it. The top shows **Live birds**, **Age** and **Mortality**.
3. Use the tabs along the top to see more (listed below).
4. Tap **Houses** to see how full each house is, or **How they're doing** to compare batches side by side.

## The tabs on a batch

- **Overview**: growth against the standard, feed per bird and FCR, and how close it is to its target. When your farm counts its feed, the feed comes from the store counts ("Feed from counts, last on 22 Dec"); since the last count it's **about** what birds of that age eat, until the next count.
- **Daily logs**: every day logged.
- **Health**: vaccines, drugs and vet visits.
- **Costs** and **Sales**: what it cost and what it sold for (if your role can see money). Feed and shavings shared from the counts say so under **Stock used**.

Owners and managers can tap the **…** button on a batch for **Edit batch** or **Start selling**.

## Closing a batch

When the birds are all gone, tap **Close batch**. It asks one thing: the day the house was emptied (**Today**, **Yesterday** or **Another day**). Then it says where every bird went, and you tap **Close batch**. The house starts its rest and the batch's logs lock.

If some birds aren't accounted for yet, it says how many and offers **Log the missing birds** first.

> **Tip:** Searching? Type a batch code, house or breed in **Search batches**.`,
    keywords: ["batch", "birds", "flock", "chicks", "mortality", "age", "fcr", "growth", "house", "broilers"],
    pages: ["/batches", "sheet:close-batch"],
    roles: [],
    order: 3,
  },
  {
    slug: "read-the-overview",
    title: "Read your Overview",
    summary: "Money at a glance, the birds on the farm and what needs attention, on one page.",
    category: "getting-started",
    body: `The Overview is the money at a glance: the first page finance sees, a tap from Today for owners and managers. It answers "how is the farm doing?" in one look.

![The Overview page, with income, costs, live birds and what customers owe](/help/shots/overview.webp)

1. Open [Overview](/). The top cards show **Income**, **Costs**, **Net profit** and **Margin** for the period you choose.
2. **Live birds** shows how many birds are on the farm and about what they're worth today.
3. **Customers owe** and **We owe suppliers** show money still to come in and go out.
4. **In the wallet** shows money paid online, if you take payments through Fowlex.
5. **Heading to sale** lists each batch and when it should be ready to sell.
6. Tap any card's link, like **Open reports**, to see the detail.

## Get your farm going

While you're new, a **Get your farm going** card shows what to do next: book your first batch, log a day, add a customer, send an invoice and more. Each item opens the screen that does it, and ticks itself once it's done.

> **Tip:** Running more than one farm? Switch farms at the top to see one farm, or every farm together.`,
    keywords: ["overview", "home", "dashboard", "summary", "profit", "money", "today", "checklist", "getting started"],
    pages: ["/"],
    roles: ["owner", "manager", "finance"],
    order: 4,
  },
  {
    slug: "today-at-a-glance",
    title: "See today at a glance",
    summary: "The farm in one look: birds, the day's log, feed, sales, who owes you and what needs you.",
    category: "getting-started",
    body: `**Today** shows the farm in one look. Each tile is one number. Tap it to open the full screen behind it.

1. Open [Today](/today). **Needs you** comes first: houses not logged yet, vaccines due, stock running low and invoices overdue. Tap one to deal with it.
2. **Birds alive** counts the birds in your batches now, and how many died today.
3. **Logged today** shows how many houses have today's log in. A week's log counts for every day it covers.
4. **Feed left** shows how many days your feed will last at the rate you've used it this past week, and what was used today.
5. **Eggs today** shows the eggs collected, if you keep layers.
6. **Sold, 7 days** and **Owed to you** show money, for people who look after sales and invoices.

You only see the parts your role can open. A farm hand sees the birds, the log and the feed.

> **Tip:** Want a nudge when the day isn't logged? Turn on phone notifications in [My account](/account).`,
    keywords: ["today", "summary", "glance", "home", "birds", "deaths", "feed", "eggs", "sales", "owe", "needs"],
    pages: ["/today"],
    roles: [],
    order: 3,
  },
  {
    slug: "add-to-home-screen",
    title: "Add Fowlex to your home screen",
    summary: "Open Fowlex like an app: full screen, one tap from your phone's home screen.",
    category: "getting-started",
    body: `Fowlex works in your phone's browser, but it's quicker from your home screen. It opens full screen, like an app.

## On an Android phone

1. Open Fowlex in Chrome.
2. Tap the menu **⋮** at the top right.
3. Tap **Install app** (it may say **Add to Home screen**), then **Install**.

If Fowlex shows **Install Fowlex**, just tap it and confirm.

## On an iPhone

1. Open Fowlex in Safari.
2. Tap **Share** in the bar at the bottom of the screen.
3. Scroll down and tap **Add to Home Screen**, then **Add**.

## Opened Fowlex from WhatsApp?

The browser inside WhatsApp, Instagram or Facebook can't add to the home screen. Tap **•••** or **Share**, then **Open in Chrome** (or **Open in Safari**), and follow the steps above.

> **Tip:** After you save a daily log, Fowlex may offer **Show me how**. Tap it for pictures of each step on your phone.`,
    keywords: ["install", "app", "home screen", "icon", "shortcut", "phone", "android", "iphone", "download"],
    pages: [],
    roles: [],
    order: 5,
  },

  // ——— Daily log ———
  {
    slug: "log-the-day",
    title: "Log the day",
    summary: "One question at a time: deaths, medicine and weight, in about a minute a day.",
    category: "daily-log",
    body: `The daily log asks one question at a time, so anyone on the farm can fill it in.

![The simple daily log asking which batch you are logging](/help/shots/simple-log.webp)

1. Open [Daily log](/log).
2. **Which batch?** Tap the batch you're logging.
3. **Which days are you logging?** Tap **Today**, **Yesterday**, **Last week** or **Last month**.
4. **Was everything normal?** Tap **Yes, all fine**, or **No, something happened** and enter **How many fell sick?** and **How many died?**
5. Say whether each vaccine that was due was given, and whether the birds got any medicine.
6. Say if you weighed any birds, and how much was used of anything your farm logs every day.
7. Check **Is this right?** and tap **Save**.

Tap **Log another batch** to do the next house.

Feed, wood shavings, charcoal and disinfectant aren't asked for: nobody measures them as they use them. They're counted in the store (say what's left), and what was used is shared across the batches. If your farm would rather log a feed every day, open it in [Inventory](/inventory) and turn on **Log it in the daily log every day**: the log then asks for it, by the bags opened and how full the open bag is.

> **Tip:** No network? Keep going. The log is **Saved on this phone** and sends by itself when the signal is back.`,
    keywords: ["daily log", "record", "deaths", "mortality", "dead birds", "feed", "bags", "today", "sick", "culls"],
    pages: ["/log"],
    roles: ["owner", "manager", "staff"],
    order: 1,
    popular: true,
  },
  {
    slug: "detailed-daily-log",
    title: "Change a day, or log more detail",
    summary: "Every number on one form: deaths, culls, feed in kg or bags, water, weight, drugs and stock used.",
    category: "daily-log",
    body: `The full form puts everything on one page: for changing a day already logged, or for what the daily log doesn't ask (water, egg sizes, a breeder flock's cocks, feed in kg).

![The detailed daily log form with deaths, feed and water](/help/shots/detailed-log.webp)

1. Open [Daily log](/log) and tap **Change a day, or log more detail** under the questions.
2. Choose the **Batch**.
3. Under **How long is this log for?**, choose **A day**, **A week** or **A month**. For a day, pick **Today**, **Yesterday** or **Other**.
4. Enter **Deaths**, **Fell sick** and **Culls**.
5. For feed, choose **In kg** or **In bags** under **Feed counted in**, pick the **Feed**, and enter how much was used.
6. Add **Water (litres)** and **Average weight (kg)** if you have them.
7. Under **Vaccines and medicine**, tick the doses given, or tap **Add a vaccine or medicine given**.
8. Under **Other things used**, tap **Add something used** for anything your farm logs every day. It comes off stock and is charged to the batch.
9. Tap **Save log for today**.

Feed shows here only when your farm logs it every day (in [Inventory](/inventory), **Log it in the daily log every day**); otherwise it's counted in the store and shared across the batches.

> **Tip:** Feed and drugs you choose come off the store by themselves, so your stock stays right.`,
    keywords: ["detailed log", "full log", "feed", "kg", "bags", "water", "weight", "culls", "week", "record"],
    pages: ["/log"],
    roles: ["owner", "manager", "staff"],
    order: 2,
  },
  {
    slug: "vaccines-and-medicine",
    title: "Record vaccines and medicine",
    summary: "Follow the vaccination programme and record every drug, vaccine and vet visit on a batch.",
    category: "daily-log",
    body: `Each batch has a vaccination programme for Newcastle and Gumboro, on the days most broiler farms use. Fowlex shows what's due, given or overdue.

![A batch's Health tab, with the vaccination programme and health record](/help/shots/health-tab.webp)

1. Open [Batches](/batches) and tap the batch.
2. Tap the **Health** tab.
3. Under **Vaccination programme**, find a dose marked due or **Overdue** and tap **Record**.
4. To record a drug or a vet visit, tap **Add** on **Health record**.
5. In **Record health**, choose **What happened**: **Vaccination**, **Medication** or **Vet visit**.
6. Under **Where it came from**, choose **From your stock** (it comes off the store) or **Bought for this**.
7. Fill in the **Method** (drinking water, eye drop, injection…), **Dose** and **Date**.
8. If the label has one, enter **Withdrawal (days)**. Fowlex warns until birds can be sold for meat again.
9. Tap **Save**.

You can also tick vaccines and medicine given in the daily log.

Drugs and vaccines are always recorded on one batch like this, never counted and shared like feed, so the dose and the days before the birds can be sold are kept.

> **Tip:** Set the withdrawal days once on the drug in [Inventory](/inventory), and every dose given warns you by itself.`,
    keywords: [
      "vaccine",
      "vaccination",
      "drugs",
      "medicine",
      "treatment",
      "gumboro",
      "newcastle",
      "lasota",
      "vet",
      "antibiotics",
    ],
    pages: ["sheet:health"],
    roles: ["owner", "manager", "staff"],
    order: 3,
  },

  // ——— Feed and stock ———
  {
    slug: "feed-and-stock",
    title: "Keep track of feed and stock",
    summary: "See what's in the store, how long the feed lasts and what to reorder, and add what you buy.",
    category: "stock",
    body: `[Inventory](/inventory) is your store: feed, drugs, vaccines, litter and fuel. Feed, shavings and charcoal are counted: say what's left once a week in [Count the store](/inventory/count), and what was used comes off by itself. Drugs and vaccines come off when they're given to a batch.

![The Inventory stock list with feed bags and what's low](/help/shots/inventory.webp)

1. Open [Inventory](/inventory). **Analytics** shows how long the feed lasts, what to reorder and what stock is worth.
2. Tap **Stock** to see every item. Items marked **Low** are below your reorder level.

## Add an item

Tap **Add an item**. Fowlex asks one thing at a time:

1. **What's it called?** Type the name on the bag or box, like Starter feed, and tap **Next**.
2. **What kind of thing is it?** Feed, drugs, vaccines, litter, fuel and so on. When the name says it, the kind is chosen already. How it's counted follows the kind: feed in 25 kg bags, vaccines in vials, diesel by the litre.
3. For litter, fuel, disinfectant and the like: **How do you keep track of it?** **Count what's left** now and then, or **Log it every day** in the daily log.
4. Check the sentence and tap **Save**.

Buying something that isn't in the store yet? In **Spend money**, tap **Add a new item** at the end of **What did you buy?**: you add it there and carry on with the purchase.

Under **More detail** you can change how it's counted, set a reminder for when it runs low, and add a drug's withdrawal days.

![Add an item: what kind of thing it is, each with how it's counted](/help/shots/add-item.webp)

## What's on the shelf, what was used, and moves

Tap an item to open it.

- **Opening stock**: for something new to Fowlex, say how many bags are on the shelf, what they all cost, and whether it's paid. It goes into spending, so the books add up.
- **Record usage**: how much was used and for which batch. With one batch growing, it isn't asked.
- **Move to another farm**: which farm and how many. It moves at what it cost, so nothing is added to spending.

## When you buy more

Tap **Buy stock**. Choose the item, how many and what it all cost, who it came from and how it was paid. The stock goes up and the cost is recorded as an expense in one step.

## Equipment

Drinkers, a generator, an incubator: things that last years are under **Equipment**. Tap **Buy equipment** and say what it is, what it cost and how long it lasts (the usual for that kind is chosen already), then who it came from, how it was paid and the day. Fowlex shares its cost over those months. When it's sold or thrown away, tap it, then **Sold or scrapped**.

> **Tip:** Tap an item to see every bag that came in and went out, and which batch used it.`,
    keywords: [
      "feed",
      "bags",
      "sacks",
      "starter",
      "grower",
      "finisher",
      "stock",
      "store",
      "inventory",
      "drugs",
      "reorder",
      "equipment",
      "generator",
      "move",
      "transfer",
      "opening stock",
    ],
    pages: [
      "/inventory",
      "sheet:add-item",
      "sheet:stock-use",
      "sheet:stock-move",
      "sheet:equipment",
      "sheet:equipment-sold",
    ],
    roles: [],
    order: 1,
    popular: true,
  },
  {
    slug: "count-the-store",
    title: "Count the store",
    summary:
      "Say what's left of the feed, shavings and charcoal, in bags, on one screen. What was used comes off by itself.",
    category: "stock",
    body: `Nobody measures feed or charcoal as they use it. Once a week, say what's left, and what was used comes off the store by itself.

![Count the store, asking how many bags of feed are on the shelf](/help/shots/store-count.webp)

1. Open [Inventory](/inventory) and tap **Count the store**, or go to [Count the store](/inventory/count).
2. Every counted thing is on one screen: feed, wood shavings, charcoal, disinfectant. For each, tap **+** for the full bags, then **+¼**, **+½** or **+¾** for the open bag. Nothing there? Tap **None left**.
3. Skip anything you can't count now: it stays **Not counted**.
4. Check the sentence ("Starter feed: 3 bags left. Charcoal: 1½ bags left.") and tap **Save the count**.

Less than the store showed is what was used: it comes off at once, nobody has to check it. More than the store showed waits for an owner or manager to say where it came from.

## Who used it

Fowlex shares what was used across the batches that had birds since the last count, so each batch's costs and profit include it:

- **Feed** by what each batch's birds eat for their age and number: a week-5 batch takes far more than week-1 chicks.
- **Charcoal** to the batches still brooding (their first three weeks).
- **Shavings, disinfectant and the rest** by the birds in each batch and the days they were there.

A feed you log every day isn't shared: your logs already say which batch ate it. Throw a count away and its shares go with it.

## When more went than the birds could eat

Sharing never hides feed that walked away. When a count says more feed went than the birds could eat (by more than 30% over what birds of their age eat), or charcoal went with no chicks brooding, Fowlex tells the owners and shows it on [Today](/today): "About 4 bags more feed went than the birds could eat this week. Check the store."

The owner opens it under **Check the store** in [Inventory](/inventory?view=stock) and chooses **Share it to the batches anyway**, or **Record the extra as lost** and says what happened. Lost, the batches keep only what their birds could eat. Owners choose how far over is too far at the foot of the count.

A phone reminder asks for the count once a week, on Sunday unless an owner or manager chooses another day at the bottom of the count. It only comes when nobody counted that week.

## Count one item

Open an item in [Inventory](/inventory) and tap **Count stock**. Say how many full bags there are and how full the open one is. If there are fewer than the store showed, they come off as used. If there are more, Fowlex asks where they came from: **Bought, and not recorded** (then what they all cost and whether it's paid) or **Miscounted before**.

## Putting the stock right

When a count found more than the store showed, an owner or manager opens [Inventory](/inventory), where it waits under **Store counts to check**. Tap it to see what differs, then **Put the stock right** or **Throw this count away** (what it already took off goes back). For anything more than the store showed, say where it came from: **Bought, and not recorded** (with what it all cost and how it was paid) or **Miscounted before**. Check the sentence and save.

> **Tip:** No signal in the store? The count is saved on the phone and sends by itself.`,
    keywords: [
      "count",
      "stock take",
      "stocktake",
      "bags",
      "sacks",
      "feed",
      "store",
      "shelves",
      "check",
      "missing",
      "left",
      "charcoal",
      "shavings",
      "reminder",
    ],
    pages: ["/inventory/count", "sheet:stock-count", "sheet:count-check"],
    roles: ["owner", "manager", "staff"],
    order: 2,
  },
  {
    slug: "suppliers",
    title: "Add suppliers and pay them",
    summary: "Keep your hatcheries, feed mills and vets in one list, see what you owe and pay them.",
    category: "stock",
    body: `[Suppliers](/suppliers) are the people you buy from: hatcheries, feed mills, vets, transport. Each has a page with what you bought and what you owe.

1. Open [Suppliers](/suppliers) and tap **Add a supplier**. It asks one question at a time.
2. Type their **name** and tap **Next**.
3. Type their **phone number**, or leave it empty. Check the sentence and tap **Add** with their name.

**More detail**, under the sentence, has what they supply (like **Day-old chicks**, **Feed** or **Drugs and vaccines**), their **bank account** to pay them through Paystack (choose the bank and type the number; the bank fills in the name), email, contact person, address and notes. You can add these later on their page too.

Spending money and they aren't on the list? On **Who was paid?** (or **Who did you buy it from?**), tap **Add a new supplier** at the end. You add them there, and the spending carries on with them chosen.

## Buying and paying

1. Open the supplier and tap **Buy from …**.
2. Add what you bought, then choose how it's paid: **Already paid** (cash, your own transfer or POS), **Pay later** (shows as owed) or **Pay now with Paystack**.
3. Tap **Save**, or **Save as owed**.

The **Analytics** view shows **Owed to suppliers**, your biggest suppliers and how prices are moving.

> **Tip:** Only owners send money through Paystack. Anyone else can record a purchase as owed for an owner to pay.`,
    keywords: ["suppliers", "vendors", "feed mill", "hatchery", "vet", "owe", "pay", "money", "transfer", "cash"],
    pages: ["/suppliers", "sheet:supplier"],
    roles: ["owner", "manager", "finance"],
    order: 3,
  },
  {
    slug: "hatchery",
    title: "Run your hatchery",
    summary: "Set eggs in incubators, candle them, move them to the hatcher and record the chicks hatched.",
    category: "stock",
    body: `The [Hatchery](/hatchery) follows a breeder flock's eggs from the incubator to day-old chicks, and works out what each chick cost.

1. Open [Hatchery](/hatchery). Add each incubator first: tap **Add incubator**, tap its name (like **Incubator 1**), say how many eggs it holds and what it does, then tap **Add**.
2. Tap **Set eggs**. Fowlex asks only what it can't tell: the breeder flock and the day the eggs were collected (when there's more than one), how many eggs (all that's left from that day, to start with), and the incubator (one with room). Read the sentence with the hatch day, and tap **Set … eggs**.
3. On candling day, tap **Candle**. Say how many **Clear eggs**, then how many **Early dead**, then whether the clear eggs go back to the stock to sell or are thrown away. Tap **Save candling**.
4. Three days before hatch, tap **Move to hatcher**. Say how many **Late dead**, then where they hatch. Tap **Save the move**.
5. On hatch day, tap **Hatch**. Say how many **Chicks hatched**, then how many you **Culled**.
6. Choose where the good chicks go: **Into a new batch** (then what they're for and the house) or **Day-old chicks to sell**. Read the sentence, and tap **Put … in**.

The eggs that didn't hatch are worked out for you, and a new batch takes the flock's breed. Both can be changed under **More detail**.

Candling, moving and hatch days also show on the [Daily log](/log) when they're due.

> **Tip:** Only a breeder flock's eggs can be set: a layer batch kept with cocks for hatching.`,
    keywords: [
      "hatchery",
      "incubator",
      "eggs",
      "setting",
      "candling",
      "hatch",
      "chicks",
      "doc",
      "breeders",
      "fertility",
    ],
    pages: ["/hatchery", "sheet:set-eggs", "sheet:candle", "sheet:move-eggs", "sheet:hatch"],
    roles: [],
    order: 4,
  },

  // ——— Selling ———
  {
    slug: "sell-now",
    title: "Sell birds on the spot with Sell now",
    summary: "Someone buying at the farm gate? Sell to anyone in a few taps: cash, transfer or pay later.",
    category: "selling",
    body: `Sell now is for walk-in buyers. No customer details are needed: it asks one question at a time.

![Sell now's last step: one sentence saying how many birds were sold, to whom, for how much and how they paid](/help/shots/sell-now.webp)

1. Open [Sales](/sales) and tap **Sell now**.
2. If you have birds, eggs or chicks to sell, choose **What are they buying?**
3. Choose **How many** (or tap a quick amount), then **Next**.
4. Choose **Who is buying?**: **Someone walking in**, or one of your customers. The one you sold to last is marked **Usually this**. A regular buyer who isn't saved yet? Tap **Add a new customer** at the end of the list: Fowlex asks their name and phone, then carries on with the sale.
5. The price comes from their contract or your price list. You're only asked when there's a choice to make. Priced by the kg? Type their weight if you weighed them.
6. Choose how they pay (see below), check the sentence, and tap **Save**.

**More detail** under the sentence has the batch, the price, their name or phone, a delivery charge, a discount and a note.

The birds come off the batch and the sale is recorded with its invoice.

## How they pay

- **Cash now**: marked paid at once.
- **Transfer now**: Fowlex gives an account for this sale. Show them the screen or send the details. It's marked paid when the money lands.
- **They'll pay later**: the invoice waits until they pay.

> **Tip:** Fowlex shows the batch's **Break-even** price, so you know if a price is too low before you sell.`,
    keywords: ["sell", "sell now", "walk in", "buyer", "birds", "cash", "transfer", "pos", "money", "gate"],
    pages: ["sheet:sell-now"],
    roles: ["owner", "manager", "sales"],
    order: 1,
    popular: true,
  },
  {
    slug: "take-orders",
    title: "Take orders and share your order link",
    summary: "Book what a customer is buying, mark it delivered, and let buyers order from a link.",
    category: "selling",
    body: `An order is what a customer is buying: which batch, how many birds and the day it goes. When it's delivered, the birds come off the batch.

![A new order's last step: one sentence saying the birds, the batch, the customer, the day it goes and the total](/help/shots/new-order.webp)

1. Open [Sales](/sales) and tap **New order**. It asks one question at a time.
2. Choose **Who is the order for?**, what they're buying, the batch and how many. Not on the list? Type their name in the search, or tap **Add a new customer** at the end: you add them without leaving the order, and it carries on for them.
3. Choose **When does it go?**: **Today**, **Tomorrow** or another day.
4. The price comes from their contract or your price list; you're only asked when there's a choice. Check the sentence (it says what they already owe against their limit) and tap **Book the order**.
5. **More detail** has a delivery charge and notes. Birds from several batches? Tap **Use the full form**.
6. On the day, open the order and tap **Delivered**, enter the **Total weight (kg)** if you weighed them, then **Mark delivered**.

## Your order link

Under the orders list, **Let customers order online** gives you a link to share on WhatsApp. Buyers see the birds you have ready and order without an account.

1. Set your prices (like Live bird, ₦7,000 a bird) and tap **Turn on my order page**.
2. Tap **Share**, **WhatsApp** or **Copy the order link**.

You get an email for each order.

> **Tip:** Tap **See it as customers do** to check the page before you share it.`,
    keywords: [
      "order",
      "orders",
      "delivery",
      "customer",
      "price list",
      "order link",
      "whatsapp",
      "birds",
      "sell",
      "book",
    ],
    pages: ["/sales", "sheet:order"],
    roles: ["owner", "manager", "finance", "sales"],
    order: 2,
  },
  {
    slug: "customers-and-contracts",
    title: "Add customers and agree contracts",
    summary: "Keep your regular buyers, their payment terms and what you agreed with them.",
    category: "selling",
    body: `Customers are the restaurants, lounges, hotels and people who buy from you. A contract writes down what you agreed.

![A customer's page, with their terms, contact details and statement](/help/shots/customer.webp)

## Add a customer

1. Open [Customers](/customers) and tap **Add a customer**. It asks one question at a time.
2. Type their **name** and tap **Next**.
3. Type their **phone number**, or leave it empty. Check the sentence and tap **Add** with their name.

**More detail**, under the sentence, has the kind of customer, their **Email** (for invoices and statements), the **Days they have to pay** (**On delivery**, or 7, 14 or 30 days), the **Most they may owe** (a warning before an order takes them over it), a contact person, the delivery address and notes. You can add these later on their page too.

On their page, the **Statement** shows what they owed, were billed and paid. Tap **PDF** or **Email it**.

## Write a contract

1. Open [Contracts](/contracts) and tap **Write a contract**. It asks one question at a time.
2. Choose **Who is the contract with?** (from a customer's page, it's them already). No customers yet, or not on the list? Tap **Add a new customer** at the end: Fowlex asks their name and phone, then carries on with the contract for them. **Back** from their name returns to the list.
3. **What price did you agree?** Your last contract's price is chosen already, marked **Usually this**, and each template is a tap. Or choose **Per kg** or **Per bird** and type it.
4. **How often do they take birds?**: every week, every two weeks, every month, or when they order.
5. **For how long?**: 3, 6 or 12 months from today, or **Until another day**.
6. Check the sentence and tap **Make it active**. Not signed yet? Tap **Save it as a draft**.

**More detail**, under the sentence, has the day it starts, the fewest birds they take, the days to pay each invoice, when prices can be reviewed, the signed copy, notes, and keeping the terms as a template.

While it runs, the customer's orders use its price.

> **Tip:** Changes to an active contract go to an owner to approve first.`,
    keywords: [
      "customers",
      "clients",
      "buyers",
      "restaurant",
      "lounge",
      "hotel",
      "contract",
      "agreement",
      "price per kg",
      "credit",
    ],
    pages: ["/customers", "/contracts", "sheet:customer", "sheet:contract"],
    roles: ["owner", "manager", "finance", "sales"],
    order: 3,
  },

  // ——— Invoices ———
  {
    slug: "send-an-invoice",
    title: "Send an invoice and get paid",
    summary: "Bill a customer for delivered orders, send it, and record the money when it comes in.",
    category: "invoices",
    body: `An invoice bills a customer for orders you've delivered. Sell now makes its own invoice for you.

![Billing a customer: their delivered orders all ticked, and one sentence saying what's billed and where it's emailed](/help/shots/new-invoice.webp)

## Send an invoice

1. Open [Invoices](/invoices) and tap **New invoice**.
2. **Who are you billing?** Only customers with delivered orders not yet billed are listed, with what's waiting. Tap one.
3. Their orders are all ticked already. Untick any to bill later, check the sentence, and tap **Send the invoice**. It's emailed to the customer with a PDF.

**More detail** has a **Discount**, the **Invoice date**, a **Note on the invoice**, and **Save it to check first, without sending**. A customer with no email yet? Tap **Save the invoice**, then add their email on their page and send it, or share the PDF.

## When they pay

1. Open the invoice and tap **Record a payment**. All that's left to pay is chosen already.
2. Choose how it came: **Bank transfer**, **Cash** or **POS**. Paid only part? Tap **They paid only part of it** and type how much.
3. Check the sentence and tap **Save**. **More detail** has the day it came and the bank's **Reference**.

The invoice shows what's left to pay.

If you take payments online, tap **Pay by transfer** for an account just for this invoice, or **Send pay link** so they pay by card, bank app or USSD. It's marked paid by itself.

> **Tip:** No email on the customer yet? Add it on their page, then tap **Send**.`,
    keywords: ["invoice", "bill", "receipt", "send", "paid", "payment", "money", "cash", "transfer", "pos"],
    pages: ["/invoices", "sheet:new-invoice", "sheet:payment"],
    roles: ["owner", "manager", "finance", "sales"],
    order: 1,
    popular: true,
  },
  {
    slug: "customer-portal",
    title: "Invite customers to the portal",
    summary: "Customers sign in to see their invoices, orders and statements, and pay what they owe.",
    category: "invoices",
    body: `The customer portal lets your regular buyers see their own account. They see their invoices, orders, contracts and statement, and can pay from there. They never see anything else on your farm.

1. Open [Customers](/customers) and tap the customer.
2. Make sure they have an **Email**. If not, tap **Edit details** and add it.
3. Tap **Invite to the portal**.
4. They get an email with a link to set a password.

## What your customer sees

- What they owe, and **Nothing to pay. Thank you.** when they're up to date.
- Each invoice, with **Pay by card, bank app or USSD** or **Pay now by transfer** if you take payments online.
- Your bank account to transfer to, if it's on your invoices.
- Their **Statement** for any period, as a PDF.

The customer's page shows **Invited to the portal**, then **Uses the portal** once they've signed in.

> **Tip:** Invite expired or lost? Tap **Send the invite again** on their page.`,
    keywords: ["portal", "customer login", "invite", "statement", "invoices", "pay online", "account", "buyers"],
    pages: [],
    roles: ["owner", "manager", "sales"],
    order: 2,
  },

  // ——— Payments and wallet ———
  {
    slug: "online-payments-and-wallet",
    title: "Take payments online and use your wallet",
    summary: "Customers pay by card or transfer; the money lands in your Fowlex wallet, less the charges.",
    category: "payments",
    body: `With online payments on, customers pay invoices by card, bank app, USSD or transfer through Paystack. The money lands in your Fowlex wallet. You pay suppliers and staff from it, or withdraw it to your bank.

![The Wallet page with what's in the wallet, what can be spent and the transactions](/help/shots/wallet.webp)

## Turn it on

1. Go to [Settings](/settings) and tap **Payments**.
2. Under **How customers pay you**, choose **Online, through Fowlex**.
3. Add the bank account withdrawals go to and set a withdrawal PIN in the wallet.

## Read your wallet

1. Open [Wallet](/wallet).
2. **In the wallet** is everything there. **Held** is money on its way out. **Can be spent** is what's free to use.
3. **In this month** is after charges; **Out this month** is with charges.
4. **Transactions** lists every movement with its charges and the balance after it. Choose **Days**, **Kind** or **In or out** to narrow it.

To add money, tap **Top up**: say how much, then **Bank transfer** or **Card**. Read the sentence, then tap **Get the account** (copy it into your bank app and tap **I've sent it**) or **Pay by card**.

> **Tip:** Before anyone pays, Fowlex shows the split: the amount, Paystack's fee, any Fowlex charge, and what you get.`,
    keywords: [
      "wallet",
      "online payments",
      "paystack",
      "card",
      "transfer",
      "money",
      "balance",
      "top up",
      "charges",
      "pos",
    ],
    pages: ["/wallet", "sheet:top-up"],
    roles: ["owner", "finance"],
    order: 1,
  },
  {
    slug: "withdraw-money",
    title: "Withdraw money to your bank",
    summary: "Move money from your Fowlex wallet to the business's own bank account, with your PIN and a code.",
    category: "payments",
    body: `Withdrawals go only to the business's own bank account, checked with the bank.

## Before your first withdrawal

1. Open [Wallet](/wallet). Under **Withdraw**, tap **Add the account** and add the business's bank account. You confirm with your password and a code from your email.
2. Tap **Set a PIN** and choose six numbers. Don't use your birthday or 123456.

## Withdraw

1. On [Wallet](/wallet), tap **Withdraw**.
2. Enter the **Amount**. The hint shows how much can be withdrawn now.
3. Check the charges shown under it.
4. Type your **Withdrawal PIN**.
5. Tap **Email me a code** and type the **Code from your email**.
6. Tap **Withdraw ₦…**.

It shows under **Withdrawals** as **On its way** until the bank confirms. If it doesn't go, the money comes back to the wallet.

Owners can tap **Change** to let finance withdraw, or to need another owner's approval above an amount.

> **Tip:** Changed the bank account? For safety, withdrawals wait a little while before they start.`,
    keywords: ["withdraw", "withdrawal", "cash out", "bank", "transfer", "money", "pin", "payout", "wallet"],
    pages: ["sheet:withdraw"],
    roles: ["owner", "finance"],
    order: 2,
  },

  // ——— Payroll ———
  {
    slug: "run-payroll",
    title: "Pay your staff each month",
    summary: "Work out everyone's pay from salary, attendance, batches and advances, approve it and pay.",
    category: "payroll",
    body: `Payroll works out each month's pay for you, from what each person earns, the days they came and any advances.

![The Payroll page with the button to work out this month's pay](/help/shots/payroll.webp)

1. Open [Payroll](/payroll) and tap **Work out December's pay** (or the month you need).
2. Fowlex asks **Pay everyone as usual?** and shows each person's pay and the total.
3. All as usual? Tap **Yes, pay everyone as usual**. Someone's pay is different? Tap **No**, tap the person, and choose **A bonus**, **Take something off** (with what it's for) or **Not paid this month**. Tap **That's everyone, next** when done.
4. Check the sentence and tap **Approve ₦…**. Only an owner approves pay.
5. With online payments, Fowlex then shows who gets paid and the charges. Tap **Send ₦…**: each person gets one transfer from the wallet.

Anyone with **No bank account: pay in cash** is paid by hand. Payslips are emailed when paid.

## Advances

1. Open [People](/people) and tap the person, then **Give an advance**. Or tap **Give an advance** on People and choose who; someone not added yet is **Add a new person** at the end (their name, job and pay).
2. Type **How much**, then choose how they got it: **Cash**, **Transfer**, or **Send it now with Paystack**.
3. Choose how many months it's paid back over, and from which month's pay.
4. Check the sentence and tap **Save**. The day and what it's for are under **More detail**.

Payroll takes it back from their pay by itself.

> **Tip:** If the wallet doesn't cover everyone, top it up first. Everyone stays owed until then.`,
    keywords: ["payroll", "salary", "wages", "pay staff", "payslip", "advance", "loan", "money", "transfer", "workers"],
    pages: ["/payroll", "sheet:pay-run", "sheet:advance"],
    roles: ["owner", "manager", "finance"],
    order: 1,
  },
  {
    slug: "people-and-attendance",
    title: "Add your workers and mark attendance",
    summary: "Keep who works on the farm, how they're paid and their bank account, and tick who came each day.",
    category: "payroll",
    body: `[People](/people) is everyone who works on the farm, whether or not they use Fowlex. Payroll pays them from here.

1. Open [People](/people) and tap **Add someone**.
2. Type their **name**, then tap their job, like **Farm hand** (or type it).
3. Type their pay and tap **A month**, **A day** or **A batch**. Paid per batch? Tap the batches they look after.
4. Type their **phone**, or tap **No phone, next**.
5. Check the sentence and tap **Add …** with their name. Open **More detail** first to add their **Bank account for their pay** (so payroll can pay them by transfer), **Email** (for payslips) and **Started on**.

## Attendance

For people paid by the day:

1. Open [People](/people) and tap **Attendance**.
2. Choose the day. Tap who came, or **Everyone came**.
3. Tap **Save attendance**.

Payroll counts the days ticked. Farm hands who sent the daily log are ticked as came.

> **Tip:** Someone left? Open them, tap **Edit details**, then **Left the farm**. Their history stays.`,
    keywords: [
      "people",
      "staff",
      "workers",
      "employees",
      "attendance",
      "register",
      "daily pay",
      "salary",
      "bank",
      "farm hand",
    ],
    pages: ["/people", "sheet:add-person"],
    roles: ["owner", "manager", "finance"],
    order: 2,
  },

  // ——— Money and reports ———
  {
    slug: "record-an-expense",
    title: "Record money you spend",
    summary: "Record stock you buy and every other cost, paid or owed, with a receipt if you have one.",
    category: "reports",
    body: `Every naira the farm spends goes in [Expenses](/expenses): feed, drugs, fuel, transport, repairs. Then your profit is right.

![The Spend money sheet with what kind of spending, amount and how it's paid](/help/shots/spend-money.webp)

1. Open [Expenses](/expenses) and tap **Spend money**.
2. Under **What kind of spending**, choose **Buy stock** (it goes into the store) or **Other expense**.
3. For stock, add each item, **How many** and the price. For anything else, tap a category under **What for**, then enter the **Amount** and **For** (like Feed from Ibadan).
4. Choose who was paid, and a batch under **For batch** if it's for one batch only.
5. Under **How is it paid?**, choose **Already paid** (cash, your own transfer or POS), **Pay later** or **Pay now with Paystack**.
6. Add a photo of the **Receipt** if you have one. Tap **Save**.

Tick **Repeats every month** for rent or salaries that come every month.

## Approvals

Expenses above your approval limit wait under **Waiting for your approval** until an owner taps **Approve**.

> **Tip:** **Categories and budgets** lets you set a monthly budget for each category and see how you're doing against it.`,
    keywords: ["expense", "spend", "cost", "receipt", "money", "cash", "transfer", "pos", "fuel", "transport"],
    pages: ["/expenses", "sheet:expense"],
    roles: ["owner", "manager", "finance"],
    order: 1,
  },
  {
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
  },
  {
    slug: "forecasts",
    title: "See what the coming months may bring",
    summary: "What the farm is likely to earn, from the batches growing now and the trend so far.",
    category: "reports",
    body: `[Forecasts](/forecasts) looks ahead: what the growing batches should sell for, and where income and profit are heading.

1. Open [Forecasts](/forecasts).
2. The top cards show **Income, next 3 months**, **Profit, next 3 months**, **Paid back** (when everything spent is earned back) and **Growing batches**.
3. **Profit added up** shows each month's profit added to the ones before, so far and ahead.
4. **Batches heading to sale** shows each growing batch, when it sells and what it should bring in.
5. **How the forecast did** checks each month's forecast against what really happened.
6. Tap **What if…** to try a plan before you commit, like a bigger batch or a higher feed price.

The forecast starts after your first whole month. Until there are six months behind it, it's marked **Low confidence**: a rough guide.

> **Tip:** Add your prices on [Sales](/sales) so Fowlex can work out what your growing batches will sell for.`,
    keywords: [
      "forecast",
      "prediction",
      "future",
      "projection",
      "what if",
      "plan",
      "profit",
      "income",
      "trend",
      "break even",
    ],
    pages: ["/forecasts"],
    roles: ["owner", "manager", "finance"],
    order: 3,
  },

  // ——— Billing ———
  {
    slug: "plan-and-billing",
    title: "Manage your Fowlex plan and billing",
    summary: "See your plan and what you use, change plan, add a card and download your Fowlex invoices.",
    category: "billing",
    body: `Everything about what you pay Fowlex is in one place: Settings, then Billing. Only owners see it.

1. Go to [Settings](/settings) and tap **Billing**, or open [Billing](/settings/billing).
2. **Your subscription** shows your plan, its **Status**, when it renews or the trial ends, and the **Next charge**.
3. Under **Included**, see what your plan includes. The meters show how much of its limits you use: farms, team, houses and batches.
4. To change plan, go to **Plans** and choose **Monthly** or **Yearly** under **How often you pay**. On a plan, tap **Upgrade to …**, **Downgrade** or **Choose …**. Check **Due today** and tap **Confirm the change** (or **Pay ₦…**).
5. Tap **Add a card** so renewals are paid by themselves. Paystack checks it with ₦50 and gives it straight back.
6. **Payments** lists every payment to Fowlex. Download each invoice from there.

A smaller plan starts at your next renewal. A bigger one starts now, and you pay only for the days left.

> **Tip:** If a payment fails, Fowlex tries your card again. Everything you recorded is kept, even if the account becomes read-only.`,
    keywords: [
      "billing",
      "plan",
      "subscription",
      "pay fowlex",
      "card",
      "upgrade",
      "downgrade",
      "trial",
      "invoice",
      "price",
    ],
    pages: ["/settings/billing"],
    roles: ["owner"],
    order: 1,
  },

  // ——— Team ———
  {
    slug: "invite-your-team",
    title: "Invite your team and choose their roles",
    summary: "Bring in managers, finance, sales and farm hands. Each sees only what their work needs.",
    category: "team",
    body: `Each person signs in with their own email and password. What they do decides what they see.

![The Users page in Settings with the team and the Invite someone button](/help/shots/team.webp)

1. Go to [Settings](/settings) and tap **Users**.
2. Tap **Invite someone**. Fowlex asks one question at a time.
3. **What's their email?** Type it and tap **Next**.
4. **What do they do?** Tap **Farm hand**, **Manager**, **Sales**, **Accounts** or **Partner** (see below). What most of your team does is marked **Usually this**.
5. **Which farms do they work on?** Only asked when you have more than one farm: **Every farm**, or **Only some farms** and tick them.
6. Read the sentence, like "Invite musa@example.com as a farm hand, on every farm.", and tap **Send the invite**. The link works once, for seven days.

## What each one can do

- **Partner** (an owner): everything, including payouts, approvals, payroll runs and settings.
- **Manager**: runs the farm day to day: batches, stock, sales, expenses and payroll drafts.
- **Accounts**: keeps the books and sees everything about money.
- **Sales**: customers, contracts, sales and invoices.
- **Farm hand**: logs the daily numbers and sees batches and stock. No money.

To change someone later, tap the **…** next to them for **Make manager** (or another role), **Change farms** or **Turn off account**. Invites not yet used show under **Waiting to join**, where you can **Resend invite**.

> **Tip:** Farm hands without email can still be added to [People](/people) for payroll and attendance.`,
    keywords: ["team", "invite", "users", "staff", "manager", "roles", "access", "permissions", "workers", "login"],
    pages: ["/settings/users", "sheet:invite"],
    roles: ["owner"],
    order: 1,
    popular: true,
  },

  // ——— Settings ———
  {
    slug: "business-settings",
    title: "Change your business details",
    summary: "Your business name, invoice numbering, VAT, bank account, approval limit and houses.",
    category: "settings",
    body: `[Settings](/settings) holds the details that appear across Fowlex: on invoices, receipts, payslips and reports. Only owners can change them.

1. Open [Settings](/settings). You land on **General**: your answers in small groups (**Business**, **Invoices**, **Approvals and pricing**, **Houses and biosecurity**).
2. Tap the one to change, like **Days customers have to pay** or **VAT**. Fowlex asks just that question.
3. Answer it and tap **Save**. Nothing else changes.
4. **Bank account customers pay into** asks three short questions: the bank, the account number, and whose name is on it (your business's, unless you say).

## Add a farm or a house

- **Farms** → **Add farm**: its name, the state it's in (where your other farms are, to start with), and where it is. Read the sentence and tap **Add**.
- **Houses** → **Add house**: its name (tap the next number, like **House 3**), how many birds it holds, and how they're kept. Ventilation, the floor area and notes are under **More detail**.
- Tap a farm or a house to see its answers; tap one to change it.

## Other settings

- **Brand**: tap **Change your colours**, then choose Fowlex's own, a ready theme or your own colours, and see how they look before you save.
- **Payments**: how customers pay you.
- **Users** and **Billing**: your team and your Fowlex plan.

> **Tip:** **Audit log** shows who changed what and when, record by record.`,
    keywords: [
      "settings",
      "business name",
      "invoice number",
      "vat",
      "bank account",
      "houses",
      "farms",
      "logo",
      "brand",
      "details",
    ],
    pages: ["/settings", "sheet:farm", "sheet:house"],
    roles: ["owner"],
    order: 1,
  },
];
