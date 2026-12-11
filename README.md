# Kun OMS — Phase 1

Kun Foods ka order aur warehouse system. Shopify se paid orders aate hain, khud check hote hain, scan karke pack hote hain, phir un par Leopards ka pre-printed CN sticker lagta hai. Shopify mein order tracking ke saath fulfilled ho jata hai, aur aakhir mein rider ko scan karke parcel handover hota hai.

Design plan: Kun Foods order and warehouse management system design plan (Claude Doc).

## What Phase 1 does

| Area | Screen | Main rules |
| --- | --- | --- |
| Order intake | (automatic) | Shopify webhooks plus a pull of the last 48 hours every 15 minutes; duplicates ignored; stale payloads ignored |
| Verification | `/verify` | Payment, Pakistani mobile number, address quality, Shopify fraud risk, same phone within 24 hours, missing barcodes. Releasing a hold needs a manager and a written reason |
| Packing | `/pack` | Every unit scanned; wrong or extra items rejected with a red screen and a buzz; weight must be within ±10%, otherwise a supervisor override |
| CN stickers | `/pack`, `/cn` | Sticker must belong to a registered open book; one CN per order, never reused; void with a reason; stock and days-left estimate |
| Shopify | (automatic) | `fulfillmentCreate` with the Leopards CN and tracking link, so the customer is notified; failures retried every 15 minutes |
| Label | `/label/[id]` | 4×6 thermal label with the CN repeated as a barcode |
| Dispatch | `/dispatch` | Scan each parcel in front of the rider; unscanned parcels stay red; the manifest closes only when everything is scanned or a manager explains why; printable load sheet and CSV |
| Traceability | `/orders/[id]`, `/audit` | Full timeline of each order: who did what, when, from which station |
| Users | `/users` | Badge + PIN login, roles, 10-minute idle logout |

## Run locally

```bash
cp .env.example .env.local   # fill DATABASE_URL and SESSION_SECRET at least
npm install
npm run db:migrate
npm run seed -- --demo       # admin badge ADMIN / PIN 1234, plus demo data
npm run dev
```

Demo logins: packer `PK01`/1111, verifier `VF01`/2222, dispatch `DS01`/3333, manager `MG01`/4444. Demo sticker book: `LE0000001` to `LE0000100`. Demo product barcodes: `8961000000011`, `…028`, `…035`, `…042`.

Without Shopify keys the app runs in demo mode: everything works except the Shopify fulfilment, which is listed on the dashboard as "not updated".

## Deploy on Vercel

1. **Database:** in Vercel, open Storage, add **Neon Postgres** and connect it to the project. This sets `DATABASE_URL`.
2. **Environment variables:** add the others from `.env.example`. Create `SESSION_SECRET` and `CRON_SECRET` with `openssl rand -hex 32`.
3. **Import the repo** in Vercel. If this code is on the `kun-oms` branch, set that as the production branch. `npm run build` applies database migrations before building.
4. **First admin:** run once from your computer with the production `DATABASE_URL`:
   `SEED_ADMIN_BADGE=KF001 SEED_ADMIN_PIN=<your pin> npm run seed`
5. **Cron:** `vercel.json` runs `/api/cron/sync` once a day (06:00 Pakistan time), the most the Hobby plan allows. Webhooks bring orders in instantly; the daily run is the safety net. On Vercel Pro, change the schedule to `*/15 * * * *`.

## Connect Shopify

1. Shopify admin → Settings → Apps and sales channels → Develop apps → Create app "Kun OMS".
2. Admin API scopes: `read_orders`, `write_orders`, `read_products`, `read_inventory`, `read_customers`, `read_merchant_managed_fulfillment_orders`, `write_merchant_managed_fulfillment_orders`.
3. Install the app. Copy the Admin API access token to `SHOPIFY_ADMIN_TOKEN`, and the API secret key to `SHOPIFY_API_SECRET`.
4. Webhooks (Settings → Notifications → Webhooks, JSON format) to `https://<your-app>/api/shopify/webhooks` for: Order creation, Order update, Order cancellation, Order payment.
5. In Kun OMS open **CN stickers → Sync products now** to pull barcodes and weights. Every Shopify variant needs a barcode (or SKU) that matches what is printed on the pouch.

The order pull uses the REST `orders.json` endpoint because it returns exactly the webhook shape. Shopify calls REST "legacy" but it still serves custom apps; if it is ever switched off, `fetchOrdersUpdatedSince` in `src/lib/shopify.ts` is the one function to move to GraphQL.

## Leopards

Leopards provides only the pre-printed sticker book (no booking API). Register each new book by scanning its first and last sticker. The daily load sheet and CSV are the booking record. Confirm with the Leopards account manager:

- the exact CN format (prefix and length); the scanner check adapts to whatever the first book shows,
- the column order they want in the load sheet,
- whether tracking API access is available on the account (Phase 3).

## Code map

```
src/lib/rules.ts       pure business rules (tested in rules.test.ts)
src/lib/orders.ts      Shopify order ingest, verification, product sync, fulfilment push
src/lib/shopify.ts     Shopify API client and webhook HMAC check
src/app/actions.ts     every server action (login, pack, CN, dispatch, verify, users)
src/db/schema.ts       database tables (Drizzle)
drizzle/               SQL migrations
```

Tests: `npm test`.
