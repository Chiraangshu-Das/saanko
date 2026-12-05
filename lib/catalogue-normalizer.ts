import type { readCatalogueSheets } from "./google-sheets";

type RawCatalogueSheets =
  Awaited<ReturnType<typeof readCatalogueSheets>>["data"];

export const AVAILABLE_SIZES = [
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "2XL",
] as const;

export type Size = (typeof AVAILABLE_SIZES)[number];

export type DiscountType =
  | "None"
  | "Percentage"
  | "Fixed Amount";

export type Availability =
  | "Available"
  | "Unavailable"
  | "Coming Soon";

export type KeyValuePair = {
  key: string;
  value: string;
};

export type VariantSizeGroup = {
  sizes: Size[];
  price: number;
  discountType: DiscountType;
  discountValue: number;
  stockQuantity: number | null;
  finalPrice: number;
};

export type ProductVariant = {
  variantId: string;
  publicVariantId: string;
  color: string;
  colorHex: string;
  badges: string[];
  availability: Availability;
  images: string[];
  sizeGroups: VariantSizeGroup[];
};

export type SizeChart = {
  sizeChartId: string;
  chartName: string;
  measurements: {
    measurement: string;
    unit: string;
    values: Partial<Record<Size, string>>;
  }[];
};

export type CatalogueProduct = {
  productId: string;
  publicSlug: string;
  title: string;
  description: string;
  tags: string[];
  category: string;
  subcategory: string;
  topHighlights: KeyValuePair[];
  style: KeyValuePair[];
  about: string[];
  sizeChartId: string | null;
  variants: ProductVariant[];
};

export type Catalogue = {
  schemaVersion: 2;
  products: CatalogueProduct[];
  sizeCharts: SizeChart[];
};

const PRODUCT_HEADERS = [
  "product_id",
  "product_title",
  "product_description",
  "product_tags",
  "product_category",
  "product_subcategory",
  "top_highlights",
  "style",
  "about_the_product",
  "size_chart_id",
  "public_slug",
];

const VARIANT_HEADERS = [
  "product_id",
  "variant_id",
  "product_color",
  "color_hex",
  "badge",
  "availability",
  "images",
  "public_variant_id",
];

const VARIANT_SIZE_HEADERS = [
  "product_id",
  "variant_id",
  "sizes",
  "price",
  "discount_type",
  "discount_value",
  "stock_quantity",
];

const SIZE_CHART_HEADERS = [
  "size_chart_id",
  "chart_name",
  "measurement",
  "unit",
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "2XL",
];

function cell(row: string[], index: number): string {
  return (row[index] ?? "").trim();
}

function validatePublicIdentifier(
  value: string,
  field: string,
  sheetName: string,
  rowNumber: number
): string {
  if (!value) {
    throw new Error(
      `${sheetName} row ${rowNumber}: ${field} is required. Generate a permanent value in Google Sheets.`
    );
  }

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) {
    throw new Error(
      `${sheetName} row ${rowNumber}: ${field} must contain lowercase letters, numbers and single hyphens only.`
    );
  }

  return value;
}

// Comma-separated values, such as product tags and badges.
function splitCommaValues(value: string): string[] {
  if (!value) return [];

  return [
    ...new Set(
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    ),
  ];
}

// Key-value fields such as:
// material: Cotton;occasion: Festive;fit: Regular
function parseKeyValuePairs(value: string): KeyValuePair[] {
  if (!value) return [];

  return value
    .split(/[\r\n]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const separatorIndex = entry.indexOf(":");

      if (separatorIndex === -1) {
        throw new Error(
          `Invalid key-value entry "${entry}". Expected key:value.`
        );
      }

      const key = entry.slice(0, separatorIndex).trim();
      const pairValue = entry.slice(separatorIndex + 1).trim();

      if (!key || !pairValue) {
        throw new Error(
          `Invalid key-value entry "${entry}". Both key and value are required.`
        );
      }

      return {
        key,
        value: pairValue,
      };
    });
}

// Each non-empty line is one bullet point.
function parseBulletPoints(value: string): string[] {
  if (!value) return [];

  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

// Each comma-separated URL represents one image.
// Newlines are also accepted for convenience.
function parseImages(value: string): string[] {
  if (!value) return [];

  return [
    ...new Set(
      value
        .split(/[;\r\n]+/)
        .map((url) => url.trim())
        .filter(Boolean)
    ),
  ];
}

function splitMultiValue(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/[,;\n]+/)
        .map((item) => item.trim())
        .filter(Boolean)
    ),
  ];
}

