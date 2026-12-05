"use client";

import { useEffect, useRef, useState } from "react";
import {
  consumeCatalogueSearchFocusRequest,
  FOCUS_SEARCH_EVENT,
} from "./product-navigation";
import { Search, X } from "lucide-react";
import type { CataloguePageConfig } from "./catalogue-config";
import type { VariantCardModel } from "./catalogue-types";

type Props = {
  config: CataloguePageConfig;
  value: string;
  onChange: (value: string) => void;
  suggestions: VariantCardModel[];
  onChooseSuggestion: (card: VariantCardModel) => void;
};

export default function CatalogueSearch({
  config,
  value,
  onChange,
  suggestions,
  onChooseSuggestion,
}: Props) {
  const [placeholderText, setPlaceholderText] = useState("");
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const [focused, setFocused] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const blurTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    const phrases = config.searchPlaceholders;
    if (!phrases.length || value) return;

    const phrase = phrases[phraseIndex % phrases.length];
    let timeout: ReturnType<typeof setTimeout>;

    if (!deleting && placeholderText.length < phrase.length) {
      timeout = setTimeout(() => {
        setPlaceholderText(phrase.slice(0, placeholderText.length + 1));
      }, 72);
    } else if (!deleting) {
      timeout = setTimeout(() => setDeleting(true), 1150);
    } else if (placeholderText.length > 0) {
      timeout = setTimeout(() => {
        setPlaceholderText(placeholderText.slice(0, -1));
      }, 35);
    } else {
      timeout = setTimeout(() => {
        setDeleting(false);
        setPhraseIndex((index) => (index + 1) % phrases.length);
      }, 220);
    }

    return () => clearTimeout(timeout);
  }, [
    config.searchPlaceholders,
    deleting,
    phraseIndex,
    placeholderText,
    value,
  ]);

  useEffect(() => {
    const focusSearch = () => {
      const cataloguePage =
        document.querySelector<HTMLElement>(".catalogue-page");
      // Reset both the catalogue scroll container and window scroll.
      if (cataloguePage) {
        cataloguePage.scrollTo({
          top: 0,
          behavior: "instant",
        });
      }

      window.scrollTo({
        top: 0,
        behavior: "instant",
      });
      // Focus without allowing the browser to change the scroll position.
      inputRef.current?.focus({ preventScroll: true });
      setFocused(true);
    };
    window.addEventListener(FOCUS_SEARCH_EVENT, focusSearch);
    if (consumeCatalogueSearchFocusRequest()) {
      window.requestAnimationFrame(focusSearch);
    }
    return () => {
      window.removeEventListener(FOCUS_SEARCH_EVENT, focusSearch);
      if (blurTimeoutRef.current) {
        clearTimeout(blurTimeoutRef.current);
      }
    };
  }, []);

  const showSuggestions =
    focused && value.trim().length > 0;

  const inputId = `catalogue-search-${config.title
    .toLowerCase()
    .replace(/\s+/g, "-")}`;

  function closeSuggestions() {
    setFocused(false);

    if (blurTimeoutRef.current) {
      clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = null;
    }
  }

  function selectSearchOption(query: string) {
    onChange(query);
    closeSuggestions();
  }

  return (
    <form
      className="catalogue-search-wrap"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        onChange(value.trim());
        closeSuggestions();
      }}
    >
      <div className="catalogue-search">
        <Search size={19} strokeWidth={1.8} aria-hidden="true" />

        <input
          ref={inputRef}
          id={inputId}
          name="catalogue-search"
          type="text"
          value={value}
          onChange={(event) => {
            if (blurTimeoutRef.current) {
              clearTimeout(blurTimeoutRef.current);
              blurTimeoutRef.current = null;
            }

            onChange(event.target.value);
            setFocused(true);
          }}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              onChange(value.trim());
              closeSuggestions();
            }
          }}
          onFocus={() => {
            if (blurTimeoutRef.current) {
              clearTimeout(blurTimeoutRef.current);
              blurTimeoutRef.current = null;
            }

            setFocused(true);
          }}
          onBlur={() => {
            blurTimeoutRef.current = window.setTimeout(() => {
              setFocused(false);
              blurTimeoutRef.current = null;
            }, 140);
          }}
          placeholder={
            value
              ? ""
              : `Search for ${
                  placeholderText ||
                  config.searchPlaceholders[0] ||
                  "products"
                }`
          }
          autoComplete="off"
          aria-label={`Search ${config.title} catalogue`}
          enterKeyHint="search"
        />

        {value && (
          <button
            type="button"
            className="catalogue-search-clear"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onChange("");
              inputRef.current?.focus();
              setFocused(true);
            }}
            aria-label="Clear search"
          >
            <X size={17} />
          </button>
        )}
      </div>

      {showSuggestions && (
        <div
          className="catalogue-search-suggestions"
          role="listbox"
        >
          {/* Current typed search — always first */}
          <button
            type="button"
            className="catalogue-search-suggestion"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              selectSearchOption(value.trim());
            }}
            role="option"
            aria-selected="false"
          >
            <span className="catalogue-search-query-icon">
              <Search size={18} strokeWidth={1.8} />
            </span>

            <span className="catalogue-search-suggestion-copy">
              <strong>
                Search for "{value.trim()}"
              </strong>
            </span>
          </button>

          {/* Existing product suggestions */}
          {suggestions.slice(0, 5).map((card) => (
            <button
              type="button"
              key={card.key}
              className="catalogue-search-suggestion"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onChooseSuggestion(card); closeSuggestions();;
              }}
              role="option"
              aria-selected="false"
            >
              <span className="catalogue-search-suggestion-image">
                {card.variant.images[0] ? (
                  <img
                    src={card.variant.images[0]}
                    alt=""
                  />
                ) : (
                  <span />
                )}
              </span>

              <span className="catalogue-search-suggestion-copy">
                <strong>{card.product.title}</strong>
                <small>
                  {card.variant.color
                    ? `${card.variant.color} · `
                    : ""}
                  {card.product.subcategory}
                </small>
              </span>
            </button>
          ))}
        </div>
      )}
    </form>
  );
}
