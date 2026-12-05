"use client";

import { useContext } from "react";
import { CatalogueContext } from "@/components/CatalogueProvider";

export function useCatalogueLive() {
  const context = useContext(CatalogueContext);

  if (!context) {
    throw new Error(
      "useCatalogueLive must be used inside CatalogueProvider."
    );
  }

  return context;
}
