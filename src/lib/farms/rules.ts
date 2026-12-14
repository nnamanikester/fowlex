// Safe for the browser: rules only.

/** What a farm form holds; shared by the form and the server. */
export type FarmInput = { name: string; state: string; address: string };

/** "  South   site " → "South site". */
export const tidy = (text: string) => text.trim().replace(/\s+/g, " ");

/** What's wrong with a farm's details, by field; empty when they're fine. */
export function validateFarm(input: Partial<Record<keyof FarmInput, unknown>>) {
  const errors: Partial<Record<keyof FarmInput, string>> = {};
  const name = typeof input.name === "string" ? tidy(input.name) : "";
  if (!name) errors.name = "Give the farm a name, like South site.";
  else if (name.length > 60) errors.name = "Use at most 60 characters.";
  if (input.state !== undefined && typeof input.state !== "string") errors.state = "Enter the state.";
  else if (tidy(input.state ?? "").length > 40) errors.state = "Use at most 40 characters.";
  if (input.address !== undefined && typeof input.address !== "string") errors.address = "Enter the address.";
  else if ((input.address ?? "").trim().length > 200) errors.address = "Use at most 200 characters.";
  return errors;
}
