"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, ShoppingBag } from "lucide-react";

import { useCatalogue } from "@/components/useCatalogue";
import { useCart } from "@/components/CartProvider";
import type { CartLine, CartLineIdentity } from "@/components/CartProvider";

import CatalogueEmptyState from "@/components/catalogue/CatalogueEmptyState";
import CatalogueFilters from "@/components/catalogue/CatalogueFilters";
import CatalogueSearch from "@/components/catalogue/CatalogueSearch";
import CatalogueSkeleton from "@/components/catalogue/CatalogueSkeleton";
import ProductCard from "@/components/catalogue/ProductCard";
import { getProductPagePath } from "@/components/catalogue/product-links";

import type {
  CataloguePageConfig,
  SortMode,
} from "@/components/catalogue/catalogue-config";

import { EMPTY_FILTERS } from "@/components/catalogue/catalogue-types";
import type {
  ActiveCatalogueFilters,
  VariantCardModel,
} from "@/components/catalogue/catalogue-types";

import {
  buildFilterOptions,
  getCardDiscountPercent,
  getCardStartingPrice,
  getPriceInfo,
  getSearchRelevance,
  getSizeGroupForSize,
  hasActiveSecondaryFilters,
  makeVariantCards,
  matchesSearch,
  matchesSearchSubcategories,
  matchesSecondaryFilters,
  mergeCatalogueFilters,
  normalizeFacet,
  parseCatalogueSearch,
} from "@/components/catalogue/catalogue-utils";

import "@/components/catalogue/catalogue.css";
import "./cart-page.css";

type CartRow = {
  key: string;
  card: VariantCardModel;
  line: CartLine;
};

const CART_PRIMARY_FILTERS: CataloguePageConfig["primaryFilters"] = [
  { label: "All", subcategoryValues: [] },
  { label: "Shirts", subcategoryValues: ["shirts", "shirt"] },
  { label: "Kurtas", subcategoryValues: ["kurtas", "kurta"] },
  {
    label: "Dresses & Coord Sets",
    subcategoryValues: [
      "dresses & coord sets",
      "dresses and coord sets",
      "dresses",
      "coord sets",
    ],
  },
  { label: "Sarees", subcategoryValues: ["sarees", "saree"] },
  { label: "Boys", subcategoryValues: ["boys", "boy"] },
  { label: "Girls", subcategoryValues: ["girls", "girl"] },
  { label: "Couple Sets", subcategoryValues: ["couple sets", "couple set"] },
  { label: "Family Sets", subcategoryValues: ["family sets", "family set"] },
];

const CART_CONFIG: CataloguePageConfig = {
  title: "Your Cart",
  categoryValues: [
    "men",
    "women",
    "kids",
    "kid",
    "family",
    "family edit",
    "the family edit",
  ],
  primaryFilters: CART_PRIMARY_FILTERS,
  searchPlaceholders: [
    "trending shirts and kurtas",
    "new dresses and coord sets",
    "festive sarees",
    "matching couple sets",
    "family sets",
  ],
};

function joinNatural(values: string[]): string {
  if (values.length <= 1) return values[0] ?? "";
  if (values.length === 2) return `${values[0]} and ${values[1]}`;

  return `${values.slice(0, -1).join(", ")}, and ${
    values[values.length - 1]
  }`;
}

function makeCartHeading(
  primaryLabels: string[],
  filters: ActiveCatalogueFilters,
  isAllView: boolean
): string {
  const tags = filters.tags.length ? filters.tags.join(", ") : "";
  const colors = filters.colors.length
    ? joinNatural(filters.colors)
    : "";

  if (isAllView) return "Saanko All collections";

  const categories = joinNatural(primaryLabels);
  const words = [tags, colors, categories].filter(Boolean);

  return `Saanko ${words.join(" ")} Collection`;
}

function lineKey(line: CartLineIdentity): string {
  return `${line.productId}::${line.variantId}::${line.selectedSize}`;
}

