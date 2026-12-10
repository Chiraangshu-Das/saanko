import type { Catalogue, ProductVariant, VariantSizeGroup } from "@/lib/catalogue-normalizer";
import type { CataloguePageConfig } from "./catalogue-config";
import type {
  ActiveCatalogueFilters,
  CatalogueFilterOptions,
  LabelOption,
  PriceInfo,
  PriceRangeOption,
  VariantCardModel,
} from "./catalogue-types";

export function normalizeFacet(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const COLOR_HEX: Record<string, string> = {
  white: "#FFFFFF", ivory: "#FFFFF0", "off white": "#F8F5EC", cream: "#F5E6CC",
  black: "#000000", yellow: "#FFD700", mustard: "#D4A017", gold: "#D4AF37",
  green: "#008000", "dark green": "#006400", "bottle green": "#006A4E", olive: "#808000",
  mint: "#98FF98", teal: "#008080", turquoise: "#40E0D0",
  red: "#DC2626", maroon: "#800000", wine: "#722F37", burgundy: "#800020",
  blue: "#0000FF", navy: "#000080", "navy blue": "#000080", "sky blue": "#87CEEB",
  "light blue": "#ADD8E6", "royal blue": "#4169E1",
  pink: "#FFC0CB", "hot pink": "#FF69B4", peach: "#FFCBA4", coral: "#FF7F50",
  orange: "#FFA500", brown: "#8B4513", beige: "#F5F5DC", tan: "#D2B48C",
  grey: "#808080", gray: "#808080", silver: "#C0C0C0", charcoal: "#36454F",
  purple: "#800080", lavender: "#E6E6FA", violet: "#8F00FF",
};

/** Prefer an explicitly supplied valid hex code; otherwise infer common colour names. */
export function resolveColorHex(colorName: string, suppliedHex?: string | null): string {
  const candidate = (suppliedHex ?? "").trim();
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(candidate)) {
    return candidate;
  }

  const normalized = normalizeFacet(colorName);
  if (!normalized) return "#D8C8B5";
  if (COLOR_HEX[normalized]) return COLOR_HEX[normalized];

  // Also recognise common compound names such as "dark navy blue" or "light green".
  const aliases: [RegExp, string][] = [
    [/\b(?:dark|bottle|forest) green\b/, "#006400"],
    [/\blight green\b/, "#90EE90"],
    [/\bnavy(?: blue)?\b/, "#000080"],
    [/\bsky blue\b/, "#87CEEB"],
    [/\blight blue\b/, "#ADD8E6"],
    [/\boff white\b/, "#F8F5EC"],
  ];
  for (const [pattern, hex] of aliases) {
    if (pattern.test(normalized)) return hex;
  }

  const words = normalized.split(" ");
  for (const word of words) {
    if (COLOR_HEX[word]) return COLOR_HEX[word];
  }
  return "#D8C8B5";
}

function getDiscountFilterId(group: VariantSizeGroup): string | null {
  if (group.discountType === "Percentage" && group.discountValue > 0) {
    return `percentage:${Math.round(group.discountValue)}`;
  }
  if (group.discountType === "Fixed Amount" && group.discountValue > 0) {
    return `fixed:${Math.round(group.discountValue)}`;
  }
  return null;
}

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function getWeightedDisplayScore(
  card: VariantCardModel,
  seed: string
): number {
  const badgeCount = card.variant.badges.filter(Boolean).length;
  const badgeWeight = badgeCount > 0 ? 1.9 + Math.min(badgeCount - 1, 2) * 0.2 : 1;
  const availabilityWeight = card.variant.availability === "Unavailable"
    ? 0.24
    : card.variant.availability === "Coming Soon"
      ? 0.42
      : 1;
  const weight = badgeWeight * availabilityWeight;
  const hash = stableHash(`${seed}:${card.key}`);
  const uniform = (hash + 1) / 4294967297;

  // Exponential-race weighted ordering: higher-weight cards are more likely
  // to appear earlier, but every card still has a chance of being near the top.
  return -Math.log(uniform) / weight;
}

