# Saanko private catalogue management panel

This folder contains the first integrated admin panel for the existing Saanko vinext + Cloudflare Worker project.

## Included files

Copy these files into the matching locations in the existing Saanko project:

| File in this package | Destination in Saanko |
| --- | --- |
| `app/admin/page.tsx` | `app/admin/page.tsx` |
| `components/admin/SaankoAdminPanel.tsx` | `components/admin/SaankoAdminPanel.tsx` |
| `components/admin/admin.css` | `components/admin/admin.css` |
| `lib/admin-api.ts` | `lib/admin-api.ts` |
| `lib/admin-types.ts` | `lib/admin-types.ts` |
| `worker.ts` | Replace existing `worker.ts` |
| `cloudflare.config.ts` | Replace existing `cloudflare.config.ts` |

Do **not** replace `vite.config.ts`, `package.json`, `lib/google-sheets.ts`, `lib/catalogue-normalizer.ts`, `lib/catalogue-do.ts`, or `lib/catalogue-gateway-do.ts` with files from this package. The Worker replacement preserves the current `/api/catalogue/live` routing and sends the new `/api/admin/*` endpoints to the protected admin handler.

The admin uses the existing `lucide-react` dependency. No additional npm package is required.

## What is implemented

- Password login with distinct owner and client passwords and a signed, HttpOnly, SameSite=Strict session cookie (8-hour session).
- `/admin` is marked `noindex`; the panel itself is hidden behind the login screen. All catalogue reads and writes in `/api/admin/*` also require the signed session.
- Product create/edit form with existing category and category-specific subcategory options (no create option for either).
- Product description, tags (comma-separated), Top Highlights and Style (`key:value`, one per line), About (one point per line), and optional size chart selection.
- Size-chart dropdown Create and `+ Size chart` open the same form. New size charts can contain multiple measurements and XS/S/M/L/XL/2XL values.
- Variant editor with colour name suggestions plus free typing, optional hex colour, availability, badge suggestions/create, multiple image upload, reorder and remove.
- VariantSizes pricing/stock groups, multi-size selection and All sizes selection.
- Individual variant removal in the editor. Removing a variant from an existing product is staged and is applied to Sheets only when the Updates queue is uploaded.
- Updates queue and Catalogue table with product/variant thumbnails, category, subcategory, colours, size overview, size-chart name, edit selection and product deletion.
- Batch publishing: image uploads to R2 happen first; all Google Sheets cell changes are sent in one `spreadsheets.batchUpdate` call.
- Existing sheet rows are reused, including empty rows between data rows. New rows are appended only when no blank row remains in the current grid.
- Sheets writes use the `userEnteredValue` field mask, so existing cell formatting, borders, colours, data validation and other cell properties are not intentionally overwritten.
- Existing product IDs, variant IDs, `public_slug`, and `public_variant_id` are retained during edits. Missing public IDs are generated in the same general slug-plus-random-suffix format used by the existing Saanko ID convention.
- R2 cleanup runs after the Sheets change has succeeded and a new catalogue read confirms which image URLs remain referenced. This prevents deleting an image still used by another variant or product.

## Important staging behaviour

The Updates table is a browser-memory staging queue. Keep the `/admin` tab open until you click Upload. A refresh, closing the tab, or signing out discards unsent staged form changes. Existing live catalogue data is not changed by Continue; it changes only after the Upload operation succeeds.

Removing an existing image with its X button removes it from the staged product. The actual R2 object is deleted after the corresponding Sheets update succeeds and the backend verifies that no product or variant still references it. This is deliberately safer than deleting the live image immediately when someone is still editing the product.

Deleting a product from the Catalogue table is an immediate operation: its matching Products, Variants and VariantSizes cell values are cleared in one Sheets batch, then unreferenced R2 images are removed. Existing size-chart rows are not automatically deleted, because a size chart may be shared by more than one product.

## 1. Create the R2 bucket

The panel expects this bucket name:

```bash
cf auth login
cf r2 buckets create --name saanko-catalogue-images --location-hint apac
cf r2 buckets list
```

`apac` is an optional location hint suitable to try for an India-based catalogue; Cloudflare only honours the hint when the bucket is first created. If the bucket already exists, keep using that exact bucket name and do not recreate it.