function getDataRows(rows: string[][]): string[][] {
  return rows.slice(1).filter((row) =>
    row.some((value) => value.trim() !== "")
  );
}

function validateHeaders(
  rows: string[][],
  expected: string[],
  sheetName: string
): void {
  const headers = rows[0] ?? [];

  if (headers.length !== expected.length) {
    throw new Error(
      `${sheetName}: expected ${expected.length} columns, received ${headers.length}.`
    );
  }

  expected.forEach((header, index) => {
    if (headers[index]?.trim() !== header) {
      throw new Error(
        `${sheetName}: expected column ${index + 1} to be "${header}", received "${headers[index] ?? ""}".`
      );
    }
  });
}

function parseNumber(
  value: string,
  field: string,
  rowNumber: number
): number {
  const normalized = value.replace(/[₹,\s]/g, "");

  if (!normalized) {
    throw new Error(
      `VariantSizes row ${rowNumber}: ${field} is required.`
    );
  }

  const number = Number(normalized);

  if (!Number.isFinite(number)) {
    throw new Error(
      `VariantSizes row ${rowNumber}: invalid ${field}.`
    );
  }

  return number;
}

function parseStock(
  value: string,
  rowNumber: number
): number | null {
  if (!value) return null;

  const stock = Number(value.replace(/,/g, ""));

  if (!Number.isInteger(stock) || stock < 0) {
    throw new Error(
      `VariantSizes row ${rowNumber}: stock_quantity must be a non-negative integer or blank.`
    );
  }

  return stock;
}

function parseDiscountType(
  value: string,
  rowNumber: number
): DiscountType {
  const normalized = value.trim().toLowerCase();

  if (!normalized || normalized === "none") {
    return "None";
  }

  if (normalized === "percentage") {
    return "Percentage";
  }

  if (
    normalized === "fixed amount" ||
    normalized === "fixed"
  ) {
    return "Fixed Amount";
  }

  throw new Error(
    `VariantSizes row ${rowNumber}: unsupported discount_type "${value}".`
  );
}

function parseAvailability(
  value: string,
  rowNumber: number
): Availability {
  const normalized = value.trim().toLowerCase();

  if (!normalized || normalized === "available") {
    return "Available";
  }

  if (normalized === "unavailable") {
    return "Unavailable";
  }

  if (normalized === "coming soon") {
    return "Coming Soon";
  }

  throw new Error(
    `Variants row ${rowNumber}: unsupported availability "${value}".`
  );
}

function parseSizes(
  value: string,
  rowNumber: number
): Size[] {
  const selected = splitMultiValue(value).map((size) =>
    size.toUpperCase()
  );

  if (selected.length === 0) {
    throw new Error(
      `VariantSizes row ${rowNumber}: sizes cannot be empty.`
    );
  }

  if (selected.includes("ALL")) {
    if (selected.length !== 1) {
      throw new Error(
        `VariantSizes row ${rowNumber}: "All" cannot be combined with individual sizes.`
      );
    }

    return [...AVAILABLE_SIZES];
  }

  const invalid = selected.filter(
    (size) =>
      !AVAILABLE_SIZES.includes(size as Size)
  );

  if (invalid.length > 0) {
    throw new Error(
      `VariantSizes row ${rowNumber}: unsupported sizes: ${invalid.join(", ")}.`
    );
  }

  return [...new Set(selected)] as Size[];
}

function calculateFinalPrice(
  price: number,
  discountType: DiscountType,
  discountValue: number,
  rowNumber: number
): number {
  if (price <= 0) {
    throw new Error(
      `VariantSizes row ${rowNumber}: price must be greater than zero.`
    );
  }

  if (discountValue < 0) {
    throw new Error(
      `VariantSizes row ${rowNumber}: discount_value cannot be negative.`
    );
  }

  let discount = 0;

  if (discountType === "Percentage") {
    if (discountValue > 100) {
      throw new Error(
        `VariantSizes row ${rowNumber}: percentage discount cannot exceed 100.`
      );
    }

    discount = (price * discountValue) / 100;
  }

  if (discountType === "Fixed Amount") {
    discount = discountValue;
  }

  const finalPrice =
    Math.round((price - discount) * 100) / 100;

  if (finalPrice < 0) {
    throw new Error(
      `VariantSizes row ${rowNumber}: discount cannot exceed the price.`
    );
  }

  return finalPrice;
}