function weightedRandomCardOrder(
  cards: VariantCardModel[],
  seed = Math.random().toString(36).slice(2)
): VariantCardModel[] {
  const remaining = cards
    .map((card) => ({ card, score: getWeightedDisplayScore(card, seed) }))
    .sort((a, b) => a.score - b.score);
  const ordered: VariantCardModel[] = [];
  let previousProductId = "";

  while (remaining.length > 0) {
    // Keep colour variants of the same product apart whenever another product
    // remains, so a product's shades do not form an artificial consecutive block.
    let nextIndex = remaining.findIndex(
      (entry) => entry.card.product.productId !== previousProductId
    );
    if (nextIndex < 0) nextIndex = 0;

    const [next] = remaining.splice(nextIndex, 1);
    ordered.push(next.card);
    previousProductId = next.card.product.productId;
  }

  return ordered;
}

type SavedCatalogueOrder = {
  catalogueKeys: string[];
  order: string[];
};

/**
 * Keeps a category's order stable until its set of product variants changes.
 * When a card is added or removed, the entire category receives a new order.
 */
function getPersistentDisplayOrder(
  cards: VariantCardModel[],
  categoryKey: string
): VariantCardModel[] {
  const storageKey = `saanko:catalogue-order:v2:${normalizeFacet(categoryKey)}`;
  const catalogueKeys = cards.map((card) => card.key).sort();

  // Catalogue data is normally populated on the client through the catalogue
  // provider. Keep a safe fallback for any server-side call.
  if (typeof window === "undefined") {
    return weightedRandomCardOrder(cards);
  }

  try {
    const savedValue = window.localStorage.getItem(storageKey);
    const saved: SavedCatalogueOrder | null = savedValue
      ? JSON.parse(savedValue)
      : null;

    const sameCatalogue =
      saved !== null &&
      Array.isArray(saved.catalogueKeys) &&
      saved.catalogueKeys.length === catalogueKeys.length &&
      saved.catalogueKeys.every(
        (key, index) => key === catalogueKeys[index]
      );

    if (sameCatalogue && Array.isArray(saved.order)) {
      const cardsByKey = new Map(cards.map((card) => [card.key, card]));
      const restoredKeys = saved.order;
      const restoredOrder = restoredKeys
        .filter((key) => cardsByKey.has(key))
        .map((key) => cardsByKey.get(key)!);
      const restoredKeySet = new Set(restoredKeys);

      // Validate the saved order before using it, in case localStorage contains
      // an old, incomplete, or manually modified value.
      if (
        restoredOrder.length === cards.length &&
        restoredKeySet.size === cards.length &&
        catalogueKeys.every((key) => restoredKeySet.has(key))
      ) {
        return restoredOrder;
      }
    }

    // The category's product/variant set has changed: randomize every card.
    const newOrder = weightedRandomCardOrder(cards);
    const newSavedOrder: SavedCatalogueOrder = {
      catalogueKeys,
      order: newOrder.map((card) => card.key),
    };

    window.localStorage.setItem(storageKey, JSON.stringify(newSavedOrder));
    return newOrder;
  } catch {
    // If browser storage is unavailable, still show a usable randomized list.
    return weightedRandomCardOrder(cards);
  }
}

export function makeVariantCards(
  catalogue: Catalogue,
  config: CataloguePageConfig
): VariantCardModel[] {
  const categories = new Set(config.categoryValues.map(normalizeFacet));
  const sizeCharts = new Map(catalogue.sizeCharts.map((chart) => [chart.sizeChartId, chart]));

  const cards = catalogue.products
    .filter((product) => categories.has(normalizeFacet(product.category)))
    .flatMap((product) =>
      product.variants.map((variant) => ({
        key: `${product.productId}::${variant.variantId}`,
        product,
        variant,
        sizeChart: product.sizeChartId ? sizeCharts.get(product.sizeChartId) ?? null : null,
      }))
    );

  return getPersistentDisplayOrder(
    cards,
    config.categoryValues.join("-") || config.title
  );
}

