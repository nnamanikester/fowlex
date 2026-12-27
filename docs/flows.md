# Guided flows

Every form in the business app is becoming a guided flow: one question a screen, simpler than the
daily log. This page says how they work and how bulk purchases are shared. Phase 15.

## The rules

- **Ask only what Fowlex can't work out.** Today is the day unless they say otherwise. The only
  batch growing is the batch. The last supplier, price, way of paying (and, for running costs, the
  category) is chosen already and marked "Usually this", one tap to change. A question with nothing
  to choose from isn't asked (no supplier question with no suppliers saved).
- **One decision a screen, big answers.** Buttons, counters and bag levels; a number pad only for
  numbers. Money is asked as what it all cost, never a price per unit.
- **It ends on one plain sentence to confirm**: "Bought 4 sachets of Amprolium from Feed mill for
  ₦6,000 on 20 Nov, paid in cash." Then Save.
- **Rare fields sit behind "More detail"** on the confirm step (a batch, a receipt, notes, who was
  paid when they aren't a saved supplier). What a flow can't do yet opens the full form, filled in
  with the answers so far.
- **Never promise a total before the path is chosen.** Progress says "Step 1" until the answer that
  decides the path is given, then "Step 2 of 7" for that path, so the count never jumps.
- **Never offer what can't be done.** A payment the business can't make (Pay now with Paystack with
  no online payments, no owner, or no checked bank account) isn't shown at all.
- **Say amounts the way people do.** Bags to the nearest quarter ("about 13¾ bags", "half a bag",
  "About ¼ left"); only the words round, the stored value doesn't (`bagWords`, `bagLevelLabel`).
- **Back keeps every answer.** Answers live in the flow's state, not in the screen.
- **Motion is onboarding's**: CSS only, under 350ms, a fade with reduced motion
  (`src/lib/onboarding/motion.ts`, "Onboarding motion" in `globals.css`).

## The kit (`src/components/flow`)

- `useFlow(order)`: where the flow is, `go`, `back`, the step's place. The order is worked out from
  the answers each render, so answers add and skip steps.
- `FlowSheet` (a flow in a sheet: progress, the step sliding in the way it moved, the bar),
  `FlowProgress`, `FlowStep`, `FlowBar` (Back, the one main button, what stops it going on),
  `nextAction`, `ConfirmSentence`, `FlowDone` (saved, or kept on the phone with no signal),
  `MoreDetail`.
- Steps: `ChoiceStep`, `YesNo`, `CountStep` (with `quick` counts a tap each), `AmountStep` (naira, with the usual amount a tap
  away), `PickStep` (a person, an item or an expense; searchable from six), `DayStep` (Today,
  Yesterday, a day that matters such as the day it ran short, or another day; `ahead` for a day to
  come: Today, Tomorrow, or another day from today), `TextStep` (a name or a phone number, big, Enter
  going on), `Usually`, and
  `Question`, `Choice`, `Count`, `BagLevel` from the simple screens.
- One-question cards (`one-question.tsx`) for what's set once and changed rarely: `Answers` (a group of
  answers under a heading) and `AnswerRow` (one answer, a tap to change it; views only while the
  business can't change things), and `QuestionSheet` (one question in a sheet, then Save; Back to
  where it was opened from).
- Words: `naira()`, `dayWords()` and `unbroken()` (`src/lib/flows/words.ts`): "₦10,000", "20 Dec",
  and a code such as INV‑2026‑0006 with non-breaking hyphens, so it never splits across lines.

## Add it where you need it (19.1)

A flow that picks a customer or a supplier can add one without leaving it.

- **"Add" is the last answer of the pick** (`PickStep`'s `add={{ kind: "customer", onAdded }}`): "Add
  “Mama Ngozi” as a new customer" with a name typed in the search, "Add a new customer" without (and
  the only answer when none are saved). It isn't offered when what's typed is already on the list,
  or to a role that can't save one.
