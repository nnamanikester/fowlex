import type { GuideInput } from "../catalog";

export const feedAndStock: GuideInput = {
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
3. Check the sentence and tap **Save**.

Feed, shavings, charcoal and the like are never asked per batch. When a bag finishes, say so on the [Daily log](/log) (**Anything from the store today?**), and count what's left now and then.

Buying something that isn't in the store yet? In **Spend money**, tap **Add a new item** at the end of **What did you buy?**: you add it there and carry on with the purchase. With no signal, both are kept on the phone and send by themselves when it's back, the item first.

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
};