export function matchesPrimaryFilter(
  card: VariantCardModel,
  config: CataloguePageConfig,
  activeLabel: string
): boolean {
  const selected = config.primaryFilters.find((filter) => filter.label === activeLabel);
  if (!selected || selected.subcategoryValues.length === 0) return true;

  const accepted = new Set(selected.subcategoryValues.map(normalizeFacet));
  return accepted.has(normalizeFacet(card.product.subcategory));
}

export function getPriceInfo(
  variant: ProductVariant,
  selectedSize?: string
): PriceInfo {
  const groups = variant.sizeGroups;
  const selectedGroup = selectedSize
    ? groups.find((group) => group.sizes.includes(selectedSize as never)) ?? null
    : null;
  const group = selectedGroup ??
    [...groups].sort((a, b) => a.finalPrice - b.finalPrice)[0] ?? null;
  const distinctPrices = new Set(groups.map((item) => item.finalPrice));
  const mrp = group?.price ?? 0;
  const finalPrice = group?.finalPrice ?? mrp;
  const discountPercent = mrp > 0
    ? Math.max(0, ((mrp - finalPrice) / mrp) * 100)
    : 0;

  return {
    group,
    mrp,
    finalPrice,
    discountPercent,
    hasDiscount: Boolean(group && group.discountType !== "None" && group.discountValue > 0 && finalPrice < mrp),
    hasMultiplePrices: distinctPrices.size > 1,
  };
}

function getGroupDiscountPercent(group: VariantSizeGroup): number {
  if (group.price <= 0) return 0;
  return Math.max(0, ((group.price - group.finalPrice) / group.price) * 100);
}

export function getCardDiscountPercent(card: VariantCardModel): number {
  return card.variant.sizeGroups.reduce(
    (largest, group) => Math.max(largest, getGroupDiscountPercent(group)),
    0
  );
}

export function getCardStartingPrice(card: VariantCardModel): number {
  if (!card.variant.sizeGroups.length) return 0;
  return Math.min(...card.variant.sizeGroups.map((group) => group.finalPrice));
}

function uniqueOptions(values: string[]): LabelOption[] {
  return [...new Set(values.filter(Boolean))]
    .sort((a, b) => a.localeCompare(b))
    .map((value) => ({ id: value, label: value }));
}

function makePriceRanges(cards: VariantCardModel[]): PriceRangeOption[] {
  const prices = cards.flatMap((card) =>
    card.variant.sizeGroups.map((group) => group.finalPrice)
  ).filter((price) => Number.isFinite(price) && price >= 0);

  if (!prices.length) return [];

  const lowest = Math.min(...prices);
  const highest = Math.max(...prices);
  const step = highest - lowest <= 5000 ? 200 : 1000;
  const firstBoundary = Math.max(step, Math.ceil((lowest + 1) / step) * step);
  const options: PriceRangeOption[] = [
    {
      id: `under-${firstBoundary}`,
      label: `Under ₹${firstBoundary.toLocaleString("en-IN")}`,
      min: 0,
      max: firstBoundary - 0.01,
    },
  ];

  let lower = firstBoundary;
  while (lower <= highest) {
    const upper = lower + step;
    options.push({
      id: `${lower}-${upper}`,
      label: `₹${lower.toLocaleString("en-IN")} – ₹${upper.toLocaleString("en-IN")}`,
      min: lower,
      max: upper - 0.01,
    });
    lower = upper;
  }

  const last = options[options.length - 1];
  if (last.max < highest) {
    options.push({
      id: `above-${last.max + 0.01}`,
      label: `Above ₹${Math.floor(last.max).toLocaleString("en-IN")}`,
      min: last.max + 0.01,
      max: Number.POSITIVE_INFINITY,
    });
  }

  return options;
}

