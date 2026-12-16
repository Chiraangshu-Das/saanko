"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import CatalogueEmptyState from "./CatalogueEmptyState";
import CatalogueFilters from "./CatalogueFilters";
import CatalogueSearch from "./CatalogueSearch";
import CatalogueSkeleton from "./CatalogueSkeleton";
import ProductGrid from "./ProductGrid";
import { useCatalogue } from "@/components/useCatalogue";
import type { CataloguePageConfig, SortMode } from "./catalogue-config";
import { EMPTY_FILTERS } from "./catalogue-types";
import type { ActiveCatalogueFilters, VariantCardModel } from "./catalogue-types";
import { getCatalogueScrollPosition, clearCatalogueScrollPosition, } from "./product-navigation";
import {
  buildFilterOptions,
  getCardDiscountPercent,
  getCardStartingPrice,
  getSearchRelevance,
  hasActiveSecondaryFilters,
  mergeCatalogueFilters,
  matchesSearchSubcategories,
  parseCatalogueSearch,
  makeCollectionHeading,
  makeCollectionSubheading,
  normalizeFacet,
  makeVariantCards,
  matchesPrimaryFilter,
  matchesSearch,
  matchesSecondaryFilters,
  reconcileOrder,
} from "./catalogue-utils";
import "./catalogue.css";

type Props = { config: CataloguePageConfig };

