import type { CatalogueProduct, ProductVariant } from "@/lib/catalogue-normalizer";

/** Build a durable public URL without exposing mutable Google Sheets IDs. */
export function getProductPagePath(
  product: Pick<CatalogueProduct, "publicSlug">,
  variant?: Pick<ProductVariant, "publicVariantId"> | null
): string {
  const path = `/products/${encodeURIComponent(product.publicSlug)}`;
  return variant
    ? `${path}?variant=${encodeURIComponent(variant.publicVariantId)}`
    : path;
}