export function buildFilterOptions(cards: VariantCardModel[]): CatalogueFilterOptions {
  const tags = uniqueOptions(cards.flatMap(({ product, variant }) => [
    ...product.tags,
    ...variant.badges,
  ]));

  const colorMap = new Map<string, LabelOption>();
  for (const { variant } of cards) {
    if (!variant.color) continue;
    if (!colorMap.has(variant.color)) {
      colorMap.set(variant.color, {
        id: variant.color,
        label: variant.color,
        colorHex: resolveColorHex(variant.color, variant.colorHex),
      });
    }
  }

  const discountOptions = new Map<string, LabelOption>();
  for (const { variant } of cards) {
    for (const group of variant.sizeGroups) {
      const id = getDiscountFilterId(group);
      if (!id || discountOptions.has(id)) continue;
      const value = Math.round(group.discountValue).toLocaleString("en-IN");
      discountOptions.set(id, {
        id,
        label: id.startsWith("percentage:") ? `${value}% off` : `₹${value} off`,
      });
    }
  }

  return {
    tags,
    colors: [...colorMap.values()].sort((a, b) => a.label.localeCompare(b.label)),
    prices: makePriceRanges(cards),
    discounts: [...discountOptions.values()].sort((a, b) => {
      const aValue = Number(a.id.split(":")[1] ?? 0);
      const bValue = Number(b.id.split(":")[1] ?? 0);
      return aValue - bValue || a.id.localeCompare(b.id);
    }),
    sizes: uniqueOptions(cards.flatMap(({ variant }) =>
      variant.sizeGroups.flatMap((group) => group.sizes)
    )).sort((a, b) => {
      const order = ["XS", "S", "M", "L", "XL", "2XL"];
      return order.indexOf(a.id) - order.indexOf(b.id);
    }),
  };
}

export function matchesSecondaryFilters(
  card: VariantCardModel,
  filters: ActiveCatalogueFilters,
  options: CatalogueFilterOptions
): boolean {
  const { product, variant } = card;
  const cardTags = [...product.tags, ...variant.badges];

  if (filters.tags.length && !filters.tags.some((tag) => cardTags.includes(tag))) return false;
  if (filters.colors.length && !filters.colors.includes(variant.color)) return false;

  if (filters.prices.length) {
    const ranges = options.prices.filter((range) => filters.prices.includes(range.id));
    const matchesPrice = variant.sizeGroups.some((group) =>
      ranges.some((range) => group.finalPrice >= range.min && group.finalPrice <= range.max)
    );
    if (!matchesPrice) return false;
  }

  if (filters.discounts.length) {
    const selectedDiscounts = new Set(filters.discounts);
    const matchesDiscount = variant.sizeGroups.some((group) => {
      const id = getDiscountFilterId(group);
      return id !== null && selectedDiscounts.has(id);
    });
    if (!matchesDiscount) return false;
  }

  if (filters.sizes.length) {
    const matchesSize = variant.sizeGroups.some((group) =>
      filters.sizes.some((size) => group.sizes.includes(size as never))
    );
    if (!matchesSize) return false;
  }

  return true;
}

export type ParsedCatalogueSearch = {
  filters: ActiveCatalogueFilters;
  subcategories: string[];
  remainingQuery: string;
};

type SearchPhraseCandidate = {
  phrase: string;
  values: string[];
};

/**
 * Match known filter values as whole word sequences. Longer phrases are
 * matched first so "Best Seller" wins over a possible shorter "Seller" tag.
 */
function matchSearchPhrases(
  tokens: string[],
  candidates: SearchPhraseCandidate[],
  blockedIndexes: Set<number> = new Set()
): { values: string[]; matchedIndexes: Set<number> } {
  const normalizedCandidates = candidates
    .map((candidate) => ({
      values: candidate.values,
      tokens: normalizeFacet(candidate.phrase).split(" ").filter(Boolean),
    }))
    .filter((candidate) => candidate.tokens.length > 0)
    .sort((a, b) => b.tokens.length - a.tokens.length);

  const matchedValues = new Set<string>();
  const occupiedIndexes = new Set(blockedIndexes);

  for (const candidate of normalizedCandidates) {
    const width = candidate.tokens.length;

    for (let start = 0; start <= tokens.length - width; start += 1) {
      const indexes = Array.from(
        { length: width },
        (_, offset) => start + offset
      );

      if (indexes.some((index) => occupiedIndexes.has(index))) {
        continue;
      }

      const matches = candidate.tokens.every(
        (candidateToken, offset) =>
          tokens[start + offset] === candidateToken
      );

      if (!matches) continue;

      candidate.values.forEach((value) => matchedValues.add(value));
      indexes.forEach((index) => occupiedIndexes.add(index));
    }
  }

  return {
    values: [...matchedValues],
    matchedIndexes: occupiedIndexes,
  };
}

