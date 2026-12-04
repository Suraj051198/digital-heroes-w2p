# Database schema

Supabase Postgres. Source of truth: [`supabase/migrations/0001_init.sql`](../supabase/migrations/0001_init.sql) and [`0002_ops.sql`](../supabase/migrations/0002_ops.sql). Seed data: [`supabase/seed.sql`](../supabase/seed.sql).

Conventions: money is **integer paise** (₹1 = 100), sizes are **millimetres**, every table has **row-level security (RLS)** on, and timestamps are `timestamptz`.

## Entity map

```
auth.users ─1:1─ profiles (role, email, company, phone, org_id*)
     │
     ├──< designs >── products >── divisions
     │        │           ├──< option_groups ──< option_values
     │        │           ├──< quantity_tiers   (product_id null = global tier)
     │        │           └──< templates        (print_area + placeholders)
     │        │
     └──< orders ──< order_items ──< proofs ──< approval_logs
             │            │            └─ (approved) ─> production_files
             │            └──< production_files
             └──< order_status_history

app_settings (vat_rate_pct, currency, csv_max_rows)
* org_id on profiles/orders: reserved for corporate / multi-account ordering
```

## Catalogue: parameter-driven, no SKU per size

| Table | Purpose | Key columns |
|---|---|---|
| `divisions` | The six product families (more can be added in the admin) | `slug`, `name`, `tagline`, `sort_order` |
| `products` | One row per *offering*, not per size | `pricing_model` (`area` or `unit`), `base_price_paise`, `price_per_cm2_paise`, `min/max/default_width_mm`, `…height_mm`, `min_qty`, `bleed_mm`, `dpi`, `supports_csv`, `is_active` |
| `option_groups` | A configurable dimension of a product | `key` (material, finish, ink…), `label`, `required` |
| `option_values` | A choice and its price effect | `modifier_type` (`multiplier` or `flat` paise per unit), `modifier_value`, `is_default` |
| `quantity_tiers` | Volume discounts | `product_id` (null = global), `min_qty`, `discount_pct`. Product tiers override global ones |
| `templates` | Starting artwork per product | `width_mm`, `height_mm`, `print_area` `{x,y,w,h}` mm from trim top-left, `placeholders` (DesignDoc text elements incl. `placeholderKey` and `fit` rules) |

Price = `(base + area_cm² × rate) × multipliers + flat adders`, per unit, × quantity, − tier discount; GST is included in the total (`lib/pricing/engine.ts`).

## Customer data

| Table | Purpose | Notes |
|---|---|---|
| `profiles` | Role and contact details | `role` (`customer`/`admin`), `email` synced from auth. Trigger `protect_role`: customers can't change role or email |
| `designs` | Saved artwork | `config` `{productId, widthMm, heightMm, quantity, options:{groupKey:valueId}, csv?}`, `design_doc` (DesignDoc, see below), `source` (`editor`/`upload`), `template_id`. Trigger `protect_design_frame`: customers can't change product, size or printable area after creation |
| `orders` | One checkout | `order_number` (DH-001001…), `status` (pipeline), `payment_status`, `subtotal/discount/vat/total_paise`, `stripe_session_id`, `reorder_of`, `archived`, `paid_at`, `completed_at` |
| `order_items` | The line: a frozen snapshot of what was bought | `config` (size, options and the server quote), `quantity`, `unit_price_paise`, `line_total_paise`, `design_id`, `csv_path`, `csv_rows` |
| `proofs` | Versioned proofs v1, v2… | `version` (unique per item), `design_snapshot` (frozen DesignDoc that will be printed), `preview_path`, `status` (`pending`/`changes_requested`/`approved`), `customer_note`, `created_by` |
| `approval_logs` | Who did what to which version, when | `action` (`submitted`/`approved`/`changes_requested`/`reorder_preapproved`), `actor_id`, `note` |
| `production_files` | Print-ready outputs | `kind` (`pdf`/`png`/`zip`), `storage_path`, `proof_id`. Trigger `require_approved_proof`: **no row can exist without an approved proof** (the approval gate, enforced in the DB) |
| `order_status_history` | Pipeline audit trail | `from_status`, `to_status`, `changed_by`, `note` |

### DesignDoc (jsonb, `lib/design/schema.ts`)