function normalizeProducts(
  rows: string[][]
): CatalogueProduct[] {
  const products = new Map<string, CatalogueProduct>();
  const publicSlugs = new Set<string>();

  for (const [index, row] of getDataRows(rows).entries()) {
    const rowNumber = index + 2;
    const productId = cell(row, 0);

    if (!productId) {
      throw new Error(
        `Products row ${rowNumber}: product_id is required.`
      );
    }

    if (products.has(productId)) {
      throw new Error(
        `Products row ${rowNumber}: duplicate product_id "${productId}".`
      );
    }

    const publicSlug = validatePublicIdentifier(
      cell(row, 10),
      "public_slug",
      "Products",
      rowNumber
    );

    if (publicSlugs.has(publicSlug)) {
      throw new Error(
        `Products row ${rowNumber}: duplicate public_slug "${publicSlug}".`
      );
    }
    publicSlugs.add(publicSlug);

    products.set(productId, {
      productId,
      publicSlug,
      title: cell(row, 1),
      description: cell(row, 2),
      tags: splitCommaValues(cell(row, 3)),
      category: cell(row, 4),
      subcategory: cell(row, 5),
      topHighlights: parseKeyValuePairs(cell(row, 6)),
      style: parseKeyValuePairs(cell(row, 7)),
      about: parseBulletPoints(cell(row, 8)),
      sizeChartId: cell(row, 9) || null,
      variants: [],
    });
  }

  return [...products.values()];
}

function normalizeVariants(
  rows: string[][],
  products: CatalogueProduct[]
): void {
  const productMap = new Map(
    products.map((product) => [
      product.productId,
      product,
    ])
  );
  const publicVariantIds = new Set<string>();

  for (const [index, row] of getDataRows(rows).entries()) {
    const rowNumber = index + 2;
    const productId = cell(row, 0);
    const variantId = cell(row, 1);

    const product = productMap.get(productId);

    if (!product) {
      throw new Error(
        `Variants row ${rowNumber}: product "${productId}" does not exist.`
      );
    }

    if (!variantId) {
      throw new Error(
        `Variants row ${rowNumber}: variant_id is required.`
      );
    }

    if (
      product.variants.some(
        (variant) => variant.variantId === variantId
      )
    ) {
      throw new Error(
        `Variants row ${rowNumber}: duplicate variant_id "${variantId}" for product "${productId}".`
      );
    }

    const publicVariantId = validatePublicIdentifier(
      cell(row, 7),
      "public_variant_id",
      "Variants",
      rowNumber
    );

    if (publicVariantIds.has(publicVariantId)) {
      throw new Error(
        `Variants row ${rowNumber}: duplicate public_variant_id "${publicVariantId}".`
      );
    }
    publicVariantIds.add(publicVariantId);

    product.variants.push({
      variantId,
      publicVariantId,
      color: cell(row, 2),
      colorHex: cell(row, 3),
      badges: splitCommaValues(cell(row, 4)),
      availability: parseAvailability(
        cell(row, 5),
        rowNumber
      ),
      images: parseImages(cell(row, 6)),
      sizeGroups: [],
    });
  }
}

