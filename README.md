# GPT Pharm & Meds website

The website for GPT Pharm & Meds, our community pharmacy in Abuja.

It's a React app built with Vite, with a Supabase backend (database, file storage, staff logins and one small server function). Styling is plain CSS, one file per component, and fonts are self-hosted.

**Setting up the backend for the first time?** Follow [supabase/README.md](supabase/README.md). It takes about 20 minutes.

## Running it locally

You'll need Node 20.19 or newer.

```bash
cp .env.example .env   # then fill in the values
npm install
npm run dev
```

Then open http://localhost:5173.

## Pages

| Address | Page | File |
| --- | --- | --- |
| `/` | Home: a short tour with links to everything else | `src/pages/HomePage.jsx` |
| `/services` | Services and how prescriptions work | `src/pages/ServicesPage.jsx` |
| `/products` | Product catalogue, managed from the staff dashboard, with search, sorting and an in-stock filter | `src/pages/ProductsPage.jsx` |
| `/products/:slug` | One product: price, stock, medicine details and others from the same shelf | `src/pages/ProductPage.jsx` |
| `/prescriptions` | Upload a prescription or ask for a refill | `src/pages/PrescriptionsPage.jsx` |
| `/about` | Why we're opening and the standards we keep | `src/pages/AboutPage.jsx` |
| `/visit` | Address, map, hours, delivery and contact details | `src/pages/VisitPage.jsx` |
| `/contact` | Contact form and other ways to reach us | `src/pages/ContactPage.jsx` |
| `/faq` | Questions and answers | `src/pages/FaqPage.jsx` |
| `/account` | Customer sign-up and log in, then their details, addresses, prescription requests and orders | `src/pages/AccountPage.jsx`, `src/account/` |
| `/basket` | The basket and checkout for online orders, once they're switched on | `src/pages/BasketPage.jsx` |
| `/account/reset` | Where customers' password reset emails land | `src/pages/ResetPasswordPage.jsx` |
| `/privacy`, `/terms` | Legal pages | `src/pages/PrivacyPage.jsx`, `TermsPage.jsx` |
| `/staff` | Staff dashboard (login needed). `/admin` redirects here | `src/staff/` |

Every public page shares the same menu, "get notified" sign-up band and footer, which live in `src/components/Layout.jsx`. The staff dashboard has its own layout and is downloaded only by people who visit it.

## The staff dashboard