Your existing project uses the Cloudflare CLI configuration (`cf/config`), so continue using the `cf` CLI rather than introducing a separate Wrangler configuration. Cloudflare's current R2 guidance documents the same create/list commands and the `bindings.r2({ name })` binding syntax. See [Cloudflare R2 Workers API setup](https://developers.cloudflare.com/r2/get-started/workers-api/).

The supplied `cloudflare.config.ts` adds:

```ts
SAANKO_IMAGES: bindings.r2({ name: "saanko-catalogue-images" }),
```

The bucket can be created before deploying. If it already exists, do not create another bucket with a different name; the configured name must match exactly.

## 2. Give the website a public image domain

The product catalogue is public, so product image URLs must be publicly readable. The R2 bucket itself remains private by default until you explicitly enable a public access route.

Recommended production setup:

1. In Cloudflare Dashboard, open **R2 Object Storage** and select `saanko-catalogue-images`.
2. Open **Settings → Custom Domains → Add**.
3. Connect a subdomain such as `images.saanko.com` (use a domain/zone managed by the same Cloudflare account as the bucket).
4. Wait until the custom domain status is Active.
5. Set `R2_PUBLIC_BASE_URL=https://images.saanko.com` (replace it with the exact domain you connected; do not add a trailing slash).

Use the bucket's `r2.dev` development URL only for a temporary test. Cloudflare says `r2.dev` is rate-limited and intended for development, while a custom domain is the production path and supports Cloudflare caching/security controls. See [R2 public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/).

The public image base URL should look like:

```text
https://images.saanko.com/catalogue/<product-id>/<variant-id>/<random-file-name>.webp
```

The bucket does not expose a file listing at the root URL. The public website uses the direct object URLs saved in the Google Sheets `images` cells.

## 3. Configure Google Sheets access

1. Enable **Google Sheets API** in the Google Cloud project used by your service account.
2. Open the Google Sheet and share it with the service account's `client_email` as **Editor** (Viewer access is not enough for the admin panel).
3. Copy the spreadsheet ID from the URL:

   `https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit`

4. Set `GOOGLE_SPREADSHEET_ID` to that ID. It must be the same spreadsheet the existing public catalogue reads.
5. Keep the full `GOOGLE_SERVICE_ACCOUNT_JSON` already used by Saanko. It must remain a secret and must never be placed in a `NEXT_PUBLIC_` variable or browser code.

The admin expects the existing four tabs and exact headers:

- `Products`: `product_id, product_title, product_description, product_tags, product_category, product_subcategory, top_highlights, style, about_the_product, size_chart_id, public_slug`
- `Variants`: `product_id, variant_id, product_color, color_hex, badge, availability, images, public_variant_id`
- `VariantSizes`: `product_id, variant_id, sizes, price, discount_type, discount_value, stock_quantity`
- `SizeCharts`: `size_chart_id, chart_name, measurement, unit, XS, S, M, L, XL, 2XL`

The admin API validates these headers before reading or writing. Do not rename the tabs or headers for this panel.

## 4. Configure passwords and secrets locally

Copy `.dev.vars.example` as a reference, then add the following values to the existing project's `.dev.vars`. Do not replace the existing Google service-account JSON; use the same value that currently allows the live catalogue to read the spreadsheet.

```dotenv
GOOGLE_SERVICE_ACCOUNT_JSON=YOUR_EXISTING_SERVICE_ACCOUNT_JSON_ON_ONE_LINE
GOOGLE_SPREADSHEET_ID=YOUR_SPREADSHEET_ID
ADMIN_OWNER_PASSWORD=YOUR_LONG_UNIQUE_OWNER_PASSWORD
ADMIN_CLIENT_PASSWORD=YOUR_LONG_UNIQUE_CLIENT_PASSWORD
ADMIN_SESSION_SECRET=YOUR_RANDOM_64_PLUS_CHARACTER_SECRET
R2_PUBLIC_BASE_URL=https://images.saanko.com
```

To generate a session secret in PowerShell/terminal with Node.js:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Use separate strong passwords for the owner and client. Both credentials currently have the same panel capabilities; their role is recorded in the session and shown in the header. Do not reuse a public website password.

