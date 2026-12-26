# Businesses and farms

How a business, its farms and their records fit together, and how the tenant guard keeps each business's records to itself.

A business owns farms; every record carries `businessId`, and its level (`basePlugin` `level`) says
whether it is one farm's (`farmId` required: houses, batches, logs, stock), the business's (no
`farmId`: customers, invoices, staff, settings) or either (`farmId` null when shared: expenses,
assets). Query business records by `businessId`, farm records by `farmId`. The tenant guard
(`src/models/plugins/business.ts`) holds every query to one business: inside a request or
`inBusiness`, queries are narrowed automatically; outside, a filter must pin exact ids. In tests,
sign people in with `actor()` (`src/test/actors.ts`).