function matchColorSearchPhrases(
  tokens: string[],
  candidates: SearchPhraseCandidate[],
  blockedIndexes: Set<number>
): { values: string[]; matchedIndexes: Set<number> } {
  const exactResult = matchSearchPhrases(
    tokens,
    candidates,
    blockedIndexes
  );

  const matchedValues = new Set(exactResult.values);
  const occupiedIndexes = new Set(exactResult.matchedIndexes);

  const normalizedCandidates = candidates
    .map((candidate) => ({
      values: candidate.values,
      tokens: normalizeFacet(candidate.phrase).split(" ").filter(Boolean),
    }))
    .filter((candidate) => candidate.tokens.length > 0);

  tokens.forEach((token, index) => {
    if (occupiedIndexes.has(index)) return;

    for (const candidate of normalizedCandidates) {
      const matchesColourWord = candidate.tokens.some(
        (candidateToken) => tokenMatchesSearch(token, candidateToken)
      );

      if (!matchesColourWord) continue;

      candidate.values.forEach((value) => matchedValues.add(value));
      occupiedIndexes.add(index);
    }
  });

  return {
    values: [...matchedValues],
    matchedIndexes: occupiedIndexes,
  };
}

/**
 * Turns natural-language search into the same facet groups used by the filter
 * drawer. Within one facet group values are ORed; separate groups are ANDed.
 * Words that are not recognised as facets remain a normal all-fields search.
 */
export function parseCatalogueSearch(
  query: string,
  options: CatalogueFilterOptions,
  config: CataloguePageConfig
): ParsedCatalogueSearch {
  const tokens = normalizeFacet(query).split(" ").filter(Boolean);

  const filters: ActiveCatalogueFilters = {
    tags: [],
    colors: [],
    prices: [],
    discounts: [],
    sizes: [],
  };

  const globallyMatchedIndexes = new Set<number>();

  // Colours are parsed first so a word such as "black" is recognised
  // as a colour before other facets attempt to consume it.
  const filterKeys = [
    "colors",
    "tags",
    "prices",
    "discounts",
    "sizes",
  ] as const;

  for (const key of filterKeys) {
    const sectionOptions = options[key] as LabelOption[];

    const candidates: SearchPhraseCandidate[] = sectionOptions.flatMap(
      (option) => [
        { phrase: option.label, values: [option.id] },
        { phrase: option.id, values: [option.id] },
      ]
    );

    const result =
      key === "colors"
        ? matchColorSearchPhrases(
            tokens,
            candidates,
            globallyMatchedIndexes
          )
        : matchSearchPhrases(
            tokens,
            candidates,
            globallyMatchedIndexes
          );

    filters[key] = result.values;

    result.matchedIndexes.forEach((index) => {
      globallyMatchedIndexes.add(index);
    });
  }

  const subcategoryCandidates: SearchPhraseCandidate[] =
    config.primaryFilters
      .filter((filter) => filter.subcategoryValues.length > 0)
      .flatMap((filter) => [
        {
          phrase: filter.label,
          values: filter.subcategoryValues,
        },
        ...filter.subcategoryValues.map((value) => ({
          phrase: value,
          values: [value],
        })),
      ]);

  const subcategoryResult = matchSearchPhrases(
    tokens,
    subcategoryCandidates,
    globallyMatchedIndexes
  );

  subcategoryResult.matchedIndexes.forEach((index) => {
    globallyMatchedIndexes.add(index);
  });

  const ignoredWords = new Set([
    "and",
    "or",
    "with",
    "for",
    "in",
    "of",
    "the",
    "a",
    "an",
    "by",
    "on",
    "to",
    "from",
    "tag",
    "tags",
    "color",
    "colour",
    "size",
    "category",
    "subcategory",
  ]);

  const remainingQuery = tokens
    .filter(
      (token, index) =>
        !globallyMatchedIndexes.has(index) &&
        !ignoredWords.has(token)
    )
    .join(" ");

  return {
    filters,
    subcategories: subcategoryResult.values,
    remainingQuery,
  };
}

