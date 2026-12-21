/**
 * Who sells Fowlex, as the marketing site shows it (the footer's trust line, the contact page).
 * No street address yet: none is shown until there is one.
 */
export const COMPANY = {
  name: "Fowlex Farms Ltd",
  rcNumber: "10042758",
  phone: "+2348101584839",
} as const;

/** "+2348101584839" as people read it: "+234 810 158 4839". */
export const phoneForPeople = (phone: string) => phone.replace(/^\+234(\d{3})(\d{3})(\d{4})$/, "+234 $1 $2 $3");

/** A WhatsApp chat with a number (any format), for wa.me: digits only, Nigeria's 0 turned into 234. */
export const whatsappLink = (number: string, text?: string) => {
  const digits = number.replace(/\D/g, "").replace(/^0/, "234");
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
};
