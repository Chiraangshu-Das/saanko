"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, SlidersHorizontal, X } from "lucide-react";
import { SORT_OPTIONS, type SortMode } from "./catalogue-config";
import type {
  ActiveCatalogueFilters,
  CatalogueFilterOptions,
  LabelOption,
} from "./catalogue-types";
import { EMPTY_FILTERS } from "./catalogue-types";

type FilterKey = keyof ActiveCatalogueFilters;
type SheetMode = "filters" | "sort" | null;

type Props = {
  filters: ActiveCatalogueFilters;
  onFiltersChange: (filters: ActiveCatalogueFilters) => void;
  options: CatalogueFilterOptions;
  sort: SortMode;
  onSortChange: (sort: SortMode) => void;
};

const FILTER_SECTIONS: { key: FilterKey; label: string }[] = [
  { key: "tags", label: "Tags" },
  { key: "colors", label: "Colour" },
  { key: "prices", label: "Price" },
  { key: "discounts", label: "Discount" },
  { key: "sizes", label: "Size" },
];

const SHEET_CLOSE_MS = 320;

export default function CatalogueFilters({
  filters,
  onFiltersChange,
  options,
  sort,
  onSortChange,
}: Props) {
  const [sheet, setSheet] = useState<SheetMode>(null);
  const [portalRoot, setPortalRoot] = useState<HTMLElement | null>(null);
  const [closing, setClosing] = useState(false);
  const [activeSection, setActiveSection] = useState<FilterKey>("tags");
  const [draftFilters, setDraftFilters] = useState<ActiveCatalogueFilters>(EMPTY_FILTERS);
  const [draftSort, setDraftSort] = useState<SortMode>(sort);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setPortalRoot(document.body);
  }, []);

  useEffect(() => {
    if (sheet === "filters") setDraftFilters(filters);
    if (sheet === "sort") setDraftSort(sort);
  }, [sheet, filters, sort]);

  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  const selectedChips = useMemo(() => {
    const groups: { key: FilterKey; id: string; label: string }[] = [];
    FILTER_SECTIONS.forEach(({ key, label }) => {
      const sectionOptions = options[key] as LabelOption[];
      filters[key].forEach((id) => {
        const option = sectionOptions.find((item) => item.id === id);
        groups.push({
          key,
          id,
          label: key === "prices" || key === "discounts"
            ? (option?.label ?? id)
            : `${label}: ${option?.label ?? id}`,
        });
      });
    });
    return groups;
  }, [filters, options]);

  function openSheet(nextSheet: Exclude<SheetMode, null>, section?: FilterKey) {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    // Prevent a previously focused search input from retaining focus behind
    // the filter/sort sheet.
    document.querySelector<HTMLInputElement>(".catalogue-search input")?.blur();
    if (section) setActiveSection(section);
    setClosing(false);
    setSheet(nextSheet);
  }

  function closeSheet() {
    if (!sheet || closing) return;
    setClosing(true);
    closeTimer.current = setTimeout(() => {
      setSheet(null);
      setClosing(false);
      closeTimer.current = null;
    }, SHEET_CLOSE_MS);
  }

  function toggleDraft(key: FilterKey, id: string) {
    setDraftFilters((current) => {
      const selected = current[key];
      return {
        ...current,
        [key]: selected.includes(id)
          ? selected.filter((value) => value !== id)
          : [...selected, id],
      };
    });
  }

  function removeSelected(key: FilterKey, id: string) {
    onFiltersChange({
      ...filters,
      [key]: filters[key].filter((value) => value !== id),
    });
  }

  function getSectionOptions(key: FilterKey): LabelOption[] {
    return options[key] as LabelOption[];
  }

  // Keep checked choices at the top of the open filter menu.
  const activeOptions = [...getSectionOptions(activeSection)].sort((a, b) => {
    const aSelected = draftFilters[activeSection].includes(a.id) ? 0 : 1;
    const bSelected = draftFilters[activeSection].includes(b.id) ? 0 : 1;
    return aSelected - bSelected || a.label.localeCompare(b.label);
  });

  return (
    <>
      <div className="catalogue-filter-strip" aria-label="Catalogue filters and sorting">
        <button
          type="button"
          className="catalogue-filter-trigger"
          onClick={() => openSheet("filters")}
          aria-expanded={sheet === "filters"}
          aria-haspopup="dialog"
        >
          <SlidersHorizontal size={16} /> Filters
          {selectedChips.length > 0 && <span className="catalogue-filter-count">{selectedChips.length}</span>}
        </button>

        {selectedChips.map((chip) => (
          <button
            type="button"
            key={`${chip.key}-${chip.id}`}
            className="catalogue-selected-chip"
            onClick={() => removeSelected(chip.key, chip.id)}
            aria-label={`Remove ${chip.label} filter`}
          >
            <span>{chip.label}</span><X size={14} aria-hidden="true" />
          </button>
        ))}

          <button
            type="button"
            className={`catalogue-sort-trigger${sort !== "relevance" ? " is-active" : ""}`}
            onClick={() => openSheet("sort")}
            aria-expanded={sheet === "sort"}
            aria-haspopup="dialog"
          >
            {sort === "relevance" ? "Sort" : SORT_OPTIONS.find((option) => option.value === sort)?.label ?? "Sort"}
            <ChevronDown size={15} />
          </button>

        {FILTER_SECTIONS.map(({ key, label }) => (
          <button
            type="button"
            className={`catalogue-filter-quick${filters[key].length ? " is-active" : ""}`}
            key={key}
            onClick={() => openSheet("filters", key)}
            aria-expanded={sheet === "filters" && activeSection === key}
            aria-haspopup="dialog"
          >
            {label}{filters[key].length > 0 ? ` (${filters[key].length})` : ""}
            <ChevronDown size={14} />
          </button>
        ))}
      </div>

      {sheet && portalRoot && createPortal(
        <div className={`catalogue-sheet-layer catalogue-sheet-layer-${sheet}${closing ? " is-closing" : ""}`} role="presentation">
          <button type="button" className="catalogue-sheet-backdrop" aria-label="Close menu" onClick={closeSheet} />

          {sheet === "filters" ? (
            <section className="catalogue-bottom-sheet catalogue-filter-sheet" role="dialog" aria-modal="true" aria-label="Catalogue filters">
              <header className="catalogue-sheet-header">
                <div>
                  <span className="catalogue-sheet-eyebrow">Refine your selection</span>
                  <h2>Filters</h2>
                </div>
                <button type="button" className="catalogue-sheet-inline-close" onClick={closeSheet} aria-label="Close filters">
                  <X size={20} />
                </button>
              </header>

              <div className="catalogue-filter-sheet-body">
                <nav className="catalogue-filter-sections" aria-label="Filter categories">
                  {FILTER_SECTIONS.map(({ key, label }) => (
                    <button
                      type="button"
                      key={key}
                      className={activeSection === key ? "is-current" : ""}
                      onClick={() => setActiveSection(key)}
                    >
                      <span>{label}</span>
                      {draftFilters[key].length > 0 && <small>{draftFilters[key].length}</small>}
                    </button>
                  ))}
                </nav>

                <div className="catalogue-filter-options">
                  {activeOptions.length === 0 ? (
                    <p className="catalogue-filter-no-options">No {FILTER_SECTIONS.find((item) => item.key === activeSection)?.label.toLowerCase()} options available.</p>
                  ) : activeOptions.map((option) => {
                    const checked = draftFilters[activeSection].includes(option.id);
                    return (
                      <label className="catalogue-filter-option" key={option.id}>
                        <span className="catalogue-filter-option-label">
                          {activeSection === "colors" && option.colorHex && (
                            <i className="catalogue-filter-color-dot" style={{ backgroundColor: option.colorHex }} />
                          )}
                          {option.label}
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDraft(activeSection, option.id)}
                        />
                        <span className="catalogue-filter-checkbox"><Check size={13} /></span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <footer className="catalogue-sheet-footer">
                <button type="button" className="catalogue-sheet-clear" onClick={() => { setDraftFilters(EMPTY_FILTERS); onFiltersChange(EMPTY_FILTERS); closeSheet(); }}>Clear all</button>
                <button type="button" className="catalogue-sheet-apply" onClick={() => { onFiltersChange(draftFilters); closeSheet(); }}>Apply filters</button>
              </footer>
            </section>
          ) : (
            <section className="catalogue-bottom-sheet catalogue-sort-sheet" role="dialog" aria-modal="true" aria-label="Sort products">
              <header className="catalogue-sort-header">
                <h2>Sort by</h2>
                <button
                  type="button"
                  className="catalogue-sheet-inline-close"
                  onClick={closeSheet}
                  aria-label="Close sorting options"
                >
                  <X size={20} />
                </button>
              </header>
              <div className="catalogue-sort-options">
                {SORT_OPTIONS.map((option) => (
                  <label className="catalogue-sort-option" key={option.value}>
                    <input
                      type="radio"
                      name="catalogue-sort"
                      value={option.value}
                      checked={draftSort === option.value}
                      onChange={() => setDraftSort(option.value)}
                    />
                    <span className="catalogue-radio-mark" />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
              <footer className="catalogue-sheet-footer catalogue-sort-footer">
                <button type="button" className="catalogue-sheet-clear" onClick={() => { setDraftSort("relevance"); onSortChange("relevance"); closeSheet(); }}>Reset</button>
                <button type="button" className="catalogue-sheet-apply" onClick={() => { onSortChange(draftSort); closeSheet(); }}>Apply</button>
              </footer>
            </section>
          )}
        </div>,
        portalRoot
      )}
    </>
  );
}
