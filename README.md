# Digital Heroes · Web-to-Print Platform

A transactional web-to-print platform for a print house with six divisions: labels & stickers, race & event numbers, MTB boards, stamps, trophies and laser-cut work. Customers configure, design (or upload), proof and order online. Staff run every job from quote to completion in one console, with print-ready files generated on the server the moment a proof is approved.

> **Live URL:** https://digital-heroes-w2p-three.vercel.app

## Test credentials

| Role | Email | Password |
| --- | --- | --- |
| Customer | `customer@test.dh` | sent with the submission email |
| Admin | `admin@test.dh` | sent with the submission email |

Stripe test card `4242 4242 4242 4242`, any future expiry, any CVC. Sample CSV for race bibs: [`public/sample-race-numbers.csv`](public/sample-race-numbers.csv) (also linked on the checkout page).

## What to try (PRD §16 testing checklist)

| Check | Where |
| --- | --- |
| Signup & login | `/login`: email + password; customers land on `/dashboard`, staff on `/admin` |
| Product configuration & live pricing | Home → any division → product. Price updates as you type; the same engine re-prices on the server at checkout |
| Volume-discount calculation | Set quantity to 99 → 100 → 250 → 500 (10 / 15 / 20%). Trophies have their own tiers from 10. The panel says how many more units unlock the next tier |
| Designer: print-area constraints | "Customize design": drag text or an image past the orange dashes and it snaps back; rotation is checked too. The server re-checks on save, and a DB trigger stops the printable area being changed over the API |
| Upload path | In the designer, "Upload finished file": PDF, AI (PDF compatible), SVG, PNG or JPG |
| Proof versioning & approval gate | Pay → proof v1 appears on the order page. "Request changes" → "Edit artwork" → submit v2 → approve. Production files stay locked (in the app **and** in the DB) until approval |
| Print-file & CSV merge output | Race Bibs → design → checkout → attach the sample CSV (quantity becomes the row count, re-priced). After approval, the admin order page lists the all-rows PDF and per-row PDFs in zip parts |
| Reorder flow | Dashboard → "Reorder" on a job in production or completed. After payment it goes straight to production using the approved artwork |
| Admin pipeline & file download | `/admin`: search and filter jobs, see files-unlocked indicators, open a job, advance it, download files. Reports, users, products & templates, gallery |
| Responsive | Mobile-first layouts throughout; tables scroll horizontally on small screens |
| Error handling & edge cases | Out-of-range sizes, quantity below minimum, bad CSV headers or empty cells, values too long to fit, unsupported or unsafe files, approving a stale proof, double-clicking payments, completing a job without files |

## Stack

Next.js 15 (App Router, TypeScript) · Tailwind CSS 4 · Supabase (Auth, Postgres + RLS, Storage) · react-konva designer · pdf-lib + fontkit (PDF) · resvg (PNG, SVG rasterising) · papaparse + jszip (CSV merge) · Stripe Checkout (test mode) · Resend (email) · Vercel.

## Architecture

```
app/          routes only
  (public)    /, /products/[division]/[product], /gallery, /login
  dashboard/  customer: account, orders, proofs, reorder, invoices
  design/     designer, checkout (+ CSV attach)
  admin/      production console: jobs, order detail, reports, users, products, gallery
  api/        price, invoices, admin file download, Xero export, Stripe webhook
lib/          business logic as plain, tested functions (reusable by a future mobile app)
  pricing/    parameter-driven quote engine (area/unit, options, tiers, GST-inclusive, paise)
  design/     DesignDoc schema, print-area constraints, template scaling, upload sniffing
  print/      text fitting, PDF (bleed + TrimBox/BleedBox), PNG, CSV merge, file naming
  production/ proof issuing and print-file generation (server-only, service role)
  orders/     pipeline state machine, checkout, payment follow-up, status moves
  invoice/    GST invoice PDF
  accounting/ Xero invoice mapping (API object + CSV import)
  email/      transactional notifications
supabase/     migrations (schema, RLS, RPCs, triggers, storage) and seed
docs/         SCHEMA.md (documented schema), DECISIONS.md (how ambiguities were resolved)
```

