"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";

export type CartLine = {
  productId: string;
  variantId: string;
  selectedSize: string;
  quantity: number;
};

export type CartLineIdentity = Pick<CartLine, "productId" | "variantId" | "selectedSize">;

type StoredCart = {
  items: CartLine[];
  unseenAdditions: number;
  pendingAdditions?: Record<string, number>;
};

type CartContextValue = {
  items: CartLine[];
  unseenAdditions: number;
  isHydrated: boolean;
  removedItemsNoticeCount: number;
  showRemovedItemsNotice: (count: number) => void;
  dismissRemovedItemsNotice: () => void;
  addItem: (item: CartLineIdentity, maxQuantity?: number | null) => void;
  removeItem: (item: CartLineIdentity) => void;
  hasItem: (item: CartLineIdentity) => boolean;
  updateQuantity: (item: CartLineIdentity, quantity: number, maxQuantity?: number | null) => void;
  updateSize: (item: CartLineIdentity, nextSize: string, maxQuantity?: number | null) => void;
  markCartViewed: () => void;
  clearCart: () => void;
};

const STORAGE_KEY = "saanko-cart-v1";
const CartContext = createContext<CartContextValue | null>(null);

function lineKey(item: CartLineIdentity): string {
  return `${item.productId}::${item.variantId}::${item.selectedSize}`;
}

