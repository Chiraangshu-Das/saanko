import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";

import ProductDetailPage from "@/components/product/ProductDetailPage";
import { getCatalogueFromSnapshot } from "@/lib/catalogue-server";

export const dynamic = "force-dynamic";

type RouteProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ variant?: string | string[] }>;
};

async function getRequestOrigin(): Promise<string> {
  const configuredOrigin = process.env.NEXT_PUBLIC_SITE_URL;
  if (configuredOrigin) return configuredOrigin.replace(/\/$/, "");

  const requestHeaders = await headers();
  const host = requestHeaders.get("host")
    ?? requestHeaders.get("x-forwarded-host")?.split(",")[0]?.trim()
    ?? "";
  const forwardedProtocol = requestHeaders.get("x-forwarded-proto")?.split(",")[0]?.trim();

  if (host) {
    const protocol = forwardedProtocol || (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
    return `${protocol}://${host}`;
  }

  return "https://localhost";
}

function makeAbsoluteImageUrl(image: string, origin: string): string | null {
  if (!image.trim()) return null;
  try {
    return new URL(image, origin).toString();
  } catch {
    return null;
  }
}

export async function generateMetadata({ params, searchParams }: RouteProps): Promise<Metadata> {
  const [{ slug }, query, origin, catalogue] = await Promise.all([
    params,
    searchParams,
    getRequestOrigin(),
    getCatalogueFromSnapshot(),
  ]);

  const requestedVariant = Array.isArray(query.variant) ? query.variant[0] : query.variant;
  const product = catalogue?.products.find((item) => item.publicSlug === slug);
  const variant = product?.variants.find((item) => item.publicVariantId === requestedVariant)
    ?? product?.variants[0]
    ?? null;

  if (!product) {
    return {
      metadataBase: new URL(origin),
      title: "Product | Saanko",
      description: "Explore traditional and contemporary ethnic wear from Saanko.",
      robots: { index: false, follow: true },
    };
  }

  const title = variant?.color
    ? `${product.title} in ${variant.color} | Saanko`
    : `${product.title} | Saanko`;
  const description = product.description.trim()
    || `Explore ${product.title} from Saanko's ${product.category} collection.`;
  const productPath = `/products/${encodeURIComponent(product.publicSlug)}`;
  const sharePath = variant
    ? `${productPath}?variant=${encodeURIComponent(variant.publicVariantId)}`
    : productPath;
  const image = variant?.images.find(Boolean)
    ?? product.variants.flatMap((item) => item.images).find(Boolean)
    ?? "";
  const imageUrl = makeAbsoluteImageUrl(image, origin);

  return {
    metadataBase: new URL(origin),
    title,
    description: description.slice(0, 200),
    alternates: { canonical: productPath },
    openGraph: {
      type: "website",
      siteName: "Saanko",
      title,
      description: description.slice(0, 200),
      url: sharePath,
      ...(imageUrl ? { images: [{ url: imageUrl, alt: title }] } : {}),
    },
    twitter: {
      card: imageUrl ? "summary_large_image" : "summary",
      title,
      description: description.slice(0, 200),
      ...(imageUrl ? { images: [imageUrl] } : {}),
    },
  };
}

export default async function ProductPage({ params }: RouteProps) {
  const { slug } = await params;

  return (
    <Suspense fallback={<main className="saanko-product-page"><div className="saanko-product-state">Loading product details…</div></main>}>
      <ProductDetailPage slug={slug} />
    </Suspense>
  );
}
