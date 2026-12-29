import type { GuideInput } from "../catalog";

export const customersAndContracts: GuideInput = {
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

On a customer's page, **Write a contract** opens right there, for them, and you're back on their page with it listed. You can also search for **Write a contract** from any page.

**More detail**, under the sentence, has the day it starts, the fewest birds they take, the days to pay each invoice, when prices can be reviewed, the signed copy, notes, and keeping the terms as a template.

While it runs, the customer's orders use its price.

> **Tip:** Changes to an active contract go to an owner to approve first.

**No signal?** A customer you add while writing a contract, an order or a sale is kept on the phone with it, and both send by themselves when the signal is back, the customer first. If that name is already a customer, the **Not sent** button at the top says so: change the name, or use the customer already there, and the contract follows.`,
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
};