function isRequestable(row: CartRow): boolean {
  const availability = row.card.variant.availability;
  const group = getSizeGroupForSize(
    row.card.variant,
    row.line.selectedSize
  );
  const stock = group?.stockQuantity;
  if (!group || availability === "Unavailable") {
    return false;
  }
  if (availability === "Coming Soon") {
    return true;
  }
  return (
    availability === "Available" &&
    (typeof stock !== "number" || stock > 0)
  );
}

function getWhatsAppNumber(): string {
  return (import.meta.env.VITE_SAANKO_WHATSAPP_NUMBER ?? "").replace(
    /\D/g,
    ""
  );
}

export default function CartPage() {
  const { catalogue, status, meta } = useCatalogue();
  const cart = useCart();

  const [primaryFilters, setPrimaryFilters] = useState<string[]>(["All"]);
  const [filters, setFilters] =
    useState<ActiveCatalogueFilters>(EMPTY_FILTERS);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortMode>("relevance");
  const [selectedLineKeys, setSelectedLineKeys] = useState<Set<string>>(
    () => new Set()
  );

  const whatsappNumber = getWhatsAppNumber();

  // Opening the cart acknowledges additions that happened before this visit.
  useEffect(() => {
    if (cart.isHydrated) cart.markCartViewed();
  }, [cart.isHydrated, cart.markCartViewed]);

  const cartItems = cart.items;

  const allCards = useMemo(
    () => (catalogue ? makeVariantCards(catalogue, CART_CONFIG) : []),
    [catalogue]
  );

  const cardsByIdentity = useMemo(
    () => new Map(allCards.map((card) => [card.key, card])),
    [allCards]
  );

  const cartRows = useMemo<CartRow[]>(
    () =>
      cartItems.flatMap((line) => {
        const card = cardsByIdentity.get(
          `${line.productId}::${line.variantId}`
        );

        if (!card) return [];

        return [{ key: lineKey(line), card, line }];
      }),
    [cartItems, cardsByIdentity]
  );

  // Prevent the same missing cart line from being processed twice.
  const handledMissingKeys = useRef(new Set<string>());

  useEffect(() => {
    if (!catalogue || !cart.isHydrated) return;

    const currentKeys = new Set(cartItems.map(lineKey));

    // Allow the same product/size to be processed again if it is
    // added back to the cart in the future.
    for (const key of handledMissingKeys.current) {
      if (!currentKeys.has(key)) {
        handledMissingKeys.current.delete(key);
      }
    }

    const missingLines = cartItems.filter(
      (line) =>
        !cardsByIdentity.has(
          `${line.productId}::${line.variantId}`
        )
    );

    const newlyMissing = missingLines.filter(
      (line) => !handledMissingKeys.current.has(lineKey(line))
    );

    if (newlyMissing.length === 0) return;

    newlyMissing.forEach((line) => {
      handledMissingKeys.current.add(lineKey(line));

      cart.removeItem({
        productId: line.productId,
        variantId: line.variantId,
        selectedSize: line.selectedSize,
      });
    });

    cart.showRemovedItemsNotice(newlyMissing.length);
  }, [
    catalogue,
    cart.isHydrated,
    cartItems,
    cardsByIdentity,
    cart.removeItem,
    cart.showRemovedItemsNotice,
  ]);

  // If the latest spreadsheet snapshot has less stock than was in the cart,
  // bring the saved quantity down to the available amount.
  useEffect(() => {
    for (const row of cartRows) {
      const group = getSizeGroupForSize(
        row.card.variant,
        row.line.selectedSize
      );

      const stock = group?.stockQuantity;

      if (
        typeof stock === "number" &&
        Number.isFinite(stock) &&
        stock > 0 &&
        row.line.quantity > stock
      ) {
        const identity: CartLineIdentity = {
          productId: row.line.productId,
          variantId: row.line.variantId,
          selectedSize: row.line.selectedSize,
        };

        cart.updateQuantity(identity, stock, stock);
      }
    }
  }, [cartRows, cart.updateQuantity]);

  const filterOptions = useMemo(
    () => buildFilterOptions(cartRows.map((row) => row.card)),
    [cartRows]
  );

  const parsedSearch = useMemo(
    () => parseCatalogueSearch(search, filterOptions, CART_CONFIG),
    [search, filterOptions]
  );

  const combinedFilters = useMemo(
    () => mergeCatalogueFilters(filters, parsedSearch.filters),
    [filters, parsedSearch]
  );

  const selectedPrimaryLabels = primaryFilters.filter(
    (label) => label !== "All"
  );

  const selectedPrimary = useMemo(
    () =>
      CART_PRIMARY_FILTERS.filter((item) =>
        selectedPrimaryLabels.includes(item.label)
      ),
    [selectedPrimaryLabels.join("|")]
  );

  const filteredRows = useMemo(
    () =>
      cartRows.filter(({ card }) => {
        const matchesManualPrimary =
          selectedPrimary.length === 0 ||
          selectedPrimary.some((primary) => {
            const accepted = new Set(
              primary.subcategoryValues.map(normalizeFacet)
            );

            return accepted.has(
              normalizeFacet(card.product.subcategory)
            );
          });

        return (
          matchesManualPrimary &&
          matchesSecondaryFilters(
            card,
            combinedFilters,
            filterOptions
          ) &&
          matchesSearchSubcategories(
            card,
            parsedSearch.subcategories
          ) &&
          matchesSearch(card, parsedSearch.remainingQuery)
        );
      }),
    [
      cartRows,
      selectedPrimary,
      combinedFilters,
      filterOptions,
      parsedSearch,
    ]
  );

  const visibleRows = useMemo(() => {
    const rows = [...filteredRows];

    if (sort === "price-asc") {
      rows.sort(
        (a, b) =>
          getCardStartingPrice(a.card) -
          getCardStartingPrice(b.card)
      );
    }

    if (sort === "price-desc") {
      rows.sort(
        (a, b) =>
          getCardStartingPrice(b.card) -
          getCardStartingPrice(a.card)
      );
    }

    if (sort === "discount-desc") {
      rows.sort(
        (a, b) =>
          getCardDiscountPercent(b.card) -
          getCardDiscountPercent(a.card)
      );
    }

    if (sort === "relevance" && parsedSearch.remainingQuery.trim()) {
      rows.sort(
        (a, b) =>
          getSearchRelevance(
            b.card,
            parsedSearch.remainingQuery
          ) -
          getSearchRelevance(
            a.card,
            parsedSearch.remainingQuery
          )
      );
    }

    return rows;
  }, [filteredRows, sort, parsedSearch.remainingQuery]);

  const headingPrimaryLabels = useMemo(() => {
    if (selectedPrimaryLabels.length) {
      return selectedPrimaryLabels;
    }

    if (parsedSearch.subcategories.length) {
      const searched = new Set(
        parsedSearch.subcategories.map(normalizeFacet)
      );

      return CART_PRIMARY_FILTERS.filter((item) =>
        item.subcategoryValues.some((value) =>
          searched.has(normalizeFacet(value))
        )
      ).map((item) => item.label);
    }

    return [];
  }, [
    selectedPrimaryLabels.join("|"),
    parsedSearch.subcategories,
  ]);

  const isAllView =
    selectedPrimaryLabels.length === 0 &&
    parsedSearch.subcategories.length === 0;

  const collectionHeading = makeCartHeading(
    headingPrimaryLabels,
    combinedFilters,
    isAllView
  );

  const collectionSubheadingParts: string[] = [];

  if (combinedFilters.prices.length) {
    const labels = filterOptions.prices
      .filter((option) =>
        combinedFilters.prices.includes(option.id)
      )
      .map((option) => option.label);

    if (labels.length) {
      collectionSubheadingParts.push(
        `Price: ${labels.join(", ")}`
      );
    }
  }

  if (combinedFilters.sizes.length) {
    collectionSubheadingParts.push(
      `Sizes: ${combinedFilters.sizes.join(", ")}`
    );
  }

  if (combinedFilters.discounts.length) {
    const labels = filterOptions.discounts
      .filter((option) =>
        combinedFilters.discounts.includes(option.id)
      )
      .map((option) => option.label);

    if (labels.length) {
      collectionSubheadingParts.push(
        `Discount: ${labels.join(", ")}`
      );
    }
  }

  const collectionSubheading =
    collectionSubheadingParts.join(" · ");

  const selectableVisibleRows = visibleRows.filter(isRequestable);

  const selectedRows = cartRows.filter(
    (row) =>
      selectedLineKeys.has(row.key) && isRequestable(row)
  );

  const selectedTotal = selectedRows.reduce((total, row) => {
    const unitPrice = getPriceInfo(
      row.card.variant,
      row.line.selectedSize
    ).finalPrice;

    return total + unitPrice * row.line.quantity;
  }, 0);

  const selectedVisibleCount = selectableVisibleRows.filter(
    (row) => selectedLineKeys.has(row.key)
  ).length;

  const allVisibleSelected =
    selectableVisibleRows.length > 0 &&
    selectedVisibleCount === selectableVisibleRows.length;

  // Drop selection keys when the underlying line disappears or becomes unavailable.
  useEffect(() => {
    const selectableKeys = new Set(
      cartRows.filter(isRequestable).map((row) => row.key)
    );

    setSelectedLineKeys((current) => {
      const next = new Set(
        [...current].filter((key) => selectableKeys.has(key))
      );

      return next.size === current.size ? current : next;
    });
  }, [cartRows]);

  const loadingCatalogue =
    !catalogue &&
    (status === "connecting" || status === "reconnecting");

  const loadingCart = !cart.isHydrated;

  const hasActivePrimary = selectedPrimaryLabels.length > 0;

  const hasActiveFilters =
    hasActivePrimary ||
    hasActiveSecondaryFilters(filters) ||
    hasActiveSecondaryFilters(parsedSearch.filters) ||
    parsedSearch.subcategories.length > 0 ||
    Boolean(parsedSearch.remainingQuery.trim());

  function togglePrimary(label: string) {
    setPrimaryFilters((current) => {
      if (label === "All") return ["All"];

      const withoutAll = current.filter(
        (item) => item !== "All"
      );

      const next = withoutAll.includes(label)
        ? withoutAll.filter((item) => item !== label)
        : [...withoutAll, label];

      return next.length
        ? CART_PRIMARY_FILTERS
            .filter((item) => next.includes(item.label))
            .map((item) => item.label)
        : ["All"];
    });
  }

  function toggleSelectedLine(key: string) {
    setSelectedLineKeys((current) => {
      const next = new Set(current);

      if (next.has(key)) next.delete(key);
      else next.add(key);

      return next;
    });
  }

  function toggleVisibleSelection() {
    const keys = selectableVisibleRows.map((row) => row.key);

    setSelectedLineKeys((current) => {
      const next = new Set(current);

      if (allVisibleSelected) {
        keys.forEach((key) => next.delete(key));
      } else {
        keys.forEach((key) => next.add(key));
      }

      return next;
    });
  }

  function handleRequestSelected() {
    if (!whatsappNumber || selectedRows.length === 0) return;

    const itemLines = selectedRows.map((row, index) => {
      const { product, variant } = row.card;

      const price = getPriceInfo(
        variant,
        row.line.selectedSize
      ).finalPrice;

      const lineTotal = price * row.line.quantity;

      const productUrl = `${window.location.origin}${getProductPagePath(product, variant)}`;

      return [
        `${index + 1}. ${product.title}${
          variant.color ? ` (${variant.color})` : ""
        }`,
        `   Size: ${row.line.selectedSize} | Qty: ${
          row.line.quantity
        } | Unit: ₹${price.toLocaleString(
          "en-IN"
        )} | Line total: ₹${lineTotal.toLocaleString("en-IN")}`,
        productUrl,
      ].join("\n");
    });

    const message = [
      `Hello Saanko, I would like to request these ${selectedRows.length} items:`,
      "",
      ...itemLines,
      "",
      `Estimated total: ₹${selectedTotal.toLocaleString("en-IN")}`,
      "Please confirm availability and the next steps to purchase.",
    ].join("\n");

    const whatsappUrl =
      `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
        message
      )}`;

    window.open(
      whatsappUrl,
      "_blank",
      "noopener,noreferrer"
    );

    // Remove the requested product/size lines from the cart.
    selectedRows.forEach(({ line }) => {
      cart.removeItem({
        productId: line.productId,
        variantId: line.variantId,
        selectedSize: line.selectedSize,
      });
    });

    setSelectedLineKeys((current) => {
      const next = new Set(current);

      selectedRows.forEach(({ key }) => next.delete(key));

      return next;
    });
  }

  function removeCartLine(line: CartLine) {
    cart.removeItem({
      productId: line.productId,
      variantId: line.variantId,
      selectedSize: line.selectedSize,
    });
  }

  if (loadingCatalogue || loadingCart) {
    return (
      <main className="catalogue-page cart-page">
        <CartPrimaryFilters
          selected={primaryFilters}
          onToggle={togglePrimary}
        />

        <div className="catalogue-search-row">
          <CatalogueSearch
            config={CART_CONFIG}
            value={search}
            onChange={setSearch}
            suggestions={[]}
            onChooseSuggestion={() => undefined}
          />
        </div>

        <div className="catalogue-filter-row">
          <CatalogueFilters
            filters={filters}
            onFiltersChange={setFilters}
            options={filterOptions}
            sort={sort}
            onSortChange={setSort}
          />
        </div>

        <section className="catalogue-results-area">
          <div className="catalogue-collection-heading">
            <h1>{collectionHeading}</h1>
          </div>

          <CatalogueSkeleton />
        </section>
      </main>
    );
  }

  if (!catalogue) {
    return (
      <main className="catalogue-page cart-page">
        <section className="cart-unavailable">
          <h1>Your cart is waiting</h1>
          <p>
            We could not load the live catalogue. Please reconnect
            and try again.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="catalogue-page cart-page">
      <CartPrimaryFilters
        selected={primaryFilters}
        onToggle={togglePrimary}
      />

      <div className="catalogue-search-row">
        <CatalogueSearch
          config={CART_CONFIG}
          value={search}
          onChange={setSearch}
          suggestions={
            search
              ? filteredRows.slice(0, 5).map((row) => row.card)
              : []
          }
          onChooseSuggestion={(card) =>
            setSearch(card.product.title)
          }
        />
      </div>

      <div className="catalogue-filter-row">
        <CatalogueFilters
          filters={filters}
          onFiltersChange={setFilters}
          options={filterOptions}
          sort={sort}
          onSortChange={setSort}
        />
      </div>

      <section className="catalogue-results-area">
        <div className="catalogue-collection-heading">
          <div>
            <h1>{collectionHeading}</h1>

            {collectionSubheading && (
              <p>{collectionSubheading}</p>
            )}
          </div>

          <span className="catalogue-result-count">
            {visibleRows.length}{" "}
            {visibleRows.length === 1 ? "item" : "items"}
          </span>
        </div>

        {cart.removedItemsNoticeCount > 0 && (
          <div className="cart-missing-note" role="status">
            <span>
              {cart.removedItemsNoticeCount}{" "}
              {cart.removedItemsNoticeCount === 1
                ? "item has"
                : "items have"} been removed from your cart because
              they are no longer available in the catalogue.
            </span>

            <button
              type="button"
              className="cart-missing-dismiss"
              onClick={cart.dismissRemovedItemsNotice}
              aria-label="Dismiss notification"
              title="Dismiss"
            >
              ×
            </button>
          </div>
        )}

        {cartRows.length === 0 ? (
          <CartEmptyState />
        ) : visibleRows.length > 0 ? (
          <>
            <div className="cart-bulk-toolbar">
              <label className="cart-select-visible">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  disabled={selectableVisibleRows.length === 0}
                  onChange={toggleVisibleSelection}
                />

                <span>Select all shown</span>
              </label>

              <div className="cart-bulk-request">
                <span>{selectedRows.length} selected</span>

                <strong className="cart-bulk-total">
                  Total: ₹{selectedTotal.toLocaleString("en-IN")}
                </strong>

                <button
                  type="button"
                  onClick={handleRequestSelected}
                  disabled={
                    !whatsappNumber || selectedRows.length === 0
                  }
                  title={
                    !whatsappNumber
                      ? "Set VITE_SAANKO_WHATSAPP_NUMBER to enable WhatsApp requests"
                      : "Request selected products"
                  }
                >
                  <Check size={16} />
                  Request selected on WhatsApp
                </button>
              </div>
            </div>

            <div className="cart-products-scroll">
              <div className="catalogue-product-grid cart-product-grid">
                {visibleRows.map(({ key, card, line }) => (
                  <ProductCard
                    key={key}
                    card={card}
                    mode="cart"
                    cartSize={line.selectedSize}
                    quantity={Math.max(
                      1,
                      Number(line.quantity) || 1
                    )}
                    isSelected={selectedLineKeys.has(key)}
                    isSelectable={isRequestable({
                      key,
                      card,
                      line,
                    })}
                    onToggleSelected={() =>
                      toggleSelectedLine(key)
                    }
                    onRemoveFromCart={() =>
                      removeCartLine(line)
                    }
                    onChangeCartQuantity={(
                      nextQuantity,
                      maxQuantity
                    ) =>
                      cart.updateQuantity(
                        {
                          productId: line.productId,
                          variantId: line.variantId,
                          selectedSize: line.selectedSize,
                        },
                        nextQuantity,
                        maxQuantity
                      )
                    }
                    onChangeCartSize={(
                      nextSize,
                      maxQuantity
                    ) =>
                      cart.updateSize(
                        {
                          productId: line.productId,
                          variantId: line.variantId,
                          selectedSize: line.selectedSize,
                        },
                        nextSize,
                        maxQuantity
                      )
                    }
                  />
                ))}
              </div>
            </div>

            {!whatsappNumber && (
              <p className="cart-whatsapp-note">
                Set <code>VITE_SAANKO_WHATSAPP_NUMBER</code> in your
                environment to enable purchase requests.
              </p>
            )}
          </>
        ) : (
          <CatalogueEmptyState filtered={hasActiveFilters} />
        )}

        {meta?.stale && (
          <p className="catalogue-stale-note">
            Showing the latest saved catalogue while updates
            reconnect.
          </p>
        )}
      </section>
    </main>
  );
}

type CartPrimaryFiltersProps = {
  selected: string[];
  onToggle: (label: string) => void;
};

function CartPrimaryFilters({
  selected,
  onToggle,
}: CartPrimaryFiltersProps) {
  return (
    <nav
      className="catalogue-primary-filters cart-primary-filters"
      aria-label="Cart product categories"
    >
      {CART_PRIMARY_FILTERS.map((filter) => (
        <button
          type="button"
          key={filter.label}
          className={
            selected.includes(filter.label) ? "is-active" : ""
          }
          onClick={() => onToggle(filter.label)}
          aria-pressed={selected.includes(filter.label)}
        >
          {filter.label}
        </button>
      ))}
    </nav>
  );
}

function CartEmptyState() {
  return (
    <div className="cart-empty-state">
      <span className="cart-empty-icon" aria-hidden="true">
        <ShoppingBag size={32} strokeWidth={1.35} />
      </span>

      <p className="cart-empty-eyebrow">
        A little room for something lovely
      </p>

      <h2>Your cart is empty</h2>

      <p>
        Explore the collections and add the pieces you love.
        They’ll be waiting here when you return.
      </p>

      <div className="cart-empty-links">
        <Link href="/men">Explore Men</Link>
        <Link href="/women">Explore Women</Link>
        <Link href="/kids">Explore Kids</Link>
        <Link href="/family-edit">The Family Edit</Link>
      </div>
    </div>
  );
}
