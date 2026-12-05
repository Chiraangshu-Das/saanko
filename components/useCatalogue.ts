"use client";

import { useContext } from "react";
import { CatalogueContext } from "@/components/CatalogueProvider";
import type { Catalogue } from "@/lib/catalogue-normalizer";

export function useCatalogue() {
  const context = useContext(CatalogueContext);
  if (!context) {
    throw new Error("useCatalogue must be used inside CatalogueProvider.");
  }

  return {
    ...context,
    catalogue: context.catalogue as Catalogue | null,
  };
}
