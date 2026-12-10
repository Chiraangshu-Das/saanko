
"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { CSSProperties, KeyboardEvent, MouseEvent } from "react";

import {
  Check,
  MessageCircle,
  Minus,
  Plus,
  Trash2,
} from "lucide-react";

import { useCart } from "@/components/CartProvider";
import type { ProductVariant } from "@/lib/catalogue-normalizer";
import type { VariantCardModel } from "./catalogue-types";

import {
  getPriceInfo,
  getSizeGroupForSize,
  resolveColorHex,
} from "./catalogue-utils";

import ProductImageCarousel from "./ProductImageCarousel";
import { getProductPagePath } from "./product-links";

import {
  rememberProductReturnPath,
  runProductViewTransition,
} from "./product-navigation";

import "./product-navigation.css";

type Props = {
  card: VariantCardModel;
  onSelectVariant?: (
    productId: string,
    currentVariantId: string,
    targetVariantId: string
  ) => void;

  mode?: "catalogue" | "cart";
  cartSize?: string;
  quantity?: number;

  onRemoveFromCart?: () => void;
  onChangeCartSize?: (
    nextSize: string,
    maxQuantity: number | null
  ) => void;
  onChangeCartQuantity?: (
    nextQuantity: number,
    maxQuantity: number | null
  ) => void;

  isSelected?: boolean;
  isSelectable?: boolean;
  onToggleSelected?: () => void;
};

function getWhatsAppNumber(): string {
  return (
    import.meta.env.VITE_SAANKO_WHATSAPP_NUMBER ?? ""
  ).replace(/\D/g, "");
}

function getDiscountLabel(
  variant: ProductVariant,
  selectedSize: string
): string {
  const info = getPriceInfo(variant, selectedSize);

  if (!info.hasDiscount || !info.group) return "";

  if (info.group.discountType === "Percentage") {
    return `${Math.round(info.group.discountValue)}% off`;
  }

  if (info.group.discountType === "Fixed Amount") {
    return `₹${Math.round(
      info.group.discountValue
    ).toLocaleString("en-IN")} off`;
  }

  return "";
}