Log in at `/staff` with an account an admin has invited (see [supabase/README.md](supabase/README.md#adding-staff)). From there your team can:

- **Prescriptions:** see new requests, open the uploaded prescription, call or WhatsApp the customer, move each request through *New → Being checked → Ready → Out for delivery → Completed*, and add notes. Every status change is recorded with who made it.
- **Prescription checks and dispensing:** staff record paper prescriptions brought to the counter ("Record a walk-in"), so online and walk-in prescriptions share one list. A pharmacist lists each medicine as written, with directions and quantity, matches it to a product (quantities are tablets or capsules, not packs), records the prescriber's name and MDCN number, and approves it (with any refills allowed) or rejects it with a reason. Nothing can be marked ready until it's approved. Then a pharmacist dispenses it, taking payment like the till: prescription-only medicines are allowed here, the price uses whole packs first, then strips, then single tablets, stock is recorded as dispensed, and each fill (original, refill 1, ...) is counted against the refills allowed. A part fill, e.g. when stock is short, still uses up one fill. Controlled drugs are blocked until there's a controlled drugs register.
- **Overview** (admins and managers): today's takings, yesterday, the month so far, a chart of the last two weeks, and a list of what needs attention.
- **Reports** (admins and managers): takings by day (with refunds, VAT, cash/card/transfer and cost of goods), products sold with margins, the value of stock on hand at cost and shelf price, and what each member of staff did. Pick any period up to a year, then download as CSV or print. Cost figures depend on cost prices being entered when stock is received; the reports say when some are missing.
- **Notifications** (the bell, everyone): every morning at 7am the dashboard notes stock that's out, low or near expiry, prescriptions that have waited over a day for a pharmacist, and late deliveries. Each person sees only what their role can act on. They can also be emailed (see [supabase/README.md](supabase/README.md#6-email-alerts-optional-recommended)).
- **Messages:** read contact-form messages, reply by email and mark them handled.
- **Customers:** everyone with an account on the website. Find someone by name or phone, see their details, saved addresses and prescriptions, and keep notes for the team (pharmacists, assistants and managers). Prescriptions sent from the same phone number before they had an account are listed as "possibly theirs" to link by hand. Cashiers can look customers up but don't see their prescriptions.
- **Opening list:** see everyone who signed up and download the list as a spreadsheet.
- **Products:** add products with photos and prices, record medicine details (generic name, strength, form, NAFDAC number, classification), say how many tablets are in a pack and what a strip or a single one costs, switch visibility on and off, archive things you no longer stock, and manage categories.
- **Stock:** receive deliveries by batch number and expiry date (full packs plus any loose tablets), count what's already on the shelf, correct counts, put a batch on hold or recall it, and see every movement. The stock page lists what's out, running low, expiring within 90 days or expired. Once a product has stock recorded, its "in stock" label on the website follows the count.
- **Purchase orders:** raise an order with a supplier, add everything that's running low in one click, print it, then receive each delivery batch by batch as it arrives. Orders that won't be completed can be cancelled (nothing arrived) or closed short (part arrived).
- **Till:** scan a barcode or search by name, build up a basket, pick whether each item is a pack, a strip or a single tablet, take cash (with change worked out), card or transfer, and print a receipt. Managers can give a discount with a reason. Stock comes off the batch that expires first. Prescription-only medicines can't be sold here (they're dispensed from the prescription), and pharmacy-only ones need a pharmacist logged in.
- **Website orders:** orders customers place on the website, once online ordering is switched on. Call the customer to confirm (and agree any delivery charge), then mark it packed, send it out if it's for delivery, and take payment when it's handed over, just like the till. If a price has changed since they ordered, the page warns you, because the till charges today's price. Cancelling needs a reason, which the customer sees.
- **Sales:** each day's sales with totals by cash, card and transfer for cashing up, receipt reprints, and refunds (managers only, with a reason). Returned items only go back into stock if whoever gives the refund ticks that the packs are sealed and fit to sell.
- **Settings** (admins): the VAT rate and the line printed at the bottom of receipts. VAT only applies to products marked "VAT applies", since most medicines are exempt, and shelf prices include it. This is also where online ordering is switched on, which needs your PCN licence number for online sales first.
- **Suppliers:** keep contact details, PCN licence numbers, payment terms and usual delivery times for each wholesaler.
- **Team** (admins): invite staff, change roles, switch access off, and choose what each role can do.
- **Activity log** (admins and managers): who changed what and when, recorded by the database.
- **Login and security** (everyone): turn on two-factor login with an authenticator app.

There are six roles: admin, manager, pharmacist, pharmacy assistant, cashier and inventory officer. Each person only sees the sections their role allows, and the database enforces the same rules, so hiding a menu item is never the only lock. See [supabase/README.md](supabase/README.md#adding-staff) for what each role is for.

**Adding a page:** create it in `src/pages`, add a `<Route>` for it in `src/App.jsx`, add it to `navLinks` in `src/content/site.js` if it belongs in the menu, and if it's a public page, add its address to `src/content/pages.js` so it's prerendered and in the sitemap.

The About page's "Why we're opening" section is written in general terms. If you'd like to tell your own story there, that's the place for it.

## Changing details on the site

Almost everything you'll want to change is in **`src/content/site.js`**: address, phone, WhatsApp, email, opening date, opening hours, delivery areas, services, FAQs and so on.

Anything left as `null` is simply hidden, so the site never shows a half-finished detail. A few things switch on automatically once you fill them in:

| Set this in `site.js` | What appears on the site |
| --- | --- |
| `address` | The map and "Get directions" button on the Visit us page, and the address in the footer |
| `openingDate` | The date in the hero, FAQ and sign-up section. From that day on, the site says "Now open", the sign-up band is hidden and the main button becomes "Plan your visit" |
| `phone` | A "Call" button in Visit us, and the number in the footer |
| `whatsapp` | A floating WhatsApp button, plus WhatsApp options on the prescription and contact pages |
| `acceptPrescriptionRequests` | Leave as `null` and the prescription form opens automatically on `openingDate`. Set `true` to open it early, or `false` to pause it |
| `pcnPremisesNumber` | Your PCN premises registration in the footer |
| `social` | Social icons in the footer |

## Launch checklist

Before pointing the domain at the site:

- [ ] Fill in the real `phone`, `whatsapp` and `address` in `src/content/site.js` (or leave them as `null`, never placeholders).
- [ ] Check that `hello@gptpharm.ng` actually receives mail, or change `email`.
- [ ] Set `openingDate` once it's confirmed.
- [ ] Add `pcnPremisesNumber` once the premises licence is issued.
- [ ] Have a lawyer read the [privacy policy](src/pages/PrivacyPage.jsx) and [terms](src/pages/TermsPage.jsx). They're written for the Nigeria Data Protection Act 2023 but haven't been legally reviewed. Update the `UPDATED` date at the top of each file whenever the wording changes.
- [ ] Confirm the claims on the page are true on day one: NAFDAC-registered suppliers only, a pharmacist on duty during all opening hours, delivery to the listed areas, and the health checks listed under services.
- [ ] Check with the Pharmacy Council of Nigeria whether you need any approval to take prescription requests online before you switch the form on. The product catalogue is browse-and-ask only, with no online payment, and prescription-only medicines can never be published on it.
- [ ] Confirm with your accountant whether you need to charge VAT, at what rate, and on which products, then set it under **Settings** and tick "VAT applies" on those products. It starts at 0%.
- [ ] Leave online ordering switched off until the pharmacy holds a PCN licence for online sales. When it does, enter the number under **Settings** and switch it on. Only general-sale and over-the-counter products can be ordered, payment is on handover, and customers need an account.
- [ ] Set up the backend ([supabase/README.md](supabase/README.md)), invite your team, and add a few products.
- [ ] Before letting customers make accounts, set up email sending from your own domain ([supabase/README.md](supabase/README.md#3-logins-for-staff-and-customers)). Supabase's built-in email only sends a handful of messages an hour.
- [ ] Send a test prescription request and a test message through the live site, and check they reach the dashboard (and your inbox, if you set up email alerts).
- [ ] Set the environment variables on your host (see below), including `VITE_SITE_URL`.
- [ ] After launch, add the site to [Google Search Console](https://search.google.com/search-console) and submit `/sitemap.xml`, and set up a Google Business Profile so you show up on Maps.

## Environment variables

| Name | What it's for |
| --- | --- |
| `VITE_SITE_URL` | The live address, e.g. `https://gptpharm.ng`. Used for the canonical link, link previews on WhatsApp and social media, and the sitemap. Without it the site works, but those are left out. |
| `VITE_SUPABASE_URL` | Your Supabase project URL. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Your Supabase publishable key. It's safe in the browser: the database's security rules let visitors add things but never read anything back. **Never** use the secret / service_role key here. |

Put them in `.env` for local work, and in your host's environment settings for the live site. `.env` is in `.gitignore`. If it was committed before, untrack it with `git rm --cached .env`.

## Tests

```bash
npm test
```

This runs three sets of checks without needing a Supabase project:

- **App** (`npm run test:app`): Vitest unit tests for the helpers in `src/`, next to the files they test (`*.test.js`).
- **Database permissions** (`npm run test:db`): loads every migration into a temporary Postgres that mimics Supabase, then tries a few hundred things as a visitor, a random logged-in user and each staff role, including switched-off accounts, two-factor login, the activity log, stock, purchasing, the till, dispensing, reports and notifications. Examples: can a visitor read prescriptions? Can staff change what a customer wrote? Can anyone publish a prescription-only medicine? Run it after any change in `supabase/migrations`.
- **Server functions** (`npm run test:functions`): checks that the notification emails never include names, phone numbers or medicines, that staff invites are validated, and that the medicines API only reads what it should.

## Deploying

```bash
npm run build
```

This creates a `dist/` folder you can put on any static host. Both common hosts are already set up:

- **Vercel:** `vercel.json` handles page routing, security headers and caching.
- **Netlify:** `netlify.toml` sets the build command, and `public/_redirects` and `public/_headers` do the rest.

The build runs in three steps: Vite builds the site, then builds `src/prerender.jsx` for Node, then `scripts/prerender.js` turns each page listed in `src/content/pages.js` into its own HTML file (`about.html`, `faq.html` and so on) with that page's title and description. Search engines and link previews on WhatsApp and Facebook read those directly. Every other address (`/account`, single products) is served `shell.html` and built in the browser. The dashboard has its own copy, `staff.html`, so it can be installed as its own app. The last step also writes `sw.js` (see The app on phones).

Because the public pages are built ahead of time, **trigger a new deploy on opening day** (or whenever you change `site.js`) so they say "Now open". The page corrects itself in the browser anyway, but search engines and link previews only see what was built.

If you change the security headers, change them in both places. If you add anything that loads from another domain (analytics, a chat widget, embedded video), add that domain to the `Content-Security-Policy` header or the browser will block it.

## The app on phones

The site installs on a phone as an app, with no app store involved:

- **Android:** "Get the app" in the menu or the footer, or "Install app" in Chrome's own menu.
- **iPhone and iPad:** open the site in Safari, tap Share, then "Add to Home Screen". Apple doesn't let websites open an install box, so the "Get the app" button shows these steps instead.

The dashboard installs separately as "Pharm Staff", with a darker icon that opens straight on `/staff`. Install it from a page under `/staff`: choose "Install the staff app" on the login page or in your profile menu. Chrome counts `/staff` as part of the public app once that one is installed and stops offering the staff app, so on a device that will have both, install the staff app first. If the public app is already there, remove it, install the staff app, then add the public one back. iPhones take them in any order.

The names, icons and shortcuts are in `public/site.webmanifest` and `public/staff.webmanifest`. If the design changes a lot, retake the pictures in `public/screenshots`, which Android shows in its install box.

**Without a connection,** the public pages still open from a copy kept on the phone, and everything else shows `public/offline.html`. The copy is made by the service worker in `src/sw.js`. It never stores anything from Supabase, so no customer, prescription or stock details are kept on a shared phone. The till and the rest of the dashboard need a connection.

New deploys show up as soon as someone loads a page online. If the service worker ever has to go, don't just delete it, since phones would keep the old one: replace `src/sw.js` with a version that calls `self.registration.unregister()`.

## Where things are

```
src/
  content/site.js       business details, copy, services, FAQs
  components/           shared layout, page sections and form fields, each with its own CSS
  pages/                one file per public page
  account/              the customer account: sign-up, details, addresses, prescriptions
  staff/                the staff dashboard (login, prescriptions, messages, opening list, products)
  lib/                  talking to Supabase, form checks, formatting helpers
  content/pages.js      the public pages that are prerendered and go in the sitemap
  hooks/                page title and description
  prerender.jsx         renders a page to HTML at build time (see Deploying)
  styles/global.css     colours, type scale, buttons, shared layout
scripts/prerender.js    writes the prerendered pages into dist/ after the build
supabase/
  migrations/           the database: tables, security rules, storage buckets, functions
  functions/            notify-staff (alert emails), invite-staff, catalogue (public medicines API)
  tests/                the database permission tests
  README.md             backend setup guide
public/                 icons, social preview image, host config
netlify.toml            Netlify build command
vite.config.js          build settings, sitemap, robots.txt, structured data
```

## How it fits together

- **The website and dashboard** are one React app, built by Vite into plain files. Public pages are prerendered; the dashboard (`/staff`) and customer account (`/account`) are separate downloads that only load when someone visits them.
- **Supabase** holds everything else: the database, logins (staff and customers have separate sessions in the browser, see `src/lib/supabase.js`), uploaded prescription photos and three server functions: emails, staff invites and a public medicines API (see [supabase/README.md](supabase/README.md#medicines-api-optional)).
- **The rules live in the database.** Row-level security decides who can read what, and anything that changes stock, money or a prescription goes through a database function that checks the person's permission first (see [supabase/README.md](supabase/README.md#how-the-security-works-in-one-paragraph)). The website only hides what someone can't use; it is never the only lock.
- **Scheduled jobs** run inside the database with pg_cron: the morning alerts and refreshing which products show as in stock.

## Design notes

- **Colours:** the brand teal `#229991` is used for large shapes. Text and buttons use the deeper `#136b66` so they meet contrast guidelines on white.
- **Type:** Young Serif for headings, Hanken Grotesk for everything else, and IBM Plex Mono only on the prescription label in the hero.
- **Motion:** one entrance animation on the hero bottle. It's switched off for anyone who has reduced motion turned on.