/** Combine manually chosen and search-derived selections using OR per facet. */
export function mergeCatalogueFilters(
  manual: ActiveCatalogueFilters,
  fromSearch: ActiveCatalogueFilters
): ActiveCatalogueFilters {
  return {
    tags: [...new Set([...manual.tags, ...fromSearch.tags])],
    colors: [...new Set([...manual.colors, ...fromSearch.colors])],
    prices: [...new Set([...manual.prices, ...fromSearch.prices])],
    discounts: [...new Set([...manual.discounts, ...fromSearch.discounts])],
    sizes: [...new Set([...manual.sizes, ...fromSearch.sizes])],
  };
}

export function matchesSearchSubcategories(
  card: VariantCardModel,
  subcategories: string[]
): boolean {
  if (subcategories.length === 0) return true;

  const productTokens = normalizeFacet(card.product.subcategory)
    .split(" ")
    .filter(Boolean);

  if (productTokens.length === 0) return false;

  // Sheet values may be singular, plural, or include a longer label such as
  // "Men's Kurtas". Compare words instead of requiring the whole cell to be
  // identical to the search synonym (e.g. "kurta" vs "kurtas").
  return subcategories.some((subcategory) => {
    const candidateTokens = normalizeFacet(subcategory)
      .split(" ")
      .filter(Boolean);

    return candidateTokens.length > 0 && candidateTokens.every((term) =>
      productTokens.some((candidate) => tokenMatchesSearch(term, candidate))
    );
  });
}

function flattenSearchableValues(card: VariantCardModel): string[] {
  const { product, variant, sizeChart } = card;

  // Search the complete normalized row objects so newly added spreadsheet
  // columns become searchable without needing another hand-maintained list.
  return [
    JSON.stringify(product) ?? "",
    JSON.stringify(variant) ?? "",
    JSON.stringify(sizeChart ?? {}) ?? "",
  ];
}

function editDistance(left: string, right: string): number {
  if (left === right) return 0;
  if (!left.length) return right.length;
  if (!right.length) return left.length;

  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= right.length; j += 1) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1)
      );
    }
    previous = current;
  }
  return previous[right.length];
}

function tokenMatchesSearch(term: string, candidate: string): boolean {
  if (candidate === term || candidate.startsWith(term) || term.startsWith(candidate)) {
    return true;
  }

  // Permit small typing mistakes without making short words match unrelated
  // products. Longer words can tolerate one additional edit.
  const maxDistance = term.length >= 7 ? 2 : 1;
  return Math.abs(term.length - candidate.length) <= maxDistance
    && editDistance(term, candidate) <= maxDistance;
}

export function matchesSearch(
  card: VariantCardModel,
  query: string,
  restrictToProductName = false
): boolean {
  const terms = normalizeFacet(query).split(" ").filter(Boolean);
  if (!terms.length) return true;

  const titleTokens = normalizeFacet(card.product.title).split(" ").filter(Boolean);
  const subcategoryTokens = normalizeFacet(card.product.subcategory).split(" ").filter(Boolean);

  if (restrictToProductName) {
    // Product-name searches stay within the title and subcategory. This avoids
    // unrelated products matching because the searched name appears in their
    // descriptions, tags, or other spreadsheet fields.
    const productNameTokens = [...titleTokens, ...subcategoryTokens];
    return terms.every((term) =>
      productNameTokens.some((candidate) => tokenMatchesSearch(term, candidate))
    );
  }

  const searchable = normalizeFacet(flattenSearchableValues(card).join(" "));
  const searchableTokens = [...new Set(searchable.split(" ").filter(Boolean))];

  // Descriptive searches can match product and variant fields.
  return terms.every((term) =>
    searchableTokens.some((candidate) => tokenMatchesSearch(term, candidate))
  );
}

