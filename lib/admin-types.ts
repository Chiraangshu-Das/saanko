export const ADMIN_SIZES = ["XS", "S", "M", "L", "XL", "2XL"] as const;
export type AdminSize = (typeof ADMIN_SIZES)[number];
export type AdminAvailability = "Available" | "Unavailable" | "Coming Soon";
export type AdminDiscountType = "None" | "Percentage" | "Fixed Amount";

export type AdminSizeGroup = {
  sizes: AdminSize[];
  price: number;
  discountType: AdminDiscountType;
  discountValue: number | null;
  stockQuantity: number | null;
};

export type AdminProductSizeGroup = AdminSizeGroup & {
  variantIds: string[];
};

export type AdminVariantRecord = {
  variantId: string;
  publicVariantId: string;
  color: string;
  colorHex: string;
  badges: string[];
  availability: AdminAvailability;
  images: string[];
  sizeGroups: AdminSizeGroup[];
};

export type AdminProductRecord = {
  productId: string;
  publicSlug: string;
  title: string;
  description: string;
  tags: string[];
  category: string;
  subcategory: string;
  topHighlights: { key: string; value: string }[];
  style: { key: string; value: string }[];
  about: string[];
  sizeChartId: string | null;
  sizeChartName: string | null;
  sizeGroups: AdminProductSizeGroup[];
  variants: AdminVariantRecord[];
};

export type AdminSizeChartRecord = {
  sizeChartId: string;
  chartName: string;
  measurements: {
    measurement: string;
    unit: string;
    values: Partial<Record<AdminSize, string>>;
  }[];
};

export type AdminCatalogueResponse = {
  products: AdminProductRecord[];
  sizeCharts: AdminSizeChartRecord[];
  categories: string[];
  subcategories: string[];
  colors: string[];
  badges: string[];
  updatedAt: string;
};
