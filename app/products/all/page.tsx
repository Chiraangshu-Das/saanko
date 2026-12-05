"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  clearProductReturnPath,
  getMostRecentProductReturnPath,
  runProductViewTransition,
} from "@/components/catalogue/product-navigation";

/**
 * `all` is a catalogue filter name, not a permanent product slug.
 * If an older browser-history entry points here, recover the actual
 * originating catalogue/cart URL instead of rendering a fake product.
 */
export default function ProductsAllRecoveryPage() {
  const router = useRouter();

  useEffect(() => {
    const destination = getMostRecentProductReturnPath() ?? "/men/all";
    clearProductReturnPath();
    runProductViewTransition(() => {
      router.replace(destination, { scroll: false });
    });
  }, [router]);

  return (
    <main className="saanko-product-page">
      <div className="saanko-product-state">
        <span className="saanko-product-eyebrow">SAANKO COLLECTION</span>
        <h1>Returning to your collection…</h1>
      </div>
    </main>
  );
}
