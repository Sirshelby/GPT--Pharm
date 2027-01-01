# Backend setup (Supabase)

Everything the website stores lives in one Supabase project: the opening list, contact-form messages, prescription requests and their photos, the product catalogue, and staff logins. This guide sets it up from scratch. Allow about 20 minutes.

You'll need Node 20.19 or newer, and a free account at [supabase.com](https://supabase.com).

## What's in this folder

| Path | What it is |
| --- | --- |
| `migrations/` | The database, in order: tables, security rules, storage buckets and the functions the website calls. Safe to run more than once. |
| `functions/notify-staff/` | A small server function that emails your team when a request or message comes in. Optional. |
| `functions/invite-staff/` | Sends staff invites from the Team page. |
| `functions/catalogue/` | The public medicines API, for other apps and partners. Optional. |
| `tests/` | Permission tests. Run `npm run test:db` from the project root. |
| `seed.sql` | Example products, for local development only. Never added to the live database. |
| `config.toml` | Settings for the Supabase command-line tool. |

## A note on your existing project

The first version of the site saved sign-ups to a Supabase project that Lovable created. If you can open that project at supabase.com, you can use it: the migrations keep the existing `signups` table and the people already on it.

If you can't open it there (Lovable Cloud projects are sometimes only reachable through Lovable), create a new project of your own. Export the opening list from Lovable first, then import the rows into the new `signups` table using the Table Editor's CSV import.

## 1. Create the project

1. In the Supabase dashboard, click **New project**.
2. Pick the region closest to Abuja and set a strong database password. Save it in a password manager.
3. Wait a minute or two while it's created.

## 2. Create the database

From the project folder on your computer:

```bash
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF   # the ref is in the dashboard URL
npx supabase db push
```

`db push` runs everything in `migrations/` in order.

**Nightly stock check:** turn on the `pg_cron` extension under **Database → Extensions** before pushing (or push again afterwards). It runs a small job at 23:05 each night that marks products out of stock once their last batch expires. Without it, a product's status still updates whenever its stock changes, just not at midnight.

**No terminal?** Open **SQL Editor** in the dashboard and run each file in `migrations/` one at a time, oldest first, pasting each file's contents and clicking **Run**.

## 3. Logins for staff and customers

Staff are invited by an admin. Customers make their own accounts on `/account`. Both use Supabase Auth, but a customer never gets into the dashboard: the database only shows staff data to people in `staff_members`.

