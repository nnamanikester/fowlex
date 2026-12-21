// Safe for the browser: data only (the form's choices; the server checks against the same).

export const WANT_CHOICES = [
  {
    value: "walkthrough",
    label: "A free walkthrough",
    hint: "We show you Fowlex on a call and set up your first farm with you.",
  },
  { value: "question", label: "A question", hint: "About plans, payments, moving your records, anything." },
  { value: "partner", label: "Partnering", hint: "Feed mills, hatcheries, vets, banks, associations." },
] as const;

export const FARM_SIZES_LIST = [
  "Under 1,000 birds",
  "1,000 to 5,000",
  "5,000 to 20,000",
  "Over 20,000",
  "Not farming yet",
] as const;