export default function ProductCard({
  card,
  onSelectVariant,
  mode = "catalogue",
  cartSize = "",
  quantity = 1,
  onRemoveFromCart,
  onChangeCartSize,
  onChangeCartQuantity,
  isSelected = false,
  isSelectable = true,
  onToggleSelected,
}: Props) {
  const { product, variant } = card;

  const router = useRouter();

  const { addItem, hasItem, removeItem } = useCart();

  const sizes = useMemo(() => {
    const ordered = [
      "XS",
      "S",
      "M",
      "L",
      "XL",
      "2XL",
      "3XL",
      "4XL",
      "5XL",
      "Free Size",
      "One Size",
      "OS",
    ];

    const available = new Set<string>(
      variant.sizeGroups.flatMap((group) => group.sizes)
    );

    if (mode === "cart" && cartSize) {
      available.add(cartSize);
    }

    const standard = ordered.filter((size) =>
      available.has(size)
    );

    const additional = [...available]
      .filter((size) => !ordered.includes(size))
      .sort((a, b) => a.localeCompare(b));

    return [...standard, ...additional];
  }, [variant.sizeGroups, mode, cartSize]);

  const [sizeSelection, setSizeSelection] = useState(() => ({
    cardKey: card.key,
    size:
      mode === "cart"
        ? cartSize
        : sizes[0] ?? "",
  }));

  const [addedLineKey, setAddedLineKey] = useState("");

  useEffect(() => {
    setSizeSelection({
      cardKey: card.key,
      size:
        mode === "cart"
          ? cartSize
          : sizes[0] ?? "",
    });

    setAddedLineKey("");
  }, [card.key, cartSize, mode, sizes]);

  const selectedSize =
    sizeSelection.cardKey === card.key
      ? sizeSelection.size
      : mode === "cart"
        ? cartSize
        : sizes[0] ?? "";

  const selectedGroup = selectedSize
    ? getSizeGroupForSize(variant, selectedSize)
    : null;

  const price = getPriceInfo(variant, selectedSize);

  const stockValue = selectedGroup?.stockQuantity;

  const stockLimit =
    typeof stockValue === "number" &&
    Number.isFinite(stockValue)
      ? Math.max(0, Math.floor(stockValue))
      : null;

  const stockKnown = stockLimit !== null;

  const safeQuantity = Math.max(
    1,
    Math.floor(Number(quantity) || 1)
  );

  const canIncreaseQuantity =
    mode === "cart" &&
    (
      variant.availability === "Coming Soon" ||
      (
        variant.availability === "Available" &&
        stockLimit !== null &&
        stockLimit > safeQuantity
      )
    );

  const unavailable =
    variant.availability === "Unavailable" ||
    stockLimit === 0;

  const inCart = selectedSize
    ? hasItem({
        productId: product.productId,
        variantId: variant.variantId,
        selectedSize,
      })
    : false;

  const justAdded =
    addedLineKey === `${card.key}::${selectedSize}`;

  const whatsappNumber = getWhatsAppNumber();

  const badges = variant.badges.slice(0, 2);
  const productTags = product.tags.slice(0, 3);

  const description = product.description.trim();

  const discountLabel = getDiscountLabel(
    variant,
    selectedSize
  );

  const transitionName =
    `saanko-product-${product.publicSlug}-${variant.publicVariantId}`;

  function openProductPage() {
    rememberProductReturnPath(product.publicSlug);

    runProductViewTransition(() => {
      router.push(getProductPagePath(product, variant));
    });
  }

  function handleCardClick(event: MouseEvent<HTMLElement>) {
    const target = event.target;

    if (
      target instanceof Element &&
      target.closest(
        [
          "button",
          "a",
          "input",
          "textarea",
          "select",
          "label",
          "[role='button']",
          "[data-card-interactive='true']",
        ].join(",")
      )
    ) {
      return;
    }

    openProductPage();
  }

  function handleCardKeyDown(
    event: KeyboardEvent<HTMLElement>
  ) {
    if (event.target !== event.currentTarget) return;

    if (
      event.key === "Enter" ||
      event.key === " "
    ) {
      event.preventDefault();
      openProductPage();
    }
  }

  function handleAddToCart() {
    if (!selectedSize || unavailable || inCart) return;

    addItem({
      productId: product.productId,
      variantId: variant.variantId,
      selectedSize,
    });

    setAddedLineKey(`${card.key}::${selectedSize}`);
  }

  function handleRemoveFromCart() {
    if (onRemoveFromCart) {
      onRemoveFromCart();
      return;
    }

    if (selectedSize) {
      removeItem({
        productId: product.productId,
        variantId: variant.variantId,
        selectedSize,
      });
    }
  }

  function handleRequest() {
    if (!whatsappNumber || !selectedSize) return;

    const productUrl = `${window.location.origin}${getProductPagePath(
      product,
      variant
    )}`;

    const lineTotal = price.finalPrice;

    const itemLines = [
      `1. ${product.title}${
        variant.color ? ` (${variant.color})` : ""
      }`,
      `   Size: ${selectedSize} | Qty: 1 | Unit: ₹${price.finalPrice.toLocaleString(
        "en-IN"
      )}`,
    ];

    if (price.hasDiscount) {
      itemLines.push(
        `   Discount: ${discountLabel || "Offer applied"}`,
        `   Original price: ₹${price.mrp.toLocaleString("en-IN")}`
      );
    } else {
      itemLines.push("   Discount: Not available");
    }

    itemLines.push(`   ${productUrl}`);

    const message = [
      "Hello Saanko, I would like to request this item:",
      "",
      ...itemLines,
      "",
      `Estimated total: ₹${lineTotal.toLocaleString("en-IN")}`,
      "Please confirm availability and the next steps to purchase.",
    ].join("\n");

    const whatsappUrl = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
      message
    )}`;

    window.open(whatsappUrl, "_blank", "noopener,noreferrer");

    removeItem({
      productId: product.productId,
      variantId: variant.variantId,
      selectedSize,
    });
  }

  function renderSizes(cartMode: boolean) {
    if (!sizes.length) return null;

    return (
      <div
        className={`product-card-sizes${
          cartMode ? " is-cart-size-selector" : ""
        }`}
      >
        <span className="product-card-field-label">
          Select size
        </span>

        <div className="product-card-size-list">
          {sizes.map((size) => {
            const group = getSizeGroupForSize(
              variant,
              size
            );

            const outOfStock =
              variant.availability === "Unavailable" ||
              (
                variant.availability === "Available" &&
                typeof group?.stockQuantity === "number" &&
                group.stockQuantity <= 0
              );

            const isCurrent = selectedSize === size;

            return (
              <button
                type="button"
                key={size}
                disabled={
                  outOfStock &&
                  !(cartMode && isCurrent)
                }
                className={[
                  isCurrent ? "is-selected" : "",
                  outOfStock ? "is-unavailable" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={() => {
                  if (isCurrent || outOfStock) return;

                  if (cartMode) {
                    const maxQuantity =
                      typeof group?.stockQuantity === "number"
                        ? group.stockQuantity
                        : null;

                    onChangeCartSize?.(
                      size,
                      maxQuantity
                    );

                    return;
                  }

                  setSizeSelection({
                    cardKey: card.key,
                    size,
                  });

                  setAddedLineKey("");
                }}
                aria-pressed={isCurrent}
              >
                {size}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const mediaStyle = {
    viewTransitionName:
      mode === "catalogue"
        ? transitionName
        : "none",
  } as CSSProperties & {
    viewTransitionName: string;
  };

  return (
    <article
      className={[
        "catalogue-product-card",
        mode === "cart" ? "is-cart-card" : "",
        "is-product-link-card",
      ]
        .filter(Boolean)
        .join(" ")}
      onClick={handleCardClick}
      onKeyDown={handleCardKeyDown}
      tabIndex={0}
      aria-label={`View ${product.title}${
        variant.color ? ` in ${variant.color}` : ""
      }`}
    >
      <div
        className="catalogue-product-card-content"
        key={card.key}
      >
        {/* Product image */}
        <div
          className="product-card-media"
          style={mediaStyle}
        >
          {(badges.length > 0 ||
            variant.availability !== "Available") && (
            <div className="product-card-badges">
              {badges.map((badge) => (
                <span key={badge}>{badge}</span>
              ))}

              {variant.availability === "Coming Soon" && (
                <span className="product-card-availability is-coming-soon">
                  Coming Soon
                </span>
              )}

              {variant.availability === "Unavailable" && (
                <span className="product-card-availability is-unavailable">
                  Unavailable
                </span>
              )}
            </div>
          )}

          <ProductImageCarousel
            key={card.key}
            images={variant.images}
            alt={`${product.title} in ${
              variant.color || "selected colour"
            }`}
          />
        </div>

        {/* Product details */}
        <div className="product-card-details">
          {mode === "cart" ? (
            <div className="cart-card-topline">
              {onToggleSelected && (
                <label className="cart-card-select">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    disabled={!isSelectable}
                    onChange={onToggleSelected}
                  />
                  <span>Select</span>
                </label>
              )}

              {variant.color && (
                <span className="product-card-color-name">
                  Colour: {variant.color}
                </span>
              )}
            </div>
          ) : (
            variant.color && (
              <div
                className="product-card-colors"
                aria-label="Available colours"
              >
                {product.variants.map((item) => (
                    <button
                      type="button"
                      key={item.variantId}
                      className={`product-color-swatch${
                        item.variantId === variant.variantId
                          ? " is-selected"
                          : ""
                      }`}
                      style={
                        {
                          "--swatch-color": resolveColorHex(
                            item.color,
                            item.colorHex
                          ),
                        } as CSSProperties
                      }
                      onClick={() =>
                        onSelectVariant?.(
                          product.productId,
                          variant.variantId,
                          item.variantId
                        )
                      }
                      title={item.color}
                      aria-label={`Show ${item.color} colour`}
                      aria-pressed={
                        item.variantId === variant.variantId
                      }
                    />
                  ))}

                <span className="product-card-color-name">
                  {variant.color}
                </span>
              </div>
            )
          )}

          <h2 className="product-card-title">
            {product.title}
          </h2>

          {description && (
            <p className="product-card-description">
              {description}
            </p>
          )}

          {productTags.length > 0 && (
            <div className="product-card-tags">
              {productTags.map((tag) => (
                <span key={tag}>{tag}</span>
              ))}
            </div>
          )}

          {mode === "catalogue" && (
            <>
              <div className="product-card-price-row">
                <div className="product-card-price">
                  {price.hasMultiplePrices &&
                    !selectedSize && (
                      <span className="product-price-from">
                        From{" "}
                      </span>
                    )}

                  <strong>
                    ₹{price.finalPrice.toLocaleString("en-IN")}
                  </strong>

                  {price.hasDiscount && (
                    <del>
                      ₹{price.mrp.toLocaleString("en-IN")}
                    </del>
                  )}
                </div>

                {discountLabel && (
                  <span className="product-card-discount">
                    {discountLabel}
                  </span>
                )}
              </div>

              {stockKnown && (
                <p
                  className={`product-card-stock${
                    stockLimit === 0 ? " is-out" : ""
                  }`}
                >
                  {stockLimit === 0
                    ? "Out of stock"
                    : `${stockLimit} in stock`}
                </p>
              )}

              {renderSizes(false)}

              <div className="product-card-actions">
                <button
                  type="button"
                  className={`product-card-add${
                    inCart || justAdded
                      ? " is-added"
                      : ""
                  }`}
                  onClick={handleAddToCart}
                  disabled={
                    !selectedSize ||
                    unavailable ||
                    inCart
                  }
                >
                  {inCart || justAdded ? (
                    <>
                      <Check size={15} />
                      Added to cart
                    </>
                  ) : (
                    "Add to cart"
                  )}
                </button>

                <button
                  type="button"
                  className="product-card-request"
                  onClick={handleRequest}
                  disabled={!whatsappNumber}
                  title={
                    !whatsappNumber
                      ? "Set VITE_SAANKO_WHATSAPP_NUMBER to enable WhatsApp requests"
                      : "Request on WhatsApp"
                  }
                >
                  <MessageCircle size={15} />
                  Buy Now
                </button>
              </div>
            </>
          )}

          {mode === "cart" && (
            <>
              {renderSizes(true)}

              {stockKnown ? (
                <p
                  className={`product-card-stock cart-card-stock${
                    stockLimit === 0 ? " is-out" : ""
                  }`}
                >
                  {stockLimit === 0
                    ? "Out of stock"
                    : `${stockLimit} available`}
                </p>
              ) : (
                <p className="product-card-stock cart-card-stock is-unknown">
                  Stock count not provided
                </p>
              )}
            </>
          )}
        </div>

        {/* Cart controls */}
        {mode === "cart" && (
          <aside
            className="cart-card-side"
            aria-label="Cart quantity and price"
          >
            <div
              className="cart-card-quantity"
              aria-label={`Quantity ${safeQuantity}`}
            >
              <button
                type="button"
                aria-label="Decrease quantity"
                disabled={safeQuantity <= 1}
                onClick={() =>
                  onChangeCartQuantity?.(
                    safeQuantity - 1,
                    stockLimit ?? safeQuantity
                  )
                }
              >
                <Minus size={18} />
              </button>

              <span>{safeQuantity}</span>

              <button
                type="button"
                aria-label="Increase quantity"
                disabled={!canIncreaseQuantity}
                onClick={() =>
                  onChangeCartQuantity?.(
                    safeQuantity + 1,
                    stockLimit
                  )
                }
              >
                <Plus size={18} />
              </button>
            </div>

            <div className="cart-card-price">
              <div className="cart-card-price-amounts">
                <strong>
                  ₹{price.finalPrice.toLocaleString("en-IN")}
                </strong>

                {safeQuantity > 1 && (
                  <span className="cart-card-line-total">
                    ₹{(
                      price.finalPrice * safeQuantity
                    ).toLocaleString("en-IN")}{" "}
                    total
                  </span>
                )}
              </div>

              {price.hasDiscount && (
                <del>
                  ₹{price.mrp.toLocaleString("en-IN")}
                </del>
              )}

              {discountLabel && (
                <span>{discountLabel}</span>
              )}
            </div>

            <button
              type="button"
              className="cart-card-remove"
              onClick={handleRemoveFromCart}
            >
              <Trash2 size={14} />
              Remove
            </button>
          </aside>
        )}
      </div>
    </article>
  );
}