1. **Authentication → Sign In / Providers:** turn **on** "Allow new users to sign up" and keep "Confirm email" on, so every customer proves the email address is theirs. (If you're not ready for customer accounts yet, leave sign-ups off; the account page says so politely.)
2. **Authentication → URL Configuration:**
   - **Site URL:** `https://YOUR-DOMAIN/staff/set-password`
   - **Redirect URLs:** add `https://YOUR-DOMAIN/staff/set-password`, `https://YOUR-DOMAIN/account` and `https://YOUR-DOMAIN/account/reset`, plus the same three on `http://localhost:5173` for local testing.
3. **Authentication → Emails → SMTP Settings:** send from your own domain. Supabase's built-in email is for testing and only sends a few messages an hour, which customer sign-ups will use up quickly. With Resend: add and verify your domain there, then use host `smtp.resend.com`, port `465`, user `resend`, and a Resend API key as the password. Set the sender to something like `GPT Pharm & Meds <hello@YOUR-DOMAIN>`.

Staff and customers are kept logged in separately in the browser, so someone who is both doesn't get one login swapped for the other.

## 4. Connect the website

In **Project Settings → API Keys**, copy:

- the **Project URL**, into `VITE_SUPABASE_URL`
- the **Publishable key**, into `VITE_SUPABASE_PUBLISHABLE_KEY` (if you only see "anon", that's the same thing under its older name)

Put both in `.env` for local work and in your host's environment settings (Vercel or Netlify) for the live site, then redeploy.

**Never** use the secret key (sometimes called `service_role`) on the website. It skips every security rule.

## 5. Add yourself as the first admin

1. **Authentication → Users → Invite user:** enter your email. Open the invite email, follow the link and choose a password.
2. **SQL Editor:** run this, with your own name and email:

   ```sql
   insert into public.staff_members (user_id, full_name, role)
   select id, 'Your Name', 'admin'
   from auth.users
   where email = 'you@example.com';
   ```

3. Go to `https://YOUR-DOMAIN/staff` and log in.

## Adding staff

Once you're in as an admin, add everyone else from the dashboard: **Team → Invite someone**. They get an email to choose a password, with the role you picked. This needs the `invite-staff` function, deployed once:

```bash
npx supabase functions deploy invite-staff
npx supabase secrets set SITE_URL="https://gptpharm.ng"
```

(Leave `--no-verify-jwt` off for this one: it should only answer logged-in staff.)

There are six roles. You can change what each one may do under **Team → What each role can do**.

| Role | Meant for |
| --- | --- |
| `admin` | One or two owners. Everything, including the team, settings and permanent deletion. Can't be restricted |
| `manager` | Running the pharmacy day to day: stock, suppliers, sales, refunds, reports, the activity log |
| `pharmacist` | Prescriptions (including verifying and dispensing), medicine records, customers |
| `assistant` | Stock, orders, messages and helping with prescriptions, but not verifying them |
| `cashier` | The till. No access to prescriptions or messages |
| `inventory_officer` | Stock, purchasing and suppliers |

Accounts that were `staff` before the roles changed became `assistant`, with the same access as before.

**When someone leaves**, open **Team** and click **Switch off** next to their name. They're locked out straight away, and their name stays on everything they worked on. There must always be at least one active admin, so the dashboard won't let the last one be switched off or demoted.

**Two-factor login:** everyone can turn it on from the profile menu, under **Login and security**. Ask admins, managers and pharmacists to do it. Once it's on, the database ignores that account until the code has been entered, so a stolen password alone isn't enough.

## 6. Email alerts (optional, recommended)

Without this, new requests and messages still appear in the dashboard; nobody gets told about them. The emails never contain health details, only a reference number and a link to the dashboard.

1. Create a free account at [resend.com](https://resend.com), add your domain (e.g. `gptpharm.ng`) and follow its steps to verify it. Then create an API key.
2. Deploy the function and give it its settings:

   ```bash
   npx supabase functions deploy notify-staff --no-verify-jwt

   npx supabase secrets set \
     WEBHOOK_SECRET="$(openssl rand -hex 32)" \
     RESEND_API_KEY="re_..." \
     NOTIFY_FROM="GPT Pharm & Meds <alerts@gptpharm.ng>" \
     NOTIFY_TO="pharmacist@gptpharm.ng,manager@gptpharm.ng" \
     SITE_URL="https://gptpharm.ng"
   ```

   Note down the `WEBHOOK_SECRET` value you set. You can view it again with `npx supabase secrets list`.

3. **Database → Webhooks → Create a new hook**, twice:

   | | First hook | Second hook |
   | --- | --- | --- |
   | Name | `notify-prescriptions` | `notify-messages` |
   | Table | `prescription_requests` | `enquiries` |
   | Events | Insert | Insert |
   | Type | HTTP request, POST | HTTP request, POST |
   | URL | `https://YOUR-PROJECT-REF.supabase.co/functions/v1/notify-staff` | same |
   | HTTP header | `x-webhook-secret` = your `WEBHOOK_SECRET` | same |

4. Send a test message from the Contact page. If no email arrives, check **Edge Functions → notify-staff → Logs**.
5. To also get dashboard notifications by email (new website orders, and the morning alerts about stock running out or expiring, prescriptions waiting on a pharmacist and late deliveries), add a third hook the same way on the `notifications` table. These name products and order numbers, never patients.

## 7. Open the prescription form

The form on `/prescriptions` opens by itself on the `openingDate` set in `src/content/site.js`. To open it earlier, for example for a soft launch, set `acceptPrescriptionRequests: true` there.

## Medicines API (optional)

`functions/catalogue/` is a read-only API that lists the products on your website as JSON, so another app, a delivery partner or a price-comparison site can show what you sell. It returns exactly what `/products` already shows: published products only, with no stock counts, cost prices, barcodes or customer details. Prescription-only and controlled medicines can never be published, so they never appear.

Deploy it:

```bash
npx supabase functions deploy catalogue
```

The address is `https://<your-project>.supabase.co/functions/v1/catalogue`. No key is needed.

| Request | Returns |
| --- | --- |
| `GET /catalogue` | Published products, A to Z, 50 a page |
| `GET /catalogue?q=paracetamol` | Products where every word is in the name, generic name, brand name or active ingredient |
| `GET /catalogue?category=pain-relief` | One category (slugs from `/catalogue/categories`) |
| `GET /catalogue?in_stock=true` | Only what's in stock |
| `GET /catalogue?page=2&per_page=20` | Paging, up to 100 a page |
| `GET /catalogue/<slug>` | One product, or 404 |
| `GET /catalogue/categories` | The categories |

A list looks like this:

```json
{
  "data": [
    {
      "slug": "panadol-500mg",
      "name": "Panadol 500mg",
      "generic_name": "Paracetamol",
      "strength": "500mg",
      "dosage_form": "tablet",
      "pack_size": "Pack of 12",
      "nafdac_number": "04-1234",
      "classification": "otc",
      "category": { "slug": "pain-relief", "name": "Pain relief" },
      "price": 1500,
      "currency": "NGN",
      "in_stock": true,
      "image_url": "https://...",
      "url": "https://gptpharm.ng/products/panadol-500mg",
      "updated_at": "2026-12-23T10:00:00+00:00"
    }
  ],
  "page": 1,
  "per_page": 50,
  "total": 1
}
```

`price` is `null` where the website says "Ask for price". `url` needs the `SITE_URL` secret from step 6; without it, it's `null`. Answers are cached for five minutes, so a price change can take that long to show.

Anyone who uses the API sees the same as a visitor to your website, so it's safe to share the address. Tell partners that prices can change and that a listing isn't a promise of stock.

## Looking after the data

The privacy policy makes promises about how long you keep things, so put a reminder in the diary to keep them:

- **Opening list:** download it from the dashboard after launch, send your announcements, then ask an admin to clear it (or run `delete from public.signups;` in the SQL Editor).
- **Messages:** delete ones older than a year.
- **Prescription requests:** keep them as long as pharmacy regulations require, then delete them. Deleting from the dashboard removes the photo too.
- **When someone asks for their data to be deleted**, an admin can do it from the dashboard. Check first whether the law requires you to keep a record of medicines supplied.

## Backups and recovery

**What Supabase does for you:** the Free plan has no automatic backups. Pro and above take one every day, kept for a number of days that depends on the plan, and you can restore one from **Database → Backups**. Point-in-time recovery, a paid add-on, lets you go back to an exact minute rather than last night. Once you're handling real prescriptions and sales, a paid plan with daily backups is worth it.

**Your own copy:** whatever the plan, keep a copy outside Supabase, say weekly, somewhere safe and private (it contains health information). With the database connection string from **Connect** in the dashboard:

```bash
npx supabase db dump --db-url "$DB_URL" -f roles.sql --role-only
npx supabase db dump --db-url "$DB_URL" -f schema.sql
npx supabase db dump --db-url "$DB_URL" -f data.sql --use-copy --data-only
```

This doesn't include uploaded prescription photos, which live in Storage. Download the `prescriptions` bucket from **Storage** if you need those too.

**Restoring into a fresh project** (for example after deleting one by mistake): create the project, then run the three files in order with `psql`, as described in [Supabase's backup guide](https://supabase.com/docs/guides/platform/backups). Then update the website's environment variables to the new project, redeploy the two functions, set their secrets again (step 6) and add the Auth redirect addresses (step 3).

**Test it once.** Restore a backup into a spare project before you need to, so you know it works and how long it takes.

## Changing the database later

Never edit an existing migration file once it's been pushed. Add a new one instead:

```bash
npx supabase migration new describe_your_change
# write the SQL in the new file, then:
npm run test:db          # check nobody can see or do more than they should
npx supabase db push
```

## Packs and pieces

Stock is counted in the smallest thing you sell: tablets for a box of tablets, bottles for a syrup. So `stock_batches.quantity`, `stock_movements.change` and `product_stock.available` are pieces, and `products.units_per_pack` says how many make a pack. Prices, costs, reorder levels, purchase orders and website orders are all in packs. The number in a pack can't be changed while a product has stock, because that would change what the count means.

## How the security works, in one paragraph

Every table has row-level security switched on. Visitors (the publishable key) can read published products and categories, add themselves to the opening list, and send messages and prescription requests through two checked database functions, `submit_enquiry` and `submit_prescription_request`. Those functions validate everything, need consent for prescriptions, check that an uploaded photo really exists, and slow down anyone sending too many. Visitors can upload a prescription photo into a private bucket, but can't list, open or replace any file in it, including their own. Logged-in users see nothing unless they're active in `staff_members`, and then only what their role's permissions allow (`has_permission()`): a cashier can't open prescriptions, for example. Staff can update the status and notes on a request, but can't change what the customer sent. Stock can't be edited directly either: receiving, adjusting, holding and recalling all go through database functions (`receive_stock`, `adjust_stock`, `set_batch_status`) that check the person's permission and write a line to `stock_movements`, which nobody can edit or delete. Deliveries against a purchase order go through `receive_purchase_order_line`, which can't take in more than was ordered and links the stock movement back to the order. Sales go through `complete_sale`, which looks up the prices itself (for a pack, strip or single tablet), refuses prescription-only medicines, takes stock through `take_stock` (the batch that expires first, never expired, quarantined or recalled stock) and records the sale in one transaction, so a sale can't go through without its stock change or be recorded twice by a double click. Refunds go through `refund_sale`, which needs a manager and a reason, and can't give back more than was paid. Cashiers only see the sales they rang up. Prescriptions are approved or rejected only by a pharmacist (`approve_prescription`, `reject_prescription`), and the medicine list locks once approved. Dispensing goes through `dispense_prescription`, which needs a pharmacist and an approved prescription with a fill left, won't hand over more than was prescribed, and records a sale through the same routine as the till, taking stock as dispensed. Reports (`report_sales`, `report_products`, `report_stock_value`, `report_staff`) only run for roles with `reports.view`. Notifications are written only by the morning job (`generate_daily_alerts`, scheduled with pg_cron for 7am Lagos time), each one is visible only to roles with the permission to act on it, and people can only mark their own as read. Customers (`customers`, `customer_addresses`) see and change only their own rows, can't turn on marketing emails for anyone but themselves, and see their prescription requests only through `my_prescriptions()`, which leaves out staff notes. A request sent while logged in is linked to the account by the database, not the browser. `delete_my_account()` removes the login, profile and addresses but keeps prescription records, unlinked, and refuses staff. Staff notes on customers (`customer_notes`) need `customers.manage`. Online orders can only be placed through `place_order`, which refuses unless an admin has switched ordering on with a licence number, accepts only published general-sale and over-the-counter products that are in stock, takes prices from the catalogue rather than the browser, and limits each customer to 3 open orders and 5 a day. Customers see only their own orders and can cancel them only before they're packed. Staff with `orders.manage` move them on through `update_order_status`, and `complete_order` records the sale through the same routine as the till, so stock and takings stay in one place. Only admins can delete. Every change staff make is written to `audit_log` by the database itself. `npm run test:db` checks all of this.
