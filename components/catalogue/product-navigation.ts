import { startTransition } from "react";

const RETURN_PATH_KEY = "saanko:product-return-path:v2";
const LEGACY_RETURN_PATH_KEY = "saanko:product-return-path:v1";
const FOCUS_SEARCH_KEY = "saanko:focus-catalogue-search:v1";
const CATALOGUE_SCROLL_KEY = "saanko:catalogue-scroll:v1";
const FOCUS_SEARCH_EVENT = "saanko:focus-catalogue-search";

type SavedReturnPath = {
  slug: string;
  path: string;
  savedAt: number;
};

function isSafeReturnPath(path: unknown): path is string {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) {
    return false;
  }

  // Product pages only return to a real catalogue/cart surface.
  return /^\/(men|women|kids|family-edit|cart)(\/|\?|#|$)/.test(path);
}

type SavedCatalogueScroll = {
  path: string;
  scrollTop: number;
};

export function getCatalogueScrollPosition(
  currentPath: string
): number | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.sessionStorage.getItem(CATALOGUE_SCROLL_KEY);
    if (!raw) return null;

    const saved = JSON.parse(raw) as SavedCatalogueScroll;

    if (
      saved.path !== currentPath ||
      typeof saved.scrollTop !== "number" ||
      !Number.isFinite(saved.scrollTop)
    ) {
      return null;
    }

    return Math.max(0, saved.scrollTop);
  } catch {
    return null;
  }
}

export function clearCatalogueScrollPosition(): void {
  try {
    window.sessionStorage.removeItem(CATALOGUE_SCROLL_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}

function readSavedReturnPath(): SavedReturnPath | null {
  if (typeof window === "undefined") return null;

  try {
    const currentRaw = window.sessionStorage.getItem(RETURN_PATH_KEY);
    const legacyRaw = currentRaw
      ? null
      : window.sessionStorage.getItem(LEGACY_RETURN_PATH_KEY);
    const raw = currentRaw ?? legacyRaw;
    if (!raw) return null;

    const saved = JSON.parse(raw) as Partial<SavedReturnPath>;
    if (
      typeof saved.slug !== "string" ||
      !isSafeReturnPath(saved.path)
    ) {
      return null;
    }

    // V3 stored { slug, path } under v1. Migrate it rather than losing the
    // exact source collection when an already-open browser tab uses old code.
    const savedAt = typeof saved.savedAt === "number" ? saved.savedAt : Date.now();
    if (Date.now() - savedAt > 2 * 60 * 60 * 1000) return null;

    const migrated: SavedReturnPath = {
      slug: saved.slug,
      path: saved.path,
      savedAt,
    };

    if (legacyRaw) {
      window.sessionStorage.setItem(RETURN_PATH_KEY, JSON.stringify(migrated));
    }

    return migrated;
  } catch {
    return null;
  }
}

/** Save the exact catalogue/cart URL, including filters and search query. */
export function rememberProductReturnPath(slug: string): void {
  if (typeof window === "undefined") return;

  const path = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (!isSafeReturnPath(path)) return;

  try {
    const catalogueScroller =
      document.querySelector<HTMLElement>(".site-content") ??
      document.querySelector<HTMLElement>(".catalogue-page");

    if (catalogueScroller) {
      const scrollData: SavedCatalogueScroll = {
        path,
        scrollTop: catalogueScroller.scrollTop,
      };

      window.sessionStorage.setItem(
        CATALOGUE_SCROLL_KEY,
        JSON.stringify(scrollData)
      );
    }
  } catch {
    // Product navigation should still work if storage is unavailable.
  }

  try {
    const value: SavedReturnPath = {
      slug,
      path,
      savedAt: Date.now(),
    };
    window.sessionStorage.setItem(RETURN_PATH_KEY, JSON.stringify(value));
  } catch {
    // Product navigation still works if session storage is unavailable.
  }
}

export function getProductReturnPath(slug: string): string | null {
  const saved = readSavedReturnPath();
  return saved?.slug === slug ? saved.path : null;
}

/** Used by the legacy /products/all route to recover the page that opened a product. */
export function getMostRecentProductReturnPath(): string | null {
  return readSavedReturnPath()?.path ?? null;
}

export function clearProductReturnPath(): void {
  try {
    window.sessionStorage.removeItem(RETURN_PATH_KEY);
    window.sessionStorage.removeItem(LEGACY_RETURN_PATH_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}

/**
 * Mark the router update as a React Transition. Named <ViewTransition>
 * elements handle the shared-element animation; this helper deliberately
 * does not call document.startViewTransition or await route painting.
 */
export function runProductViewTransition(callback: () => void): void {
  startTransition(callback);
}

export function requestCatalogueSearchFocus(): void {
  clearCatalogueScrollPosition();
  try {
    window.sessionStorage.setItem(FOCUS_SEARCH_KEY, "1");
  } catch {
    // The event below still handles a currently mounted catalogue page.
  }
  window.dispatchEvent(new Event(FOCUS_SEARCH_EVENT));
}

export function consumeCatalogueSearchFocusRequest(): boolean {
  try {
    const requested = window.sessionStorage.getItem(FOCUS_SEARCH_KEY) === "1";
    if (requested) window.sessionStorage.removeItem(FOCUS_SEARCH_KEY);
    return requested;
  } catch {
    return false;
  }
}

export { FOCUS_SEARCH_EVENT };
