import type { GuideInput } from "../catalog";

export const hatchery: GuideInput = {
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
  keywords: ["hatchery", "incubator", "eggs", "setting", "candling", "hatch", "chicks", "doc", "breeders", "fertility"],
  pages: ["/hatchery", "sheet:set-eggs", "sheet:candle", "sheet:move-eggs", "sheet:hatch"],
  roles: [],
  order: 4,
};
