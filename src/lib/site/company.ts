/**
 * Who sells Fowlex, as the marketing site shows it (the footer's trust line, the contact page).
 * No street address yet: none is shown until there is one.
 */
export const COMPANY = {
  name: "Fowlex Farms Ltd",
  rcNumber: "10042758",
  phone: "+2348101584839",
} as const;

/**
 * A Nigerian number as people read it, however it was typed: "+2348101584839", "2348101584839" or
 * "08101584839" all become "+234 810 158 4839". Anything else is shown as it was given.
 */
export function phoneForPeople(phone: string) {
  const digits = phone.replace(/[\s-]/g, "");
  const local = /^(?:\+?234|0)(\d{10})$/.exec(digits)?.[1];
  return local ? `+234 ${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}` : phone;
}

/** A WhatsApp chat with a number (any format), for wa.me: digits only, Nigeria's 0 turned into 234. */
export const whatsappLink = (number: string, text?: string) => {
  const digits = number.replace(/\D/g, "").replace(/^0/, "234");
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
};