Never commit `.dev.vars` to Git. It should remain ignored by Git.

## 5. Configure production secrets

In Cloudflare Dashboard, open the `saanko` Worker and go to **Settings → Variables and Secrets**. Add these as secrets (not browser-visible variables):

- `GOOGLE_SERVICE_ACCOUNT_JSON`
- `GOOGLE_SPREADSHEET_ID`
- `ADMIN_OWNER_PASSWORD`
- `ADMIN_CLIENT_PASSWORD`
- `ADMIN_SESSION_SECRET`
- `R2_PUBLIC_BASE_URL`

The R2 bucket binding is configured in `cloudflare.config.ts`; it is not a password or API key. Deploy the Worker after configuring the binding and secrets.

## 6. Local testing and R2 remote mode

By default, Cloudflare local development uses local R2 simulation data. Uploads made there do not appear on the public R2 custom domain. If you want to test an upload from localhost against the real bucket, temporarily change the R2 binding in `cloudflare.config.ts` to:

```ts
SAANKO_IMAGES: bindings.r2({
  name: "saanko-catalogue-images",
  dev: { remote: true },
}),
```

Then set `R2_PUBLIC_BASE_URL` to the actual connected public custom domain. This writes test uploads to the real bucket, so use a clearly named test product and delete it afterward. Remove `dev: { remote: true }` when you no longer want local development to write to the production bucket. Cloudflare documents this remote-binding option in its [R2 local development guidance](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/).

## 7. Run and test the panel

From the Saanko project root:

```bash
npm run cf-typegen
npm run dev
```

Open:

```text
http://localhost:5173/admin
```

(Use the same local port printed by your existing Vite/vinext dev command.) Sign in with the owner or client password.

Recommended initial test sequence:

1. Sign in and confirm the Catalogue table matches the existing Google Sheet.
2. Open an existing product, change only its description, Continue, then Upload. Confirm that the product ID, variant IDs and public URLs did not change.
3. Add one test product with one variant and one small image. Continue and Upload. Confirm that the R2 object opens through the image custom domain and the URL is stored in the correct `Variants.images` cell.
4. Edit the test product and remove one image. Upload. Confirm the removed image URL is gone from the sheet and the object is no longer referenced by any other product before cleanup.
5. Remove one variant from an existing test product, Continue and Upload. Confirm only that variant and its VariantSizes rows are cleared.
6. Delete the test product from Catalogue and verify its rows and unreferenced images are removed.

Do not run deletion tests on real customer products until the above test succeeds on a disposable test product.

## Operational notes and limitations in this first version

- The Updates queue is not yet persisted across a browser refresh. Upload staged changes before reloading or closing the tab.
- Upload is one Google Sheets `spreadsheets.batchUpdate` request after the image objects have been uploaded to R2. Google Sheets batch updates are atomic within the spreadsheet request, but R2 and Google Sheets are separate services; the Worker compensates by deleting newly uploaded R2 objects if the Sheets write fails, and delays old-image deletion until after the Sheets write/readback succeeds.
- If the Google Sheets write succeeds but the follow-up readback fails, old R2 images are intentionally retained and a cleanup warning is returned. This avoids deleting a potentially still-referenced object.
- The public catalogue's existing Durable Object refresh cycle remains in place. Depending on when a visitor is connected, the storefront may take up to its existing approximately 60-second refresh interval to receive a new snapshot; the admin table reads Sheets directly after publishing.
- There is no role-based permission split yet: Owner and Client passwords both allow editing, publishing and product deletion. Give each credential only to a trusted person.
- For additional password-guessing protection, add a Cloudflare rate-limit/WAF rule for `POST /api/admin/login` if that feature is available on the account. Use strong, unique passwords and keep `ADMIN_SESSION_SECRET` private.
- The first implementation limits each image to 12 MB and each publish batch to 45 MB after browser-side compression. Use JPG, PNG, WebP or AVIF.
- The image X button removes the image from the staged product. R2 deletion is deferred until Upload succeeds and the image URL is no longer referenced anywhere in the catalogue. This protects live images while a product edit is still being prepared.