function toPositiveInteger(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? Math.max(1, Math.floor(value)) : fallback;
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartLine[]>([]);
  const [unseenAdditions, setUnseenAdditions] = useState(0);
  const [pendingAdditions, setPendingAdditions] = useState<Record<string, number>>({});
  const [hydrated, setHydrated] = useState(false);
  const [removedItemsNoticeCount, setRemovedItemsNoticeCount] = useState(0);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<StoredCart>;
        if (Array.isArray(parsed.items)) {
          setItems(parsed.items.filter((line): line is CartLine =>
            Boolean(line)
            && typeof line.productId === "string"
            && typeof line.variantId === "string"
            && typeof line.selectedSize === "string"
            && Number.isFinite(line.quantity)
            && line.quantity >= 1
          ));
        }
        if (parsed.pendingAdditions && typeof parsed.pendingAdditions === "object") {
          setPendingAdditions(parsed.pendingAdditions);
          setUnseenAdditions(
            Object.values(parsed.pendingAdditions).reduce(
              (sum, count) => sum + Math.max(0, Number(count) || 0),
              0
            )
          );
        } else if (Number.isFinite(parsed.unseenAdditions)) {
          // Backward compatibility with the earlier cart-storage shape.
          setUnseenAdditions(Math.max(0, Number(parsed.unseenAdditions)));
        }
      }
    } catch (error) {
      console.warn("Could not restore the Saanko cart:", error);
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ items, unseenAdditions, pendingAdditions } satisfies StoredCart)
      );
    } catch (error) {
      console.warn("Could not save the Saanko cart:", error);
    }
  }, [items, unseenAdditions, pendingAdditions, hydrated]);

  const addItem = useCallback((item: CartLineIdentity, maxQuantity?: number | null) => {
    const key = lineKey(item);
    const existing = items.find((line) => lineKey(line) === key);
    if (typeof maxQuantity === "number" && Number.isFinite(maxQuantity) && maxQuantity <= 0) return;
    const limit = toPositiveInteger(maxQuantity ?? existing?.quantity ?? 1, existing?.quantity ?? 1);
    if (existing && existing.quantity >= limit) return;

    setItems((current) => {
      const currentLine = current.find((line) => lineKey(line) === key);
      if (currentLine) {
        if (currentLine.quantity >= limit) return current;
        return current.map((line) =>
          lineKey(line) === key
            ? { ...line, quantity: Math.min(limit, line.quantity + 1) }
            : line
        );
      }
      return limit > 0 ? [...current, { ...item, quantity: 1 }] : current;
    });

    setPendingAdditions((current) => ({ ...current, [key]: (current[key] ?? 0) + 1 }));
    setUnseenAdditions((count) => count + 1);
  }, [items]);

  const removeItem = useCallback((item: CartLineIdentity) => {
    const key = lineKey(item);
    const exists = items.some((line) => lineKey(line) === key);
    if (!exists) return;

    setItems((current) => current.filter((line) => lineKey(line) !== key));
    const pendingCount = pendingAdditions[key] ?? 0;
    setPendingAdditions((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    setUnseenAdditions((count) => Math.max(0, count - pendingCount));
  }, [items, pendingAdditions]);

  const hasItem = useCallback((item: CartLineIdentity) => {
    const key = lineKey(item);
    return items.some((line) => lineKey(line) === key);
  }, [items]);

  const updateQuantity = useCallback((item: CartLineIdentity, quantity: number, maxQuantity?: number | null) => {
    const key = lineKey(item);
    const existing = items.find((line) => lineKey(line) === key);
    if (!existing) return;

    // Unknown stock never permits an increase; it still permits a decrease.
    const limit = toPositiveInteger(maxQuantity ?? existing.quantity, existing.quantity);
    const nextQuantity = Math.min(limit, Math.max(1, Math.floor(Number(quantity) || 1)));
    if (nextQuantity === existing.quantity) return;

    setItems((current) => current.map((line) =>
      lineKey(line) === key ? { ...line, quantity: nextQuantity } : line
    ));
  }, [items]);

  const updateSize = useCallback((item: CartLineIdentity, nextSize: string, maxQuantity?: number | null) => {
    if (!nextSize || nextSize === item.selectedSize) return;
    if (typeof maxQuantity === "number" && Number.isFinite(maxQuantity) && maxQuantity <= 0) return;

    const oldKey = lineKey(item);
    const nextIdentity = { ...item, selectedSize: nextSize };
    const nextKey = lineKey(nextIdentity);
    const source = items.find((line) => lineKey(line) === oldKey);
    if (!source) return;
    const existingTarget = items.find((line) => lineKey(line) === nextKey);
    const fallbackLimit = Math.max(source.quantity, existingTarget?.quantity ?? 0, 1);
    const limit = toPositiveInteger(maxQuantity ?? fallbackLimit, fallbackLimit);

    setItems((current) => {
      const sourceIndex = current.findIndex((line) => lineKey(line) === oldKey);
      if (sourceIndex === -1) return current;
      const targetIndex = current.findIndex((line) => lineKey(line) === nextKey);
      const sourceLine = current[sourceIndex];
      const targetLine = targetIndex === -1 ? undefined : current[targetIndex];
      const combinedQuantity = sourceLine.quantity + (targetLine?.quantity ?? 0);
      const nextLine: CartLine = {
        ...nextIdentity,
        quantity: Math.min(
          limit,
          Math.max(1, combinedQuantity)
        ),
      };
      const nextItems = current.filter(
        (line) =>
          lineKey(line) !== oldKey &&
          lineKey(line) !== nextKey
      );

      // Preserve the original position of the changed cart line.
      const insertIndex = targetIndex !== -1 && targetIndex < sourceIndex ? sourceIndex - 1 : sourceIndex;
      nextItems.splice(insertIndex, 0, nextLine);
      return nextItems;
    });

    // Move any unviewed add count to the new size key without changing the badge total.
    setPendingAdditions((current) => {
      const oldCount = current[oldKey] ?? 0;
      const targetCount = current[nextKey] ?? 0;
      const next = { ...current };
      delete next[oldKey];
      if (oldCount + targetCount > 0) next[nextKey] = oldCount + targetCount;
      else delete next[nextKey];
      return next;
    });
  }, [items]);

  const markCartViewed = useCallback(() => {
    setUnseenAdditions(0);
    setPendingAdditions({});
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
    setUnseenAdditions(0);
    setPendingAdditions({});
  }, []);

  const showRemovedItemsNotice = useCallback((count: number) => {if (count > 0) {setRemovedItemsNoticeCount((current) => current + count);}}, []);
  const dismissRemovedItemsNotice = useCallback(() => {setRemovedItemsNoticeCount(0);}, []);

  const value = useMemo<CartContextValue>(() => ({
    items,
    unseenAdditions,
    isHydrated: hydrated,
    removedItemsNoticeCount,
    showRemovedItemsNotice,
    dismissRemovedItemsNotice,
    addItem,
    removeItem,
    hasItem,
    updateQuantity,
    updateSize,
    markCartViewed,
    clearCart,
  }), [
    items,
    unseenAdditions,
    hydrated,
    addItem,
    removeItem,
    hasItem,
    updateQuantity,
    updateSize,
    markCartViewed,
    clearCart,
    removedItemsNoticeCount,
    showRemovedItemsNotice,
    dismissRemovedItemsNotice,
  ]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used inside CartProvider.");
  return context;
}