- **It runs inside the same sheet**, as nested steps, never a second sheet on top. `FlowSheet` is the
  frame: the flow that asked stays mounted underneath, hidden, so its answers and the words typed in
  its search are there when the add is done or left. The add's own progress shows under "Adding a
  customer", its bar takes the footer, and Back from its first question returns to the pick.
- **It asks only what's needed.** A name typed in the search isn't asked again: adding "Mama Ngozi"
  is one screen, her phone and the sentence.
- **Done, the new record is chosen** and the flow goes on at its next question (`useAdded` keeps it
  in the flow's list until the page's own list comes back); the page is refreshed so every list
  shows it.
- **No signal:** see "Added offline, used offline" below.
- **The flow host** (`src/components/flow/host.tsx`, in the dashboard shell) holds the add flows by
  kind (`ADD_FLOWS`: customer and supplier so far) and the permission that saves each.
  `useFlows().open(kind, { prefill, onDone })` opens one on its own from any screen and hands the new
  record back. A new kind is its record in `AddRecords` (`frame.tsx`), its flow taking
  `AddFlowProps`, and its entry in `ADD_FLOWS`.
- Wired so far: customers in Write a contract, New order and Sell now (someone walking in stays the
  first answer; "Who is buying?" is now asked whenever a customer can be added), and suppliers in
  Spend money, Record the purchase and Equipment bought. Billing a customer isn't: it lists only
  customers with delivered orders to bill, which a new one can't have.
- **Items, houses, people and batches (19.2).** Each asks the fewest questions:
  - an item (`inventory.write`): its name, its kind (the unit follows), and for kinds the store
    counts (not feed, which the log asks about on its own) whether it's counted or logged every day
    (`logDaily`). In Spend money's "What did you buy?" it replaces the full form's "Something not in
    the store yet", which stays for a role that can't add items.
  - a house (`settings.manage`): its name and how many birds it holds (`AddHouseFlow quick`; how
    they're kept is the farm's usual). In "Which house?" of Chicks go in and Book chicks, which with
    no houses now adds the first instead of stopping.
  - a person (`people.write`): their name, job and pay (the pay is what an advance comes back out
    of, so it can't wait); the phone is left for their page. In Give an advance, now also on People,
    where it first asks who.
  - a batch (`batch.write`): Book chicks, or Chicks go in with `prefill: { mode: "place" }`, loaded
    from `/api/batches/chicks` (`chicksOptions`). The daily log with no birds offers Chicks go in.
  - One add at a time: an add's own picks don't offer to add again (a house inside a batch added
    inside something else would lose the batch). A batch opened on its own from the host can add
    its house.
  - Not wired, on purpose: a batch in the log, health, usage and sale pickers (those need birds
    already in a house), items in health (a drug not stocked is "Not in the store"), and people in a
    pay run (its lines are worked out from who works here when it's made).

## Open any flow from anywhere (19.3)

Recording an expense, writing an invoice and writing a contract open over the page you're on
(`useFlows().open`), start from what that place knows, and leave you there when done, the page
fetched again so the new record shows.

- Registered in `ADD_FLOWS`: `expense` (`expense.write`), `invoice` (`invoice.write`), `contract`
  (`contract.write`). Each loads what its own page would have given it from `/api/flows/[kind]`
  (`src/lib/flows/options.ts`) and shows a quiet loading sheet meanwhile.
- Where: a customer's page (**Write an invoice**, **Write a contract**: the customer chosen); a
  batch's Costs (**Record an expense**: `defaults.batchId`, so More detail shows the batch); Today's
  "Needs you" (stock running low opens Spend money for stock, the item chosen when there's one and
  one farm: `Need.open`, `NeedRow`); and the command menu (**Record an expense**, with the batch in
  view; **Write an invoice**; **Write a contract**), each only for a role that may.
- An expense paid now through Paystack goes on to its pay step before closing (`useSpending`'s
  `onRecorded`); the full form and equipment, when the flow hands over, open in the same place.
- Outside the shell's host (tests, a page that isn't in it) each button opens its flow as before.

## Added offline, used offline (19.4)

A customer, supplier, item, house or person added with no signal is kept on the phone, and whatever
uses it is kept after it; both land in order when the signal is back.

- **Ids made on the phone.** The add flow makes the record's id on the device (`newObjectId`,
  `src/lib/offline/object-id.ts`) and sends it as `id`. The server takes it as the `_id` when it's a
  valid ObjectId nobody has (`clientId`, `src/lib/offline/client-id.ts`): sent again, it's the same
  record; a bad id is 400 `invalid_id`; one another record has (another business's too) is 409
  `id_taken`, and the tenant guard never shows that record. Customers, suppliers, items, houses,
  people, contracts and advances take one (19.4b for items, houses, people and advances).
- **In order.** The add saves through the outbox (`sendOrKeep`, with `adds`); the record handed back
  carries `queued` (its request id). What uses it (a contract, an order, a sale, spending, a
  purchase, equipment, spending on a new item, chicks into a new house, an advance for someone
  new) saves with `after: [{ requestId, field }]` (a path for a field inside a list: `lines.0.itemId`): kept on the phone while the add is
  there, even with a signal, and sent after it. The outbox sends oldest first and skips anything
  whose `after` is still on the phone (waiting, or refused).
- **Refused.** An add the server refuses (a name already taken) stays under **Not sent**, saying
  plainly why and what's waiting: "Mama Ngozi wasn't saved: there's already a customer called Mama
  Ngozi. The contract for Mama Ngozi is waiting." The reason is worded from the refusal's code
  (`refusalReason`, `src/components/shell/stuck-add.tsx`), never the server's own sentence. **Change the name** sends it again with the same id, ahead of
  what waits (`retry`); **Use the customer already there** puts that one's id into what waits and
  sends it (`sendWithInstead`).
- **Money stays online.** Paystack, codes, PINs and a person's bank account (checked with the
  bank) still need a signal: a sale to a buyer added
  offline can't be paid by transfer until they're in, and a supplier added offline has no checked
  bank account to pay. A contract's signed copy needs a signal to go up.

