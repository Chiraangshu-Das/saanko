"use client";

import ProductCard from "./ProductCard";
import type { VariantCardModel } from "./catalogue-types";

type Props = {
  cards: VariantCardModel[];
  onSelectVariant: (productId: string, currentVariantId: string, targetVariantId: string) => void;
};

export default function ProductGrid({ cards, onSelectVariant }: Props) {
  return (
    <div className="catalogue-product-grid">
      {cards.map((card, index) => (
        <ProductCard
          key={`catalogue-slot-${index}`}
          card={card}
          onSelectVariant={onSelectVariant}
        />
      ))}
    </div>
  );
}