function normalizeVariantSizes(
  rows: string[][],
  products: CatalogueProduct[]
): void {
  const productMap = new Map(
    products.map((product) => [
      product.productId,
      product,
    ])
  );

  // Used only for validation. Published data remains grouped.
  const assignedCombinations = new Set<string>();

  for (const [index, row] of getDataRows(rows).entries()) {
    const rowNumber = index + 2;
    const productId = cell(row, 0);
    const product = productMap.get(productId);

    if (!product) {
      throw new Error(
        `VariantSizes row ${rowNumber}: product "${productId}" does not exist.`
      );
    }

    const selectedVariants = splitMultiValue(
      cell(row, 1)
    );

    if (selectedVariants.length === 0) {
      throw new Error(
        `VariantSizes row ${rowNumber}: variant_id cannot be empty.`
      );
    }

    let targetVariants: ProductVariant[];

    if (
      selectedVariants.some(
        (value) => value.toLowerCase() === "all"
      )
    ) {
      if (selectedVariants.length !== 1) {
        throw new Error(
          `VariantSizes row ${rowNumber}: "All" cannot be combined with individual variant IDs.`
        );
      }

      targetVariants = product.variants;
    } else {
      targetVariants = selectedVariants.map((variantId) => {
        const variant = product.variants.find(
          (item) => item.variantId === variantId
        );

        if (!variant) {
          throw new Error(
            `VariantSizes row ${rowNumber}: variant "${variantId}" does not exist for product "${productId}".`
          );
        }

        return variant;
      });
    }

    if (targetVariants.length === 0) {
      throw new Error(
        `VariantSizes row ${rowNumber}: product "${productId}" has no variants.`
      );
    }

    const sizes = parseSizes(
      cell(row, 2),
      rowNumber
    );

    const price = parseNumber(
      cell(row, 3),
      "price",
      rowNumber
    );

    const discountType = parseDiscountType(
      cell(row, 4),
      rowNumber
    );

    const discountValueText = cell(row, 5);

    const discountValue = discountValueText
      ? parseNumber(
          discountValueText,
          "discount_value",
          rowNumber
        )
      : 0;

    const stockQuantity = parseStock(
      cell(row, 6),
      rowNumber
    );

    const finalPrice = calculateFinalPrice(
      price,
      discountType,
      discountValue,
      rowNumber
    );

    for (const variant of targetVariants) {
      // Check every combination for duplicates, but do not
      // create individual size records.
      for (const size of sizes) {
        const key =
          `${productId}:${variant.variantId}:${size}`;

        if (assignedCombinations.has(key)) {
          throw new Error(
            `VariantSizes row ${rowNumber}: duplicate combination ${variant.variantId} / ${size} for product "${productId}".`
          );
        }

        assignedCombinations.add(key);
      }

      // One group per selected variant, preserving the
      // complete sizes array and shared pricing information.
      variant.sizeGroups.push({
        sizes: [...sizes],
        price,
        discountType,
        discountValue,
        stockQuantity,
        finalPrice,
      });
    }
  }

  // Keep size order consistent across the catalogue.
  for (const product of products) {
    for (const variant of product.variants) {
      for (const group of variant.sizeGroups) {
        group.sizes.sort(
          (a, b) =>
            AVAILABLE_SIZES.indexOf(a) -
            AVAILABLE_SIZES.indexOf(b)
        );
      }
    }
  }
}

function normalizeSizeCharts(
  rows: string[][]
): SizeChart[] {
  const charts = new Map<string, SizeChart>();

  for (const [index, row] of getDataRows(rows).entries()) {
    const rowNumber = index + 2;

    const sizeChartId = cell(row, 0);
    const chartName = cell(row, 1);
    const measurement = cell(row, 2);
    const unit = cell(row, 3);

    if (
      !sizeChartId ||
      !chartName ||
      !measurement ||
      !unit
    ) {
      throw new Error(
        `SizeCharts row ${rowNumber}: size_chart_id, chart_name, measurement and unit are required.`
      );
    }

    let chart = charts.get(sizeChartId);

    if (!chart) {
      chart = {
        sizeChartId,
        chartName,
        measurements: [],
      };

      charts.set(sizeChartId, chart);
    } else if (chart.chartName !== chartName) {
      throw new Error(
        `SizeCharts row ${rowNumber}: inconsistent chart_name for "${sizeChartId}".`
      );
    }

    const duplicate = chart.measurements.some(
      (item) =>
        item.measurement === measurement &&
        item.unit === unit
    );

    if (duplicate) {
      throw new Error(
        `SizeCharts row ${rowNumber}: duplicate measurement "${measurement}" in ${unit}.`
      );
    }

    const values: Partial<Record<Size, string>> = {};

    AVAILABLE_SIZES.forEach((size, sizeIndex) => {
      const value = cell(row, sizeIndex + 4);

      if (value) {
        values[size] = value;
      }
    });

    chart.measurements.push({
      measurement,
      unit,
      values,
    });
  }

  return [...charts.values()];
}

export function normalizeCatalogue(
  raw: RawCatalogueSheets
): Catalogue {
  validateHeaders(
    raw.products,
    PRODUCT_HEADERS,
    "Products"
  );

  validateHeaders(
    raw.variants,
    VARIANT_HEADERS,
    "Variants"
  );

  validateHeaders(
    raw.variantSizes,
    VARIANT_SIZE_HEADERS,
    "VariantSizes"
  );

  validateHeaders(
    raw.sizeCharts,
    SIZE_CHART_HEADERS,
    "SizeCharts"
  );

  const products = normalizeProducts(raw.products);

  normalizeVariants(raw.variants, products);

  normalizeVariantSizes(raw.variantSizes, products);

  const sizeCharts = normalizeSizeCharts(
    raw.sizeCharts
  );

  return {
    schemaVersion: 2,
    products,
    sizeCharts,
  };
}
