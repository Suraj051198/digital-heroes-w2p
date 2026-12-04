# Decisions & assumptions

Where the PRD is silent, these are the decisions taken and why. Keep adding to this file while building.

| PRD gap | Decision | Reason |
| --- | --- | --- |
| Currency and tax | INR; prices shown VAT/GST-inclusive at 18%; rate stored in `app_settings.vat_rate_pct` | Indian market; one setting changes it |
| Money precision | All amounts stored as integer paise | No floating-point rounding drift |
| Cart | One product per order (no multi-item cart) | Keeps checkout, proofs and files 1:1 with an order; schema already has `order_items` for later |
| Proof creation | Proof v1 is generated automatically from the design after payment | No human pre-press step in the MVP; admin can still move an order back to Artwork |
| Pricing model | Area-based for sheet products, per-unit for stamps and trophies | Matches how each division is actually costed |
| Dynamic sizing | Products store min/max width and height; any size in range is priced live | PRD: "configured, not pre-listed", no SKU per size |
| Volume discount | Global tiers 100+ 10%, 250+ 15%, 500+ 20%; product-specific tiers override (trophies from 10) | PRD gives "from 100 units" as the floor |
| Bleed / DPI | Per product; defaults 3 mm bleed, 300 DPI | Common print-shop defaults |
| Fonts | Three bundled TTFs (Inter Regular/Bold, Oswald Bold) used by designer, PDF and PNG | What the customer approves matches what is printed |
| Text fitting | Tighten tracking to the placeholder's minimum first, then shrink between min and max size; flag overflow | PRD per-placeholder fitting rules |
| Rotation | Clockwise around the element's top-left corner | Konva's default origin; the print engine uses the same rule |
| AI files | Accepted as PDF-compatible uploads, flagged for admin check | Most AI files embed a PDF stream |
| CSV size | Up to 500 rows per order (`app_settings.csv_max_rows`); functions run up to 300 s | Fits serverless time limits; queue-based processing noted as future work |
| Approval gate | Enforced in API **and** by a DB trigger on `production_files` | Cannot be bypassed even by a bug in the app |
| Payments | Stripe Checkout in test mode (Razorpay test mode if Stripe signup is blocked) | PRD allows an equivalent PCI-compliant gateway |
| Email | Resend with its sandbox sender | No custom domain needed for the demo |
| Xero | Export endpoint in Xero invoice shape, no live API | PRD asks for Xero-ready data and an integration path |
| Corporate accounts | `org_id` columns on profiles and orders, unused for now | PRD scalability: extensible toward multi-account ordering |
| CSV and quantity | Attaching a CSV sets the quantity to the number of rows and re-prices before payment; rows below the product minimum are refused | Each personalised piece is one row; the customer sees the final price before paying |
| CSV content check | Every row is laid out with the real font metrics when the CSV is attached; a value that overflows even at the minimum size is rejected with its row number | Catches "name too long" before payment instead of on the press |
| CSV outputs | One multi-page PDF (a page per row, fonts embedded once) **plus** one PDF per row, zipped in parts of 100 | Printers' RIPs prefer the single PDF; the PRD asks for a file per row. Parts keep each zip under the 50 MB storage upload limit |
| Font subsetting | Only fonts proved safe are subset (`SUBSET_SAFE`: Oswald). Inter is embedded whole | pdf-lib's subsetter corrupts Inter's glyph data; `lib/print/subset.test.ts` compares every glyph outline after a round-trip and caught it |
| Proof preview | PNG at ≤150 DPI (~1600 px) with red trim and blue print-area guides; for uploaded PDF artwork the proof **is** the PDF | Light to load; the customer sees exactly where the cut is |
| Print master | Files are rendered from the approved proof's frozen `design_snapshot`, never from the live design | Editing a saved design later can't change what was approved |
| Pipeline after approval | No move back from Production. Staff can withdraw a *pending* proof (proof → artwork) but never approve on a customer's behalf | Keeps the approval log true; post-approval corrections are a reorder with a new proof |
| Completing a job | Staff can mark Completed only once production files exist | The PDF/PNG/ZIP is the evidence the job was produced |
| Upload path | PNG/JPG: fitted inside the print area (ratio kept, DPI warning under 150). SVG: sanitised (no external refs/scripts/entities), rasterised at the product DPI. PDF/AI: page 1 over trim + bleed, aspect checked, flagged for pre-press | Images then obey the print-area lock like any element; PDFs stay vector |
| File type checks | By file bytes (magic numbers), never by extension or MIME type | Extensions and MIME types are client-controlled |
| Reorder | Same product, size, options, quantity and CSV at **today's** prices; after payment the original approved artwork is reused and pre-approved (`reorder_preapproved` log), straight to production | "One click" without redesigning or re-approving; prices stay honest |
| Resumed payments | "Complete payment" on an abandoned quote re-prices on the server and corrects the order before opening Stripe | Customers can insert quotes through the API (RLS), so a stored total is never trusted |
| Design frame | A DB trigger freezes a design's product, size, bleed and printable area after creation; the revised-proof RPC checks the same | Stops "pay for 50 mm, print 300 mm" through the API |
| Invoices | GST-inclusive tax invoice PDF rendered on request from the order (`/api/orders/:id/invoice`), not stored | Deterministic from the order; nothing to keep in sync |
| Admin email alerts | Optional `ADMIN_NOTIFY_EMAIL` gets "changes requested" and "approved" alerts | Staff hear about work without watching the dashboard |
| Email failures | Logged, never thrown | A mail outage must not block payment or approval |
| Xero | `toXeroInvoice()` builds the Accounting API body; the admin export writes Xero's Sales Invoice CSV import (amounts tax inclusive, account `200`, tax type `OUTPUT`, both overridable by env) | Usable in Xero today; the live API is a POST of the same object |
| Gallery | Staff photos per family from the public `gallery` bucket, plus a live sample of each family's default template drawn by the print engine | No stock imagery pretending to be work; the samples show the real output |
| New divisions | Divisions are read from the DB everywhere (home hub, filters, gallery); staff can add one and duplicate a product into it (created inactive) | PRD scalability: new families without code changes |
| Archive | Only completed jobs can be archived; archived jobs leave the default job list but keep files and stay searchable | "Completed work is retained for fast retrieval" |
| Security headers | HSTS, nosniff, frame and referrer policies on every response | HTTPS enforced at the browser too, not only at Vercel |