`src/components/flow/flows.test.ts` lists every screen in the business app that takes data in (a
sheet or a form that sends it). Each is a flow (it uses the kit) or is named there with why not yet.
The list only shrinks; one that becomes a flow must come off it.

## The flows so far

- **The daily log** (`src/app/(dashboard)/log/_components/simple-log.tsx`): with one batch growing it
  isn't asked. "Was everything normal?" Yes goes to what's due (eggs for layers, the feed when the
  farm logs one every day, vaccines due), then the check and Save. Medicine, other things the farm
  logs every day, a weight and a note are asked when something happened, or from "More detail" on
  the check. What's counted in the store isn't asked ([stock-and-counting.md](stock-and-counting.md)).
  It saves through the outbox; offline it's kept on the phone ([offline.md](offline.md), "The daily log").
- **Record the purchase** (the "Used but never bought" warning, `record-purchase.tsx`): first "Did
  you already record what you spent on this?"
  - Yes: choose the expense (the farm's own or shared, last 90 days, "₦10,000 · Drugs and vaccines ·
    20 Dec"), and the item is attached to it with the quantity used and no price (below). The
    expenses that fit the item come first (`fitsItem`: its category is the one that kind of stock
    counts as, a farm's own "Vet" category for drugs, or it already bought that kind), with "Show
    all expenses" for the rest. Each reads "₦10,000 · 24 Dec" over "Drugs and vaccines · Agro Vet
    Store · EXP-2026-0026". Once attached: "Amprolium is now part of EXP-2026-0026 (₦10,000, drugs
    and vaccines). Its share: ₦10,000 for 4 sachets, ₦2,500 each."
  - No: how many (the missing amount to start with), what it all cost, from whom (usually the last
    supplier), paid or still owed, the day (the day it ran short to start with), then the sentence.
    Saved as a stock purchase through the expense service, the line given as a total
    (`totalKobo`; the price for one is it ÷ quantity, rounded, and the line counts at the total).
- **Spend money** (`spend-flow.tsx`): "What was it for?" Stock (the item, how many, what it all
  cost), a running cost (the category, how much), or equipment (its own flow, below: its life and
  depreciation). Then who was paid, paid or owed (including Pay now with Paystack, to a saved
  supplier with a checked account, for owners with online payments: saved owed and handed to the
  pay step), the day, the sentence. "More detail": what exactly, who was paid, the batch or the
  hatchery, a receipt photo, notes, repeats monthly. The full form (`spend-sheet.tsx`) is still
  there for several items at once, delivery, a new item and a bank account typed in; equipment opens
  its own flow (below).

- **The store** (15.6, `src/app/(dashboard)/inventory/`, words and order in `src/lib/inventory/flow.ts`
  and `src/lib/assets/flow.ts`). Amounts are asked the way Phase 14's counts will ask them: bags as
  the full bags and how full the open one is (`AmountOf`, `stock-steps.tsx`), anything else with a
  counter. Money is what it all cost (`totalKobo`), never a price for one.
  - Add an item (`add-item-flow.tsx`): its name, what kind it is (chosen already when the name says,
    "Starter feed" is feed), and the sentence: "Starter feed goes in the store as feed, counted in
    25 kg bags." The unit follows the kind (`unitFor`): feed in 25 kg bags, litter and charcoal in
    bags, drugs in sachets, vaccines in vials, liquids by the litre. While every farm is in view it
    first asks whose store. How it's counted, a reminder level, a drug's withdrawal days and notes
    are "More detail". Fixing an item already there is the full form (`item-sheet.tsx`).
  - Count one item (an item's Count stock): how many are there; fewer than the store showed comes off at
    once; more asks where it came from (bought: what it all cost, paid or owed, into spending; or
    miscounted). The store's own figure isn't shown, so the count is what's there. The day and notes
    are "More detail". The first count of an item with no history (Opening stock) asks what's on the
    shelf, what it all cost, paid or owed, and the day it was bought.
  - Record usage: how much, which batch (not asked with one growing; "More detail" can say the whole
    farm), the sentence. Move to another farm: which farm (not asked with one other), how many (never
    more than the store has), the sentence. Count, use and moves go through the outbox.
  - Check a store count someone sent (`counts-to-check.tsx`): what differs, then put the stock right
    or throw it away; each thing found over what the store showed asks where it came from, and when bought,
    what it all cost and paid or owed. The store count itself (`/inventory/count`) is one screen of
    what's left since Phase 14.2 ([stock-and-counting.md](stock-and-counting.md)): a named exception
    to one question a screen, so a weekly count takes under a minute.
  - Equipment bought (`equipment-flow.tsx`, from Buy equipment, Add what you already have, and Spend
    money's Equipment): what it is, what it cost, how long it lasts (the kind's usual life chosen),
    from whom (with suppliers saved), paid or owed, the day, then the sentence with what it costs a
    month. A name is asked only for "Other"; otherwise it's "More detail", with who was paid and what
    it's worth at the end. Sold or scrapped (`dispose-flow.tsx`): which, what it sold for, the day.
    Fixing a piece is the full form (`asset-sheet.tsx`).
- **Chicks go in and Book chicks** (`src/app/(dashboard)/batches/_components/chicks-flow.tsx`, one
  flow for both): the farm while every farm is in view, then which house (only the empty ones; "Show
  the houses with birds in them" for the rest), how many (the chicks paid for last time to start
  with), "Same as last time?" (the last batch's hatchery and price, one tap: "Yes: Zartech, ₦850 a
  chick"), the pick-up day for a booking (Tomorrow, In 2 days, In 3 days, another day), paid or owed
  (Pay now with Paystack only when it can work), then the sentence. A farm's first batch is asked what
  the chicks are for, the breed, the hatchery and the price instead. Chicks are priced by the chick,
  as hatcheries quote them, with the total said beside it. The kind, breed and targets come from the
  last batch (its targets for that kind); they, the day they arrived, dead on arrival, free extras,
  their age and notes are "More detail"; a layer flock kept with cocks opens the full form
  (`batch-sheet.tsx`, also the form for editing a batch). Saving records the chicks' expense with it.
- **Chicks picked up** (`pickup-flow.tsx`): how many came (the chicks paid for, to start with; fewer
  is said as what the hatchery owes), the day (Today, Yesterday, the day booked), the sentence. The
  booked house is kept; changing it, dead on arrival and free extras are "More detail".
- **Close a batch** (`batches/[id]/_components/close-flow.tsx`): one question, the day the house was
  emptied (not asked when the last record is today's), then the sentence of where every bird went.
  Birds not accounted for stop it before any question, with the link to log them.
- **The hatchery** (`hatchery/_components/`): Set eggs (`set-eggs-flow.tsx`) asks the flock, the day
  collected and the incubator only when there's more than one to choose, then how many (all that's
  left of that day to start with). Candle (`candle-flow.tsx`): the clear eggs, the early dead, what
  happens to the clears (only when there are some). The move to the hatcher: the late dead, then
  where (only with a hatcher to move to). Hatch (`hatch-flow.tsx`): how many hatched, how many culled,
  where the good chicks go (for someone who can place a batch), then for a new batch what they're for
  and the house. The eggs that didn't hatch are worked out (the eggs still in less the chicks) and the
  breed is the flock's (`setChoices` gives each flock's breed); both are "More detail".
- Each of these sheets has "How this works" (`sheet:chicks-in`, `sheet:pick-up`, `sheet:close-batch`,
  `sheet:set-eggs`, `sheet:candle`, `sheet:move-eggs`, `sheet:hatch`, and `sheet:book-batch`), listed
  by the book-a-batch, follow-a-batch and hatchery guides; migration `2027-01-05-batch-guides`
  refreshes those guides where staff haven't edited them.

- **People and pay** (15.7; `people/_components/add-person-flow.tsx`,
  `people/[id]/_components/advance-flow.tsx`, `payroll/_components/pay-run-flow.tsx` and
  `change-pay-flow.tsx`; the order and words in `src/lib/people/flow.ts` and `src/lib/payroll/flow.ts`):
  - **Add someone**: their name, their job (a tap for Farm hand, Supervisor, Security, Driver or
    Cleaner, or typed; may be skipped), their pay (the amount, and a month, a day or a batch, with the
    batches a per-batch worker looks after on the same screen), their phone (or "No phone, next"),
    then the sentence ("Add Ade Bello as farm hand, on ₦60,000 a month. Phone 0803 123 4567.") and
    "Add Ade". "More detail": the bank account for their pay, email, the day they started (today
    unless changed), address, next of kin and notes. Changing someone later, marking them as left and
    giving them a login stay on the person's page (`employee-sheet.tsx`).
  - **Give an advance** (from the person's page, so who is known): how much, how they got it (Cash
    or Transfer, the last one marked; "Send it now with Paystack" only with their checked bank
    account, online payments and the right to pay, which goes on to the wallet's pay step as
    before), over how many months (1, 2, 3 or 6, each with what comes off a month), from which
    month's pay (this month's or next), then the sentence. The day and what it's for are "More detail".
  - **The month's pay**: "Work out December's pay" opens it straight away; on a month not yet
    approved, "Pay everyone" does. "Pay everyone as usual?" shows each person's pay and the total;
    Yes goes to the sentence ("Approve December's pay: ₦80,000 to 2 people. ₦10,000 of advances
    taken back. Bola is paid in cash: no bank account.") and Approve: two taps. No asks whose pay is
    different, one person at a time (`ChangePayFlow`: a bonus, something taken off with what for,
    not paid this month, or back to as worked out; saved on the month at once), then "That's
    everyone, next". With online payments and the right to pay, the last step sends it from the
    wallet: who gets what, the charges and the wallet (`payRunPreview`), and Send; nothing is sent
    before. An approved month's "Pay everyone through Paystack" opens that step alone. Tapping a
    person on a month not yet approved opens their `ChangePayFlow`.
  - Attendance stays the tap grid it was.

- **Selling** (15.3; `sales/_components/sell-now-flow.tsx`, `order-flow.tsx`, the shared parts in
  `sale-parts.tsx`, and `invoices/_components/payments-panel.tsx`):
  - **Sell now**: what (birds, eggs, day-old chicks, or birds and eggs; asked only when there's more
    than one to sell), how many (quick counts, never more than are free), who (someone walking in or
    a saved customer, the last one on this phone chosen; not asked with no customers saved), the
    price (asked only when nothing is priced yet or the price list has several; a customer's contract
    sets it, looked up before going on, and a per-kg price asks "Did you weigh them?" with the
    batch's weight as the "about"), how they pay (Cash now, They'll pay later, and Transfer now only
    with online payments and a signal), then the sentence ("Sold 40 birds to someone walking in for
    ₦280,000, paid in cash."). "More detail": the batch, the price, their name or phone, a delivery
    charge, a discount and a note. A walk-in cash sale at the price list is four taps and a count.
    It saves through the outbox as before (`/api/sales/quick`, which now also takes `customerId`,
    `chicks` and `chickPriceKobo`, `deliveryKobo`, `discountKobo` and `notes`); a transfer still turns
    into the bank slip.
  - **A new order**: who (usually the last), what, the batch (when there are several), how many, the
    day it goes (`DayStep ahead`: Today, Tomorrow, another day), the price (the same rule), then the
    sentence with what they already owe against their limit; over it, the server's refusal turns the
    button into "Book it anyway". "More detail": a delivery charge and notes (a discount goes on its
    invoice). Birds from several batches open the full form (`order-sheet.tsx`), which also changes,
    delivers and deletes a booked order. Saved through the outbox as before.
  - **Record a payment**: what's left to pay is the amount chosen, so "How did the ₦34,000 come?"
    (Bank transfer, Cash, POS, the last one marked) then Save is two taps; "They paid only part of
    it" asks how much. The day and the bank's reference are "More detail". Paystack payments land by
    themselves and are never offered.
- **Customers, suppliers, contracts and invoices** (15.8):
  - **Add a customer** (`customers/_components/customer-flow.tsx`) and **add a supplier**
    (`suppliers/_components/supplier-flow.tsx`): two screens, the name, then the phone (may be left
    empty) with the sentence and "Add The Grill Lounge" ("Add The Grill Lounge as a customer, on 0803
    123 4567. They have 14 days to pay an invoice."). "More detail" for a customer: the kind (the last
    one chosen on this phone, else Other), email, days to pay (Settings' to start with), the most they
    may owe, contact person, address, notes. For a supplier: what they supply, their bank account
    (checked with the bank, to pay them through Paystack), email, contact person, address, notes. A
    mistake there opens it; the server refusing the name goes back to the name. Changing one already
    saved, archiving or deleting it stays the full form (`customer-sheet.tsx`, `supplier-sheet.tsx`).
  - **Bill a customer** (`invoices/_components/invoice-flow.tsx`, the invoices page and a customer's
    page): whose (only customers with delivered orders on no invoice, each with "2 orders to bill ·
    ₦150,000", the last billed on this phone marked; from `/api/sales?billable=1`, and with more than
    a page waiting every customer is offered and the one chosen gets their own), then their orders,
    every one ticked, with the sentence ("Bill The Grill ₦150,000 for 2 orders, and email it to
    grill@x.ng.") and Send the invoice: two taps for all of them. With no email for the customer the
    button is "Save the invoice" (a draft, to send once there's an email or to share as a PDF).
    "More detail": a discount, the invoice date, a note, and saving a draft to check first. The
    invoice, its VAT, the pay link and Paystack are as they were: the email carries Pay now only
    when the business takes payments online (`takesPaymentsOnline`). An invoice already made (send,
    pay, void, a draft's changes) stays `invoice-sheet.tsx`.
  - **Write a contract** (`contracts/_components/contract-flow.tsx`): four questions before "More
    detail". Who (not asked from a customer's page), the price (the last contract's terms chosen,
    "Usually this", the customer's own last one first, `usualTerms`; each template a tap that fills
    every term; or per kg or per bird typed), how often they take birds, how long (3, 6 or 12 months
    from today, or until another day), then the sentence ("The Grill buys at ₦3,200 a kg, delivered
    every week, for 12 months: 25 Dec to 24 Dec 2027. Each invoice is due in 7 days.") and Make it
    active; "Not signed yet? Save it as a draft" under it. "More detail": the day it starts (the
    length kept), the fewest birds a week or month, days to pay each invoice (the customer's to
    start with), the review date, the signed copy, notes, keeping the terms as a template. A
    contract already written (finish a draft, change, end or delete it) stays `contract-sheet.tsx`.

- **Health** (`health-flow.tsx` on the batch's Health tab, `src/lib/health/flow.ts`), always for that
  batch:
  - A due dose (the programme's Record): "Gumboro (IBD) vaccine for B-2026-05 is due today. Given?"
    Yes, today goes straight to the sentence, so it's two taps. The method comes from the programme,
    the vaccine from the store (1 vial unless they say) when it has one that names it (`vaccineFor`), and
    who gave it is whoever gave the batch's last dose. Another day asks the day (the day it was due
    to start with); Not yet closes. What it cost (when it wasn't in the store), the vials used, the
    method, who and notes are "More detail".
  - Add: "What was given?" A vaccine (which dose, or another vaccine), medicine, or the vet.
  - Medicine: which one from the store (or its name when it isn't there, then what it cost and paid
    or owed), how much, and the days birds can't go for meat, asked only when the item doesn't say.
    The sentence says the day meat can go ("No birds sold for meat for 5 days: they can go for
    meat from 21 Dec."). From the store it comes off stock and the batch carries its cost; bought for
    it, it's the batch's expense.
  - The vet: what they charged (empty for nothing), paid or owed, and what they found; the cost is
    booked under Expenses for the batch. The vet's name is "More detail".
  - Saved through the outbox, so it's kept on the phone with no signal. A record already saved opens
    the full form (`health-sheet.tsx`) to fix or delete it.

## Settings and account (15.9)

Used once or rarely, so nothing here is a long form any more: what's new is a short flow, and what's
already set reads as its answers, each a question of its own to change.

- **Settings → General** (`settings/_components/business-settings.tsx`): the answers in small groups
  (Business, Invoices, Approvals and pricing, Houses and biosecurity). A tap asks that one question
  and saves it with the rest as they were (`PATCH /api/settings`). The farm's bank account is three
  questions (the bank, the number, whose name: the business's unless they say), and emptying the
  bank takes it off. Payment reminders save as they're tapped.
- **Add a farm** (`settings/farms/_components/farm-flow.tsx`): its name, the state (where most of the
  other farms are, "Usually this"), where it is, then the sentence; the daily log time is "More
  detail". A farm's sheet lists its answers, each a question; Close this farm or Open it again.
- **Add a house** (`settings/houses/_components/house-flow.tsx`): its name (the next number free, a
  tap), how many birds it holds (the last house's to start with, quick counts), how they're kept
  (usually as the other houses), then the sentence; ventilation, the floor area (with the size it
  suggests) and notes are "More detail". A house's sheet lists its answers; Delete this house.
- **Invite someone** (`settings/users/_components/invite-flow.tsx`): their email, what they do in
  setup's plain words (`TEAM_CHOICES`: farm hand, manager, sales, accounts, partner; what most of
  the team does is usual), the farms (only with more than one: every farm, or only some, ticked),
  then the sentence and Send the invite. Change farms is one question.
- **Brand** (`settings/brand/_components/brand-form.tsx`): the colours now and the preview, and
  Change your colours: which colours (Fowlex's own, a ready theme, or their own); for their own, the
  main colour (a preset, a code, or the logo's) then an accent (none usually); then the preview and
  the sentence.
- **My account** (`components/account/my-account.tsx`): name and phone a question each, the photo a
  tap. Changing the email is two steps, the new address then the code sent there (nothing moves
  without it; a code already sent picks up there). Changing the password is two steps, the current
  one then the new one with sign-up's meter. A passkey is renamed with one question.
- **Incubators** (`hatchery/_components/incubator-flow.tsx`): its name, the eggs it holds, what it
  does (sets and hatches usually), then the sentence; the equipment it is (the one bought, when
  there's one) and notes are "More detail". Changing one is its answers.
- **Expense categories**: a name, then a monthly budget (none usually). **Monthly repeats**: the
  amount and the day, a question each, and Stop repeating. **The money check's Put right**: only
  what isn't known (what one cost, how it was paid or what Paystack's money was for, the day it was
  bought), then the sentence.
- **Top up the wallet** (`components/wallet/wallet-panel.tsx`): how much, how (the way this phone used
  last is usual), the sentence with who pays Paystack's fee, then Paystack's checkout or the account
  to transfer to, watched until the money lands.
- **Send us a message** (`components/help/contact-form.tsx`): what it's about, a tap, then the
  message and the sentence; a screenshot is "Add a screenshot".

What stays a form, and why, is in the guard test's list: the full forms for fixing a record already
saved, and the security steps (two-step set-up, and a withdrawal's PIN, code and approvals) where a
flow adds nothing. Only the questions in front changed: every check behind them is the same.

## Bulk purchases: attaching stock to an expense

A farm often buys drugs, vaccines and the rest together: "₦10,000 of medication". When the logs
later use some of it that the store never had, Record the purchase → Yes attaches it to that expense
(`attachToExpense`, `src/lib/expenses/attach.ts`, `POST /api/expenses/[id]/attach`; the list is
`GET /api/expenses/attachable`; both need `expense.write`).

- The item becomes a **bulk line** on the expense (`lines[].bulk`), with the quantity and no price.
  The expense's amount never changes. What its bulk lines share is the amount less any priced lines
  and the delivery (`bulkPot`); with nothing left it's refused ("nothing_left").
- **The split** (`shareBulk`, `src/lib/expenses/bulk.ts`): each bulk line's weight is its usual
  price × the quantity attached, the usual price being its last bought price, else its average cost,
  from purchases other than this expense. If any of them has no price at all, the amount is shared
  equally, line by line. Shares are rounded to the kobo, halves up, and what rounding leaves goes to
  the largest share, so they add up exactly. Each line keeps its share (`totalKobo`) and a price for
  one (share ÷ quantity, rounded, for showing).
- **Worked example.** ₦10,000 of drugs. Attach 4 sachets of Amprolium (last bought at ₦1,500): it
  takes all ₦10,000. Attach 2 bottles of vitamins (last bought at ₦500): weights ₦6,000 and ₦1,000,
  so ₦8,571.43 and ₦1,428.57. Attach 2 vials of Lasota, never bought: equal shares, ₦3,333.34,
  ₦3,333.33 and ₦3,333.33. The same item again adds to its line, and everything is shared again.
- **Stock and costs.** Each bulk line is a purchase movement (`bulk: true`) at its share
  (`StockMovement.costKobo`, so the stock's value is the share to the kobo), dated the day the item
  ran short when that's before the expense, so the usage already logged is costed at it. Sharing
  again updates those movements. Batches get the cost as they used the stock (`costSheets`).
- **Nothing counts twice.** An expense with lines counts only its delivery as a cost of its own
  (`COST_OF_EXPENSE`); the rest reaches P&L, batch costs and overhead through the stock used. So the
  ₦10,000 stops being a shared cost the moment stock is attached, and comes back as the stock's cost.
- **What can take it**: approved or waiting for approval (a rejected one can't; its stock comes off
  when it's rejected, as any purchase's), the farm's own or shared (a shared one becomes the farm's),
  not Fowlex's own (fees, chicks, health, pay, subscription), not equipment, and not paid through
  Paystack. Every change is audited like any expense's.
- The expense sheet shows a bulk line as "shared from ₦10,000, about ₦2,500 each".
