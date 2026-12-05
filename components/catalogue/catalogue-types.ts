import type {
  CatalogueProduct,
  ProductVariant,
  SizeChart,
  VariantSizeGroup,
} from "@/lib/catalogue-normalizer";

export type VariantCardModel = {
  key: string;
  product: CatalogueProduct;
  variant: ProductVariant;
  sizeChart: SizeChart | null;
};

export type PriceRangeOption = {
  id: string;
  label: string;
  min: number;
  max: number;
};

export type LabelOption = {
  id: string;
  label: string;
  colorHex?: string;
};

export type CatalogueFilterOptions = {
  tags: LabelOption[];
  colors: LabelOption[];
  prices: PriceRangeOption[];
  discounts: LabelOption[];
  sizes: LabelOption[];
};

export type ActiveCatalogueFilters = {
  tags: string[];
  colors: string[];
  prices: string[];
  discounts: string[];
  sizes: string[];
};

export type PriceInfo = {
  group: VariantSizeGroup | null;
  mrp: number;
  finalPrice: number;
  discountPercent: number;
  hasDiscount: boolean;
  hasMultiplePrices: boolean;
};

export const EMPTY_FILTERS: ActiveCatalogueFilters = {
  tags: [],
  colors: [],
  prices: [],
  discounts: [],
  sizes: [],
};
