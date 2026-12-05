export type PrimaryFilterConfig = {
  label: string;
  subcategoryValues: string[];
};

export type CataloguePageConfig = {
  title: string;
  categoryValues: string[];
  primaryFilters: PrimaryFilterConfig[];
  searchPlaceholders: string[];
};

export const CATALOGUE_CONFIGS: Record<string, CataloguePageConfig> = {
  men: {
    title: "Men",
    categoryValues: ["men"],
    primaryFilters: [
      { label: "All", subcategoryValues: [] },
      { label: "Shirts", subcategoryValues: ["shirts", "shirt"] },
      { label: "Kurtas", subcategoryValues: ["kurtas", "kurta"] },
    ],
    searchPlaceholders: [
      "trending shirts",
      "new shirts",
      "everyday kurtas",
      "festive kurtas",
      "cotton collections",
    ],
  },
  women: {
    title: "Women",
    categoryValues: ["women"],
    primaryFilters: [
      { label: "All", subcategoryValues: [] },
      {
        label: "Dresses & Coord Sets",
        subcategoryValues: ["dresses & coord sets", "dresses and coord sets", "dresses", "coord sets"],
      },
      { label: "Sarees", subcategoryValues: ["sarees", "saree"] },
    ],
    searchPlaceholders: [
      "trending dresses",
      "new coord sets",
      "festive sarees",
      "everyday styles",
      "new arrivals",
    ],
  },
  kids: {
    title: "Kids",
    categoryValues: ["kids", "kid"],
    primaryFilters: [
      { label: "All", subcategoryValues: [] },
      { label: "Boys", subcategoryValues: ["boys", "boy"] },
      { label: "Girls", subcategoryValues: ["girls", "girl"] },
    ],
    searchPlaceholders: [
      "new looks for boys",
      "festive looks for girls",
      "everyday kidswear",
      "matching sets",
      "new arrivals",
    ],
  },
  "family-edit": {
    title: "The Family Edit",
    categoryValues: ["family edit", "the family edit", "family"],
    primaryFilters: [
      { label: "All", subcategoryValues: [] },
      { label: "Couple Sets", subcategoryValues: ["couple sets", "couple set"] },
      { label: "Family Sets", subcategoryValues: ["family sets", "family set"] },
    ],
    searchPlaceholders: [
      "coordinated couple sets",
      "matching family sets",
      "festive family looks",
      "new matching collections",
      "celebration-ready styles",
    ],
  },
};

export const SORT_OPTIONS = [
  { value: "relevance", label: "Relevance (default)" },
  { value: "price-asc", label: "Price (low to high)" },
  { value: "price-desc", label: "Price (high to low)" },
  { value: "discount-desc", label: "Discount (high to low)" },
] as const;

export type SortMode = (typeof SORT_OPTIONS)[number]["value"];