```jsonc
{
  "version": 1,
  "widthMm": 210, "heightMm": 148, "bleedMm": 3,
  "printArea": { "x": 10, "y": 10, "w": 190, "h": 128 },  // mm from trim top-left
  "background": "#fde047",
  "artwork": { "kind": "pdf", "path": "{user}/artwork/x.pdf", "name": "x.pdf" },  // optional: uploaded PDF/AI
  "elements": [
    { "id": "number", "type": "text", "x": 15, "y": 30, "w": 180, "h": 70, "rotation": 0,
      "text": "1234", "font": "Oswald-Bold", "sizePt": 180, "color": "#111111", "align": "center",
      "placeholderKey": "number",                              // CSV column
      "fit": { "mode": "shrink", "minPt": 60, "maxPt": 200, "minTrackingPt": -4 } },
    { "id": "logo", "type": "image", "src": "{user}/logo.png", "x": 160, "y": 12, "w": 20, "h": 20, "rotation": 0 }
  ]
}
```

One document drives the designer (Konva), server validation, the proof preview, the PDF and the PNG.

## Order pipeline

`quote → order → artwork → proof → production → completed` (`lib/orders/pipeline.ts`)

| Move | Who | How |
|---|---|---|
| quote → order | Stripe (payment) | `markOrderPaid` (webhook **and** success page, idempotent) |
| order → artwork → proof | system | `onOrderPaid` renders proof v1 from the design |
| proof → production | **customer only** | `approve_proof()` RPC; print files are generated right after |
| proof → artwork | customer / staff | `request_proof_changes()` RPC, or staff "withdraw proof" |
| artwork → proof | customer / staff | `submit_revised_proof()` RPC (v2, v3…), or staff "issue new proof" |
| production → completed | staff | requires production files to exist |
| repeat order | system | after payment, the approved artwork of the original order is reused and pre-approved: straight to production |

There is deliberately **no** way back from production: files are rendered from exactly the approved version.

## Functions (RPCs)

| Function | Caller | What it guarantees |
|---|---|---|
| `approve_proof(proof_id, note)` | customer | owner only, order at `proof`, latest version only, still pending; logs + moves to production |
| `request_proof_changes(proof_id, note)` | customer | owner only, note required, latest pending version; moves to artwork |
| `submit_revised_proof(item_id, snapshot, preview)` | customer | owner only, open change request, **same size and printable area as the order**; creates vN+1 |
| `admin_search_orders(q, status, division, from, to, archived, ready_only, limit)` | admin | job database with customer, product, latest proof and files-unlocked flag; empty for non-admins |
| `admin_report()` | admin | totals, revenue, GST, discounts, per-division throughput, last 30 days |
| `is_admin()` | RLS | used by every admin policy |

## Row-level security (what each role can see and do)

| Table | Public visitor | Customer | Admin |
|---|---|---|---|
| divisions, products (active), options, tiers, templates, app_settings | read | read | read + write |
| profiles | — | own row: read, update (not role/email) | all |
| designs | — | own: full (frame fixed after creation) | all |
| orders | — | own: read; insert unpaid quote | all |
| order_items | — | own: read; insert into own quote | all |
| proofs, approval_logs, order_status_history | — | own: read (writes only through the RPCs) | all |
| production_files | — | **none** (customers never see production files) | all |

Even where RLS lets a customer insert a quote directly, nothing is charged unless the server prices it: checkout and "complete payment" always re-quote from the database, and `markOrderPaid` only accepts a Stripe session created for that order at exactly the stored total.

## Storage buckets

| Bucket | Layout | Access |
|---|---|---|
| `uploads` (private, 20 MB) | `{user_id}/…` designer images, `{user_id}/artwork/…` finished files, `{user_id}/csv/…` variable data | owner + admin |
| `previews` (private) | `{user_id}/{order_number}/proof-xxxx.png` or `.pdf` | owner (read) + admin |
| `production` (private) | `{order_number}/{OrderID_ProductType_Date_Output}.pdf/.png/.zip` | **admin only** |
| `invoices` (private) | reserved (invoices are rendered on demand) | owner + admin |
| `gallery` (public, 5 MB images) | `{division_slug}/…` | public read, admin write |

Production file names follow the PRD convention, e.g. `DH-001001/DH-001001_RaceBibs_20261204_PDF_all-rows.pdf`, `…_ZIP_part-1-of-3.zip`, and inside each zip `…_PDF_row-001.pdf`.
