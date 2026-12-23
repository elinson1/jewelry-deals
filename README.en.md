[עברית](README.md) | **English**

# Jewelry Deals Manager

A web app for a small business that makes custom jewelry. The owner records every piece sold, from a phone, an iPad or a computer, and sees right away how much it earned.

The interface is in Hebrew, right to left, as the business works in Hebrew.

<p>
  <img src="docs/screenshots/list-desktop.png" alt="Deals list on a computer, with search, filters and totals" width="100%">
</p>

## The business problem

The business sells 50-60 pieces a year, each made for a specific customer. Until now it was run with Excel and WhatsApp, which caused a few problems:

- **No clear profit per piece.** Costs come from several sources (gold, stones, labor, certificates and shipping), some in shekels and some in dollars. Working out the profit means collecting all of them and converting at that day's exchange rate. In practice, it rarely happened.
- **Scattered information.** Photos sat in WhatsApp, stone details (weight, color, clarity) in messages and documents, and prices in a spreadsheet. A simple question like "what did we charge this customer for the ring last year?" was hard to answer.
- **Pricing without a reference.** When a new customer came in, there was no easy way to look at similar past deals and the profit they made.
- **No backup.** The whole history of the business depended on one phone and one file.

## The solution

One system where every piece sold is a complete record: customer, price, costs, gold, stones and photos.

**Fast, accurate recording**
- One form that works well on a phone. Whatever was typed is kept as a draft and is not lost if the page closes.
- Any amount can be entered in shekels or dollars. The official exchange rate is fetched from the Bank of Israel for the deal's date and saved with the deal.
- Stones: several kinds per piece, and a group of identical stones can be weighed per stone or as a whole group.
- Photos taken straight from the phone, up to 10 per piece, with a choice of main photo. Photos are resized in the browser before upload.
- "Another piece from the same sale" opens a new form with the same customer, date and rate.

**Profit at a glance**
- Cost, profit and profit margin are calculated while typing. Gold can be entered per gram, stones per carat or per group, and a referral cost as an amount or a percent of the price. The app warns about a loss or a missing cost.
- The list shows total price, cost, profit and margin for the deals on screen, after search and filters, and each piece's stone weight by type.
- All amounts can be shown in shekels or dollars.

**Customers and referrals**
- Every customer has a card: contact details, how they found the business, all their deals and the profit from them. New customers are created from the deal form, and the app reminds the owner when a phone number is missing.
- Who referred whom: a referral is recorded once and appears on both cards, and the referrer is filled in on the customer's next deal.
- Two cards of the same person can be merged without losing deals or referrals.

**Finding information**
- Pick a customer from a list, or search across customer name, description and notes; filter by several jewelry types and a date range.
- Export the deals on screen to Excel: one sheet for deals and one for stones.

**Keeping the data safe**
- Full backup (data and photos) to a ZIP file, with a reminder when the last backup is getting old.
- A deleted deal goes to a recycle bin for 30 days.
- If the same deal is edited on two devices, the app notices and asks what to do, so one change never silently overwrites the other.

<p>
  <img src="docs/screenshots/deal-phone.png" alt="Deal page on a phone" width="32%">
  <img src="docs/screenshots/form-phone.png" alt="Deal form on a phone, with a group of stones weighed together" width="32%">
</p>

## How I built it

I worked in defined stages, and each stage was approved before moving on to the next. I wrote the code together with Claude Code. The project documents are in Hebrew.

1. **Requirements** ([requirements.md](docs/requirements.md)): conversations with the business owner to understand what they need. I set what goes into version 1 and what is deliberately left out, such as importing past deals and invoicing.
2. **Specification** ([spec.md](docs/spec.md)): screens, fields, validation rules, data model, server API and acceptance criteria.
3. **Choosing a cloud:** a comparison of Cloudflare and Google ([PDF](docs/2026-12-17-cloudflare-או-google.pdf)). Cloudflare was chosen for its built-in sign-in with an email code and no passwords to manage, a server that runs only on request with nothing to maintain, and low-cost photo storage.
4. **Design:** a sketch for desktop and phone ([design-sketch.html](docs/design-sketch.html)), approved before building.
5. **Build plan** ([build-plan.md](docs/build-plan.md)): 14 stages with review stops, and a log that records every decision.
6. **Automated tests throughout:** 175 logic and server tests, and 45 scenarios that run in a real browser at desktop, phone and iPad sizes.
7. **QA by six agents:** each agent tested from a different angle (product, design and accessibility, correctness of the numbers, failures and operations, security, match to the spec), followed by one round of fixes. All findings and what was fixed: [QA report](docs/2026-12-17-דוח-qa.md).
8. **Additions from feedback:** list totals, main photo choice, search in description and notes, group weight for stones, selecting several jewelry types, and customer cards.

### Technical decisions

- **Amounts as whole numbers:** agorot or cents, gold in 1/100 gram, stones in 1/1000 carat. No rounding errors in profit calculations.
- **Exchange rate saved with each deal:** the profit of an old deal does not change when the rate changes. A rate can be typed by hand when the Bank of Israel is unavailable.
- **All or nothing saves:** a deal and its stones are saved in a single statement. Retrying after a network failure does not create a duplicate, because the id is created in the browser.
- **No silent overwrites:** every edit is sent with the version it started from. If the deal changed in the meantime, the server returns 409 and the user decides what to do.
- **Closed by default:** until cloud sign-in is added, the server answers only the local setup and refuses requests from other sites.
- **A backup you can trust:** the restore script checks the checksum of every file in the ZIP and restores only into an empty system.
- **A data model ready for analysis:** linked tables and normalized lists, so analysis and recommendations can be added later.

## Tech stack

| Part | Technology |
|---|---|
| Interface | React 19, TypeScript, Vite |
| Server | Cloudflare Workers, Hono |
| Data | Cloudflare D1 (SQLite) |
| Photos | Cloudflare R2 |
| Tests | Vitest, Puppeteer |
| Excel and backup | fflate (xlsx and ZIP files are written without a heavy library) |

## Project structure

```
src/          The screens (React)
worker/       The server: deals, customers, photos, lists, exchange rate, backup
shared/       Data model, money calculations and validation, shared by server and browser
migrations/   Database schema
scripts/      Local start, test runner and backup restore
tests/        Logic and server tests, and browser screen scenarios (tests/screens)
docs/         Requirements, spec, build plan, QA report and sketches (in Hebrew)
```

## Running locally

Requires Node.js 24 or later.

```
npm ci
npm run dev
```

The app opens at http://127.0.0.1:5180. On Windows you can also double-click `start.cmd`, which installs on first run and then starts the app in the background. It is shut down from the settings or with `stop.cmd`.

```
npm test               # logic and server tests
npm run test:screens   # screen scenarios in a browser (Edge or Chrome)
npm run build          # type check and build
```

## Status

- ✔ Stages 1-12: all version 1 features, QA and additions from feedback.
- ⏳ Stage 13: real use by the business owner, and fixes based on their feedback.
- ☐ Stage 14: deploy to Cloudflare, protected sign-in (Cloudflare Access) and testing on a real phone and iPad.

All data in the project and in the screenshots is sample data.