- **One document, every output.** A `DesignDoc` (mm units) is edited by the designer, validated on the server, frozen into each proof, and rendered to the proof preview, the PDF and the PNG with the same font files and layout code. What's approved is what's printed.
- **Server is the source of truth.** Prices, print areas, file ownership, CSV row counts and order sizes are re-checked on the server. Ownership-sensitive steps are Postgres functions that check `auth.uid()`.
- **The approval gate is enforced three times:** in the UI, in the server code, and by a DB trigger that refuses any production-file row without an approved proof.
- **Scalability:** new divisions and products are rows, not code (staff can add a division and duplicate a product in the admin). `org_id` columns are reserved for corporate accounts. `lib/` has no UI dependencies. `toXeroInvoice()` is the switch-on point for the Xero API.

See [`docs/SCHEMA.md`](docs/SCHEMA.md) for tables, RLS, RPCs and storage, and [`docs/DECISIONS.md`](docs/DECISIONS.md) for every call made where the PRD was silent.

## Setup

### 1. Supabase (a **new** project)

In the SQL Editor, run in order:

1. `supabase/migrations/0001_init.sql`: tables, enums, RLS, RPCs, approval-gate trigger, storage buckets
2. `supabase/seed.sql`: 6 divisions, products, options, tiers, templates
3. `supabase/migrations/0002_ops.sql`: profile email, job search, reports, design-frame protection, storage limits

Then: Authentication → Providers → Email → turn **Confirm email off** (signup logs straight in). Authentication → URL Configuration → set the Site URL to the deployed URL.

### 2. Accounts

Sign up `customer@test.dh` and `admin@test.dh` in the app, then promote the admin in the SQL Editor:

```sql
update public.profiles set role = 'admin'
 where id = (select id from auth.users where email = 'admin@test.dh');
```

(After that, more staff can be promoted from `/admin/users`.)

### 3. Environment

```bash
npm install
cp .env.example .env.local   # fill in the keys; never commit .env.local
npm run dev                  # http://localhost:3000
```

| Variable | Notes |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Project Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only: proofs, print files, webhook |
| `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Stripe test mode |
| `STRIPE_WEBHOOK_SECRET` | Optional: the success page also confirms payment |
| `RESEND_API_KEY`, `EMAIL_FROM` | Optional: without a key, emails are logged. The Resend sandbox sender only delivers to your own Resend address |
| `ADMIN_NOTIFY_EMAIL` | Optional: staff alerts for change requests and approvals |
| `XERO_SALES_ACCOUNT`, `XERO_TAX_TYPE` | Optional: defaults `200` and `OUTPUT` |
| `NEXT_PUBLIC_SITE_URL` | Base URL for Stripe redirects and email links |

### 4. Deploy (a **new** Vercel account)

Import the repo, add the same variables under Settings → Environment Variables, deploy. Optional webhook: Stripe → Developers → Webhooks → `https://YOUR-APP.vercel.app/api/webhooks/stripe`, events `checkout.session.completed` and `checkout.session.async_payment_succeeded`, then put the signing secret in `STRIPE_WEBHOOK_SECRET`.

## Tests

```bash
npm test          # pricing, pipeline, print engine, CSV merge, font subsetting, uploads, invoice, Xero
npm run typecheck
npm run lint
```

## Known limits

- CSV jobs are rendered inside the request (up to 500 rows, 300 s function limit). A queue worker is the next step for bigger events.
- Uploaded PDF artwork can't be rasterised on the server, so its proof is the PDF itself and no PNG output is made for it.
- One product per order (no multi-item cart). The schema already has `order_items` for when that's needed.

## Font licence

Inter and Oswald are bundled from Google Fonts under the SIL Open Font License 1.1.