export function getSearchRelevance(card: VariantCardModel, query: string): number {
  const terms = normalizeFacet(query).split(" ").filter(Boolean);
  if (!terms.length) return 0;

  const title = normalizeFacet(card.product.title);
  const description = normalizeFacet(card.product.description);
  const tags = normalizeFacet([...card.product.tags, ...card.variant.badges].join(" "));
  const color = normalizeFacet(card.variant.color);
  const allTokens = normalizeFacet(flattenSearchableValues(card).join(" ")).split(" ");

  let score = 0;
  for (const term of terms) {
    if (title.split(" ").some((word) => tokenMatchesSearch(term, word))) score += 10;
    else if (description.split(" ").some((word) => tokenMatchesSearch(term, word))) score += 4;
    else if (tags.split(" ").some((word) => tokenMatchesSearch(term, word))) score += 6;
    else if (color.split(" ").some((word) => tokenMatchesSearch(term, word))) score += 4;
    else if (allTokens.some((word) => tokenMatchesSearch(term, word))) score += 1;
  }
  return score;
}

export function hasActiveSecondaryFilters(filters: ActiveCatalogueFilters): boolean {
  return Object.values(filters).some((values) => values.length > 0);
}

function joinNatural(values: string[]): string {
  if (values.length <= 1) return values[0] ?? "";
  if (values.length === 2) return `${values[0]} and ${values[1]}`;
  return `${values.slice(0, -1).join(", ")}, and ${values[values.length - 1]}`;
}

export function makeCollectionHeading(
  config: CataloguePageConfig,
  primaryLabel: string,
  filters: ActiveCatalogueFilters
): string {
  const selectedPrimary = config.primaryFilters.find((item) => item.label === primaryLabel);
  const categoryLabels = selectedPrimary?.subcategoryValues.length
    ? [selectedPrimary.label]
    : config.primaryFilters.filter((item) => item.subcategoryValues.length).map((item) => item.label);

  // Include every selected tag in the collection title, not only the first one.
  const tags = filters.tags.length ? filters.tags.join(", ") : "";
  const color = filters.colors.length ? joinNatural(filters.colors) : "";
  const words = [tags, color, joinNatural(categoryLabels)].filter(Boolean);
  return `Saanko ${words.join(" ")} Collection`;
}

export function makeCollectionSubheading(
  filters: ActiveCatalogueFilters,
  options: CatalogueFilterOptions
): string {
  const details: string[] = [];
  const ranges = options.prices.filter((item) => filters.prices.includes(item.id));
  if (ranges.length) details.push(`Price: ${ranges.map((range) => range.label).join(", ")}`);
  if (filters.sizes.length) details.push(`Sizes: ${filters.sizes.join(", ")}`);
  if (filters.discounts.length) {
    const discountLabels = options.discounts
      .filter((option) => filters.discounts.includes(option.id))
      .map((option) => option.label);
    if (discountLabels.length) details.push(`Discount: ${discountLabels.join(", ")}`);
  }
  return details.join(" · ");
}

export function reconcileOrder(previous: string[], nextKeys: string[]): string[] {
  const available = new Set(nextKeys);
  const kept = previous.filter((key) => available.has(key));
  const keptSet = new Set(kept);
  return [...kept, ...nextKeys.filter((key) => !keptSet.has(key))];
}

export function getSizeGroupForSize(
  variant: ProductVariant,
  size: string
): VariantSizeGroup | undefined {
  return variant.sizeGroups.find((group) => group.sizes.includes(size as never));
}