function getPrimaryFilterSlug(label: string): string {
  return label
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

type SavedCatalogueViewState = {
  filters: ActiveCatalogueFilters;
  search: string;
  sort: SortMode;
  variantOrder: string[];
};

function getCatalogueViewStorageKey(pathname: string) {
  return `saanko-catalogue-view:${pathname}`;
}

function getSavedCatalogueView(pathname: string): SavedCatalogueViewState | null {
  if (typeof window === "undefined") return null;

  try {
    const saved = window.sessionStorage.getItem(
      getCatalogueViewStorageKey(pathname)
    );

    if (!saved) return null;

    const parsed = JSON.parse(saved);

    return {
      filters: parsed.filters ?? EMPTY_FILTERS,
      search: typeof parsed.search === "string" ? parsed.search : "",
      sort: parsed.sort ?? "relevance",
      variantOrder: Array.isArray(parsed.variantOrder)
        ? parsed.variantOrder
        : [],
    };
  } catch {
    return null;
  }
}

export default function CataloguePage({ config }: Props) {
  const { catalogue, status, meta } = useCatalogue();
  const pathname = usePathname();
  const router = useRouter();
  const pathSegments = pathname.split("/").filter(Boolean);
  const basePath = pathSegments[0] ?? "";
  const routeSlug = pathSegments[1] ?? "";
  const activePrimaryFilter = config.primaryFilters.find((filter) => getPrimaryFilterSlug(filter.label) === routeSlug);
  const primaryLabel = activePrimaryFilter?.label ?? "All";
  const [isRestoringScroll, setIsRestoringScroll] = useState(true);

  useEffect(() => {
    if (!catalogue) return;

    const currentPath =
      `${window.location.pathname}${window.location.search}${window.location.hash}`;

    const savedScroll = getCatalogueScrollPosition(currentPath);

    if (savedScroll === null) {
      setIsRestoringScroll(false);
      return;
    }

    let frameId = 0;
    let attempts = 0;
    let cancelled = false;

    const restoreScroll = () => {
      if (cancelled) return;

      const cataloguePage =
        document.querySelector<HTMLElement>(".catalogue-page");

      const siteContent =
        document.querySelector<HTMLElement>(".site-content");

      const scroller =
        siteContent && getComputedStyle(siteContent).overflowY === "auto"
          ? siteContent
          : cataloguePage;

      if (!scroller) {
        if (attempts++ < 60) {
          frameId = requestAnimationFrame(restoreScroll);
        } else {
          setIsRestoringScroll(false);
        }
        return;
      }

      const maximumScroll = scroller.scrollHeight - scroller.clientHeight;

      if (maximumScroll < savedScroll && attempts++ < 60) {
        frameId = requestAnimationFrame(restoreScroll);
        return;
      }

      scroller.scrollTop = Math.min(savedScroll, maximumScroll);

      clearCatalogueScrollPosition();
      setIsRestoringScroll(false);
    };

    frameId = requestAnimationFrame(restoreScroll);

    return () => {
      cancelled = true;
      cancelAnimationFrame(frameId);
    };
  }, [catalogue, pathname]);

  useEffect(() => {
    if (!basePath) return;
    if (!routeSlug) { router.replace(`/${basePath}/all`); return; }
    if (!activePrimaryFilter) { router.replace(`/${basePath}/all`); }
  }, [basePath, routeSlug, activePrimaryFilter, router]);

  function handlePrimaryChange(label: string) {
    const slug = getPrimaryFilterSlug(label);
    router.push(`/${basePath}/${slug}`);
  }

  const [filters, setFilters] = useState<ActiveCatalogueFilters>(() => getSavedCatalogueView(pathname)?.filters ?? EMPTY_FILTERS);
  const [search, setSearch] = useState(() => getSavedCatalogueView(pathname)?.search ?? "");
  const [sort, setSort] = useState<SortMode>(() => getSavedCatalogueView(pathname)?.sort ?? "relevance");
  const [variantOrder, setVariantOrder] = useState<string[]>(() => getSavedCatalogueView(pathname)?.variantOrder ?? []);

  const allCards = useMemo(() => catalogue ? makeVariantCards(catalogue, config) : [], [catalogue, config]);
  const allKeys = useMemo(() => allCards.map((card) => card.key), [allCards]);
  const keySignature = allKeys.join("|");

  useEffect(() => {
    const savedState: SavedCatalogueViewState = {
      filters,
      search,
      sort,
      variantOrder,
    };

    try {
      window.sessionStorage.setItem(
        getCatalogueViewStorageKey(pathname),
        JSON.stringify(savedState)
      );
    } catch {
      // Ignore storage errors; the catalogue remains usable.
    }
  }, [pathname, filters, search, sort, variantOrder]);

  useEffect(() => { setVariantOrder((current) => reconcileOrder(current, allKeys));}, [keySignature]);

  const cardsByKey = useMemo(() => new Map(allCards.map((card) => [card.key, card])), [allCards]);
  const orderedCards = useMemo(() => {
    const keys = variantOrder.length ? reconcileOrder(variantOrder, allKeys) : allKeys;
    return keys.map((key) => cardsByKey.get(key)).filter((card): card is VariantCardModel => Boolean(card));
  }, [variantOrder, keySignature, cardsByKey, allKeys]);
  const filterOptions = useMemo(() => buildFilterOptions(allCards), [allCards]);
  const categoryAndPrimaryCards = useMemo(() => orderedCards.filter((card) => matchesPrimaryFilter(card, config, primaryLabel)), [orderedCards, config, primaryLabel]);
  const parsedSearch = useMemo(() => parseCatalogueSearch(search, filterOptions, config), [search, filterOptions, config]);
  const combinedFilters = useMemo(() => mergeCatalogueFilters(filters, parsedSearch.filters), [filters, parsedSearch]);

  // If the first remaining search word identifies a product title in this
  // category, interpret the query as a product-name search for the whole list.
  // This keeps "Sopi Kurta" from also returning "Denis Kurta".
  const isProductNameSearch = useMemo(() => {
    const remainingTerms = normalizeFacet(parsedSearch.remainingQuery).split(" ").filter(Boolean);
    if (!remainingTerms.length) return false;
    // If a remaining word matches a known colour keyword,
    // search across all product and variant fields instead.
    const colorTokens = filterOptions.colors.flatMap((option) => normalizeFacet(`${option.label} ${option.id}`).split(" ").filter(Boolean));
    const containsColorKeyword = remainingTerms.some((term) =>
      colorTokens.some(
        (candidate) =>
          candidate === term ||
          candidate.startsWith(term) ||
          term.startsWith(candidate)
      )
    );

    if (containsColorKeyword) return false;
    const firstTerm = remainingTerms[0];
    return categoryAndPrimaryCards.some((card) => normalizeFacet(card.product.title).split(" ").some((word) => word === firstTerm || word.startsWith(firstTerm)));
  }, [
    categoryAndPrimaryCards,
    parsedSearch.remainingQuery,
    filterOptions.colors,
  ]);

  const searchMatches = useMemo(
    () => categoryAndPrimaryCards
      .filter((card) => matchesSecondaryFilters(card, combinedFilters, filterOptions))
      .filter((card) => matchesSearchSubcategories(card, parsedSearch.subcategories))
      .filter((card) => matchesSearch(card, parsedSearch.remainingQuery, isProductNameSearch)),
    [categoryAndPrimaryCards, combinedFilters, filterOptions, parsedSearch, isProductNameSearch]
  );

  // Suggestions are calculated from the whole active category, not only the
  // already-filtered result list. This keeps suggestions useful while typing
  // and allows a new query immediately after selecting an earlier suggestion.
  const suggestionCards = useMemo(() => {
    if (!search.trim()) return [];
    return categoryAndPrimaryCards
      .filter((card) => matchesSecondaryFilters(card, parsedSearch.filters, filterOptions))
      .filter((card) => matchesSearchSubcategories(card, parsedSearch.subcategories))
      .filter((card) => matchesSearch(card,parsedSearch.remainingQuery,isProductNameSearch))
      .sort((a, b) => getSearchRelevance(b, search) - getSearchRelevance(a, search))
      .slice(0, 5);
  }, [search,categoryAndPrimaryCards,parsedSearch,filterOptions,isProductNameSearch,]);

  const visibleCards = useMemo(() => {
    const result = [...searchMatches];
    if (sort === "price-asc") { result.sort((a, b) => getCardStartingPrice(a) - getCardStartingPrice(b)); }
    if (sort === "price-desc") { result.sort((a, b) => getCardStartingPrice(b) - getCardStartingPrice(a)); }
    if (sort === "discount-desc") { result.sort((a, b) => getCardDiscountPercent(b) - getCardDiscountPercent(a)); }
    if (sort === "relevance" && search.trim()) { result.sort((a, b) => getSearchRelevance(b, search) - getSearchRelevance(a, search)); }
    return result;
  }, [searchMatches, sort, search]);

  const isPrimaryFilterActive = primaryLabel !== "All";
  const hasSearchFacetConstraints =
    hasActiveSecondaryFilters(parsedSearch.filters) || parsedSearch.subcategories.length > 0;
  const hasFilters =
    isPrimaryFilterActive || hasActiveSecondaryFilters(filters) || hasSearchFacetConstraints;
  const headingPrimaryLabel = useMemo(() => {
    // When no manual primary filter is active, reflect a subcategory recognised
    // in the search phrase in the collection heading as well.
    if (primaryLabel !== "All" || parsedSearch.subcategories.length !== 1) {
      return primaryLabel;
    }

    const searchedSubcategory = normalizeFacet(parsedSearch.subcategories[0]);
    return config.primaryFilters.find((filter) =>
      filter.subcategoryValues.some((value) => normalizeFacet(value) === searchedSubcategory)
    )?.label ?? primaryLabel;
  }, [primaryLabel, parsedSearch.subcategories, config]);

  const collectionHeading = makeCollectionHeading(config, headingPrimaryLabel, combinedFilters);
  const collectionSubheading = makeCollectionSubheading(combinedFilters, filterOptions);
  const loading = !catalogue && (status === "connecting" || status === "reconnecting");

  function handleVariantSelect(productId: string, currentVariantId: string, targetVariantId: string) {
    if (currentVariantId === targetVariantId) return;

    const target = allCards.find((card) =>
      card.product.productId === productId && card.variant.variantId === targetVariantId
    );

    if (filters.colors.length && target) {
      setFilters((current) => ({ ...current, colors: [target.variant.color] }));
      return;
    }

    const currentKey = `${productId}::${currentVariantId}`;
    const targetKey = `${productId}::${targetVariantId}`;
    setVariantOrder((current) => {
      const order = current.length ? [...current] : [...allKeys];
      const from = order.indexOf(currentKey);
      const to = order.indexOf(targetKey);
      if (from < 0 || to < 0) return order;
      [order[from], order[to]] = [order[to], order[from]];
      return order;
    });
  }

  if (loading) {
    return (
      <main className="catalogue-page">
        <CataloguePageHeader config={config} primaryLabel={primaryLabel} onPrimaryChange={handlePrimaryChange} />
        <div className="catalogue-search-row"><CatalogueSearch config={config} value={search} onChange={setSearch} suggestions={[]} onChooseSuggestion={() => undefined} /></div>
        <div className="catalogue-filter-row"><CatalogueFilters filters={filters} onFiltersChange={setFilters} options={filterOptions} sort={sort} onSortChange={setSort} /></div>
        <section className="catalogue-results-area">
          <div className="catalogue-collection-heading"><h1>{collectionHeading}</h1></div>
          <CatalogueSkeleton />
        </section>
      </main>
    );
  }

  if (!catalogue) {
    return (
      <main className="catalogue-page">
        <CataloguePageHeader config={config} primaryLabel={primaryLabel} onPrimaryChange={handlePrimaryChange} />
        <div className="catalogue-unavailable">
          <h1>Catalogue temporarily unavailable</h1>
          <p>{status === "error" ? "We could not connect to the live catalogue. Please try again." : "The catalogue has not been received yet."}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="catalogue-page">
      <CataloguePageHeader config={config} primaryLabel={primaryLabel} onPrimaryChange={handlePrimaryChange} />

      <div className="catalogue-search-row">
        <CatalogueSearch
          config={config}
          value={search}
          onChange={setSearch}
          suggestions={suggestionCards}
          onChooseSuggestion={(card) =>{router.push(`/products/${card.product.publicSlug}`);}}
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
            {collectionSubheading && <p>{collectionSubheading}</p>}
          </div>
          <span className="catalogue-result-count">{visibleCards.length} {visibleCards.length === 1 ? "piece" : "pieces"}</span>
        </div>

        {visibleCards.length > 0 ? (
          <ProductGrid cards={visibleCards} onSelectVariant={handleVariantSelect} />
        ) : (
          <CatalogueEmptyState filtered={hasFilters} />
        )}

        {meta?.stale && (
          <p className="catalogue-stale-note">Showing the latest saved catalogue while updates reconnect.</p>
        )}
      </section>
    </main>
  );
}

type HeaderProps = {
  config: CataloguePageConfig;
  primaryLabel: string;
  onPrimaryChange: (label: string) => void;
};

function CataloguePageHeader({ config, primaryLabel, onPrimaryChange }: HeaderProps) {
  return (
    <nav className="catalogue-primary-filters" aria-label={`${config.title} product categories`}>
      {config.primaryFilters.map((filter) => (
        <button
          type="button"
          key={filter.label}
          className={primaryLabel === filter.label ? "is-active" : ""}
          onClick={() => onPrimaryChange(filter.label)}
          aria-pressed={primaryLabel === filter.label}
        >
          {filter.label}
        </button>
      ))}
    </nav>
  );
}
