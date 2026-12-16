"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TouchEvent } from "react";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  Minus,
  Plus,
  Ruler,
  Search,
  Share2,
  X,
} from "lucide-react";

import ProductViewTransition from "@/components/catalogue/ProductViewTransition";
import { useCatalogue } from "@/components/useCatalogue";
import { useCart } from "@/components/CartProvider";
import Footer from "@/components/Footer";
import {
  AVAILABLE_SIZES,
  type CatalogueProduct,
  type ProductVariant,
  type SizeChart,
} from "@/lib/catalogue-normalizer";
import {
  getPriceInfo,
  getSizeGroupForSize,
  resolveColorHex,
} from "@/components/catalogue/catalogue-utils";
import { getProductPagePath } from "@/components/catalogue/product-links";
import {
  clearProductReturnPath,
  getProductReturnPath,
  requestCatalogueSearchFocus,
  runProductViewTransition,
} from "@/components/catalogue/product-navigation";

import "@/components/catalogue/catalogue.css";
import "@/components/catalogue/product-navigation.css";
import "./product-detail.css";

type Props = {
  slug: string;
};

type UnitMode = "in" | "cm";

function getWhatsAppNumber(): string {
  return (import.meta.env.VITE_SAANKO_WHATSAPP_NUMBER ?? "").replace(/\D/g, "");
}

function getFallbackCataloguePath(product: CatalogueProduct | null): string {
  const category = product?.category.trim().toLowerCase() ?? "";
  if (category.includes("women")) return "/women/all";
  if (category.includes("kid")) return "/kids/all";
  if (category.includes("family")) return "/family-edit/all";
  return "/men/all";
}

function firstAvailableSize(variant: ProductVariant | null): string {
  if (!variant || variant.availability === "Unavailable") return "";
  for (const size of AVAILABLE_SIZES) {
    const group = getSizeGroupForSize(variant, size);
    if (group && (group.stockQuantity === null || group.stockQuantity > 0)) return size;
  }
  return "";
}

function unitModeFromSource(unit: string): UnitMode | null {
  const normalized = unit.trim().toLowerCase();
  if (/\b(cm|centimet|centimeter|centimetre)\b/.test(normalized)) return "cm";
  if (/\b(in|inch|inches)\b/.test(normalized) || normalized === '"') return "in";
  return null;
}

function convertMeasurement(value: string, sourceUnit: string, targetUnit: UnitMode): string {
  const sourceMode = unitModeFromSource(sourceUnit);
  if (!sourceMode || sourceMode === targetUnit) return value;

  return value.replace(/\d+(?:\.\d+)?/g, (match) => {
    const numeric = Number(match);
    if (!Number.isFinite(numeric)) return match;
    const converted = sourceMode === "in" ? numeric * 2.54 : numeric / 2.54;
    return (Math.round(converted * 10) / 10).toString();
  });
}

function formatPrice(value: number): string {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function getDiscountLabel(variant: ProductVariant, size: string): string {
  const info = getPriceInfo(variant, size);
  if (!info.hasDiscount || !info.group) return "";
  if (info.group.discountType === "Percentage") return `${Math.round(info.group.discountValue)}% OFF`;
  if (info.group.discountType === "Fixed Amount") return `${formatPrice(info.group.discountValue)} OFF`;
  return "";
}

function SizeChartDialog({
  chart,
  onClose,
}: {
  chart: SizeChart;
  onClose: () => void;
}) {
  const [unitMode, setUnitMode] = useState<UnitMode>(() => {
    const firstUnit = chart.measurements[0]?.unit ?? "inches";
    return unitModeFromSource(firstUnit) ?? "in";
  });

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="saanko-size-chart-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="saanko-size-chart-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="saanko-size-chart-title"
      >
        <div className="saanko-size-chart-handle" aria-hidden="true" />
        <header className="saanko-size-chart-header">
          <div>
            <span className="saanko-product-eyebrow">SAANKO FIT GUIDE</span>
            <h2 id="saanko-size-chart-title">{chart.chartName}</h2>
          </div>
          <button type="button" className="saanko-icon-button" onClick={onClose} aria-label="Close size chart">
            <X size={19} />
          </button>
        </header>

        <div className="saanko-size-chart-toolbar">
          <span>Measurements</span>
          <div className="saanko-unit-toggle" role="group" aria-label="Measurement unit">
            <button type="button" className={unitMode === "in" ? "is-active" : ""} onClick={() => setUnitMode("in")}>Inches</button>
            <button type="button" className={unitMode === "cm" ? "is-active" : ""} onClick={() => setUnitMode("cm")}>cm</button>
          </div>
        </div>

        <div className="saanko-size-chart-table-wrap">
          <table className="saanko-size-chart-table">
            <thead>
              <tr>
                <th>Measurement</th>
                {AVAILABLE_SIZES.map((size) => <th key={size}>{size}</th>)}
              </tr>
            </thead>
            <tbody>
              {chart.measurements.map((measurement) => (
                <tr key={`${measurement.measurement}-${measurement.unit}`}>
                  <th scope="row">{measurement.measurement}</th>
                  {AVAILABLE_SIZES.map((size) => {
                    const value = measurement.values[size];
                    return (
                      <td key={size}>
                        {value ? convertMeasurement(value, measurement.unit, unitMode) : "—"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="saanko-size-chart-unit-note">
          All values are shown in {unitMode === "in" ? "inches" : "cm"}.
        </p>
      </section>
    </div>
  );
}

type ProductGalleryProps = {
  images: string[];
  alt: string;
  badges: string[];
  availability: ProductVariant["availability"] | null;
  transitionName: string;
  onShare: () => void;
};

function ProductGallery({
  images,
  alt,
  badges,
  availability,
  transitionName,
  onShare,
}: ProductGalleryProps) {
  const safeImages = useMemo(() => images.filter(Boolean), [images]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [imageRatio, setImageRatio] = useState(0.78);
  const [galleryHeight, setGalleryHeight] = useState<number | null>(null);
  const galleryRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [isLightboxZoomed, setIsLightboxZoomed] = useState(false);
  const [lightboxZoomOrigin, setLightboxZoomOrigin] = useState({x: 50, y: 50,});
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    setActiveIndex(0);
    setIsLightboxOpen(false);
    setIsLightboxZoomed(false);
    setImageRatio(0.78);
  }, [safeImages.join("\u001f")]);

  useEffect(() => {
    if (!isLightboxOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsLightboxOpen(false);
        setIsLightboxZoomed(false);
      } else if (event.key === "ArrowLeft" && safeImages.length > 1) {
        setActiveIndex((current) => (current - 1 + safeImages.length) % safeImages.length);
        setIsLightboxZoomed(false);
      } else if (event.key === "ArrowRight" && safeImages.length > 1) {
        setActiveIndex((current) => (current + 1) % safeImages.length);
        setIsLightboxZoomed(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isLightboxOpen, safeImages.length]);

  useLayoutEffect(() => {
    const gallery = galleryRef.current;
    const stage = stageRef.current;

    if (!gallery || !stage) return;

    const updateHeight = () => {
      const stageWidth = stage.getBoundingClientRect().width;

      if (stageWidth <= 0 || imageRatio <= 0) return;

      const nextHeight = stageWidth / imageRatio;

      setGalleryHeight(Math.ceil(nextHeight));
    };

    updateHeight();

    const observer = new ResizeObserver(updateHeight);
    observer.observe(stage);

    return () => observer.disconnect();
  }, [imageRatio, safeImages.length]);

  function showImage(nextIndex: number) {
    if (!safeImages.length) return;
    setActiveIndex((nextIndex + safeImages.length) % safeImages.length);
    resetLightboxZoom();
  }

  function closeLightbox() {
    setIsLightboxOpen(false);
    resetLightboxZoom();
  }

  function resetLightboxZoom() {
    setIsLightboxZoomed(false);
    setLightboxZoomOrigin({ x: 50, y: 50 });
  }

  function updateLightboxZoomOrigin(event: React.PointerEvent<HTMLButtonElement>) {
    if (!isLightboxZoomed) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
    setLightboxZoomOrigin({ x, y });
  }

  function moveImage(direction: number) {
    if (safeImages.length < 2) return;
    showImage(activeIndex + direction);
  }

  function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
    if (touchStartX.current === null) return;
    const endX = event.changedTouches[0]?.clientX ?? touchStartX.current;
    const difference = endX - touchStartX.current;
    if (Math.abs(difference) > 38) moveImage(difference < 0 ? 1 : -1);
    touchStartX.current = null;
  }

  const displayedBadges = [
    ...badges.slice(0, 3),
    ...(availability === "Coming Soon" ? ["Coming Soon"] : []),
    ...(availability === "Unavailable" ? ["Unavailable"] : []),
  ];

  return (
    <div
      ref={galleryRef}
      className={`saanko-product-gallery${safeImages.length > 1 ? " has-thumbnails" : " is-single-image"}`}
      style={{
        height: galleryHeight ? `${galleryHeight}px` : "auto",
        aspectRatio: "auto",
      }}
    >
      {safeImages.length > 1 && (
        <nav className="saanko-gallery-thumbnails" aria-label="Choose product image">
          {safeImages.map((src, index) => (
            <button
              type="button"
              key={`${src}-${index}`}
              className={`saanko-gallery-thumbnail${activeIndex === index ? " is-active" : ""}`}
              onClick={() => showImage(index)}
              aria-label={`Show product image ${index + 1}`}
              aria-pressed={activeIndex === index}
            >
              <img src={src} alt="" loading={index > 3 ? "lazy" : "eager"} />
              <span className="saanko-gallery-thumbnail-index">{String(index + 1).padStart(2, "0")}</span>
            </button>
          ))}
        </nav>
      )}

      <ProductViewTransition name={transitionName}>
        <div
          ref={stageRef}
          className="saanko-gallery-stage"
          role="group"
          aria-label={`${alt} product image`}
          tabIndex={safeImages.length > 1 ? 0 : -1}
          onTouchStart={(event) => { touchStartX.current = event.touches[0]?.clientX ?? null; }}
          onTouchEnd={handleTouchEnd}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") {
              event.preventDefault();
              moveImage(-1);
            } else if (event.key === "ArrowRight") {
              event.preventDefault();
              moveImage(1);
            }
          }}
        >
        <div className="saanko-gallery-stage-wash" aria-hidden="true" />

        {safeImages.length > 0 ? (
          <button
            type="button"
            className="saanko-gallery-zoom-surface"
            onClick={() => {
              setIsLightboxZoomed(false);
              setIsLightboxOpen(true);
            }}
            aria-label="Open product image in full screen"
            title="View image full screen"
          >
            <img
              key={safeImages[activeIndex]}
              className="saanko-gallery-main-image"
              src={safeImages[activeIndex]}
              alt={`${alt} — image ${activeIndex + 1} of ${safeImages.length}`}
              fetchPriority="high"
              draggable={false}
              onLoad={(event) => {
                const image = event.currentTarget;
                if (image.naturalWidth > 0 && image.naturalHeight > 0) {
                  setImageRatio(image.naturalWidth / image.naturalHeight);
                }
              }}
            />
          </button>
        ) : (
          <div className="saanko-no-variant-image">
            <span>Saanko</span>
            <small>Product images coming soon</small>
          </div>
        )}

        {displayedBadges.length > 0 && (
          <div className="saanko-gallery-badges">
            {displayedBadges.map((badge) => {
              const statusClass = badge === "Coming Soon"
                ? " is-coming-soon"
                : badge === "Unavailable"
                  ? " is-unavailable"
                  : "";
              return <span className={`saanko-product-badge${statusClass}`} key={badge}>{badge}</span>;
            })}
          </div>
        )}

        <button type="button" className="saanko-gallery-share" onClick={onShare} aria-label="Share product">
          <Share2 size={19} />
        </button>

        {safeImages.length > 1 && (
          <>
            <button
              type="button"
              className="saanko-gallery-arrow saanko-gallery-arrow-left"
              onClick={() => moveImage(-1)}
              aria-label="Previous product image"
            >
              <ChevronLeft size={20} />
            </button>
            <button
              type="button"
              className="saanko-gallery-arrow saanko-gallery-arrow-right"
              onClick={() => moveImage(1)}
              aria-label="Next product image"
            >
              <ChevronRight size={20} />
            </button>
            <div className="saanko-gallery-dots" aria-label={`Image ${activeIndex + 1} of ${safeImages.length}`}>
              {safeImages.map((_, index) => (
                <button
                  key={index}
                  type="button"
                  className={`saanko-gallery-dot${index === activeIndex ? " is-active" : ""}`}
                  onClick={() => setActiveIndex(index)}
                  aria-label={`View image ${index + 1}`}
                  aria-current={index === activeIndex ? "true" : undefined}
                />
              ))}
            </div>
          </>
        )}
        </div>
      </ProductViewTransition>

      {isLightboxOpen && typeof document !== "undefined" && createPortal(
        <div
          className="saanko-image-lightbox-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeLightbox();
          }}
        >
          <section
            className="saanko-image-lightbox-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={`${alt} enlarged product image`}
            onClick={(event) => {
              if (event.target === event.currentTarget) closeLightbox();
            }}
          >
            <button
              type="button"
              className="saanko-image-lightbox-close"
              onClick={closeLightbox}
              aria-label="Close enlarged product image"
            >
              <X size={21} />
            </button>

            <button
              type="button"
              className={`saanko-image-lightbox-image-button${isLightboxZoomed ? " is-zoomed" : ""}`}
              onClick={(event) => {if (isLightboxZoomed) {resetLightboxZoom(); return;}
                const rect = event.currentTarget.getBoundingClientRect();
                const x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
                const y = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
                setLightboxZoomOrigin({ x, y });
                setIsLightboxZoomed(true);
              }}
              onPointerMove={updateLightboxZoomOrigin}
              onPointerDown={(event) => {if (isLightboxZoomed) {event.currentTarget.setPointerCapture(event.pointerId);}}}
              aria-label={isLightboxZoomed ? "Reset product image zoom" : "Zoom into selected area of product image"}
              title={isLightboxZoomed ? "Click or tap to reset zoom" : "Click or tap an area to zoom"}
            >
              <img
                className={`saanko-image-lightbox-image${isLightboxZoomed ? " is-zoomed" : ""}`}
                src={safeImages[activeIndex]}
                alt={`${alt} — enlarged image ${activeIndex + 1} of ${safeImages.length}`}
                draggable={false}
                style={{transformOrigin: `${lightboxZoomOrigin.x}% ${lightboxZoomOrigin.y}%`,}}
              />
            </button>

            {safeImages.length > 1 && (
              <>
                <button
                  type="button"
                  className="saanko-image-lightbox-arrow is-previous"
                  onClick={() => showImage(activeIndex - 1)}
                  aria-label="Previous product image"
                >
                  <ChevronLeft size={24} />
                </button>
                <button
                  type="button"
                  className="saanko-image-lightbox-arrow is-next"
                  onClick={() => showImage(activeIndex + 1)}
                  aria-label="Next product image"
                >
                  <ChevronRight size={24} />
                </button>
              </>
            )}
            <span className="saanko-image-lightbox-counter">
              {safeImages.length > 1 ? `${activeIndex + 1} / ${safeImages.length} · ` : ""}
              {isLightboxZoomed ? "Tap image to fit" : "Tap image to zoom"}
            </span>
          </section>
        </div>,
        document.body
      )}
    </div>
  );
}

function ProductDetailContent({ slug }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { catalogue } = useCatalogue();
  const cart = useCart();

  const pageRef = useRef<HTMLElement | null>(null);
  const topbarRef = useRef<HTMLDivElement | null>(null);
  const informationRef = useRef<HTMLElement | null>(null);
  const informationContentRef = useRef<HTMLDivElement | null>(null);

  const product = useMemo(
    () => catalogue?.products.find((item) => item.publicSlug === slug) ?? null,
    [catalogue, slug]
  );

  const requestedVariantId = searchParams.get("variant");
  const variant = useMemo(() => {
    if (!product) return null;
    return product.variants.find((item) => item.publicVariantId === requestedVariantId)
      ?? product.variants[0]
      ?? null;
  }, [product, requestedVariantId]);

  const sizeChart = useMemo(() => {
    if (!catalogue || !product?.sizeChartId) return null;
    return catalogue.sizeCharts.find((chart) => chart.sizeChartId === product.sizeChartId) ?? null;
  }, [catalogue, product]);

  const [selectedSize, setSelectedSize] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [showSizeChart, setShowSizeChart] = useState(false);
  const [shareMessage, setShareMessage] = useState("");
  const [detailsOpen, setDetailsOpen] = useState({ highlights: true, style: true, about: true });

  const closeSizeChart = useCallback(() => setShowSizeChart(false), []);

  // The page occupies the exact grid row between the navbar and footer.
  // Measure its usable height and let the right panel scroll internally;
  // any extra detail height becomes scrollable page height so scrolling can
  // chain to the parent and move the image with the page at the panel's end.
  useLayoutEffect(() => {
    const page = pageRef.current;
    const visualColumn = page?.querySelector<HTMLElement>(
      ".saanko-product-visual-column"
    );

    if (!page || !visualColumn) return;
    const GAP_BELOW_VARIANTS = 44;
    const media = window.matchMedia("(max-width: 700px)");

    const measure = () => {
      if (media.matches) {
        page.style.removeProperty("--pdp-panel-height");
        page.style.removeProperty("--pdp-layout-height");
        return;
      }

      // Includes the gallery AND the colour selector below it.
      const visualHeight = Math.ceil(
        visualColumn.getBoundingClientRect().height
      );

      if (visualHeight <= 0) return;

      const panelHeight = Math.max(250, visualHeight - GAP_BELOW_VARIANTS);
      page.style.setProperty("--pdp-panel-height", `${visualHeight}px`);
      page.style.setProperty("--pdp-layout-height", `${visualHeight}px`);
    };

    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(visualColumn);

    window.addEventListener("resize", measure);
    media.addEventListener("change", measure);

    document.fonts?.ready.then(measure).catch(() => undefined);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      media.removeEventListener("change", measure);

      page.style.removeProperty("--pdp-panel-height");
      page.style.removeProperty("--pdp-layout-height");
    };
  }, [product?.publicSlug, variant?.publicVariantId]);

  useEffect(() => {
    setSelectedSize(firstAvailableSize(variant));
    setQuantity(1);
  }, [variant?.publicVariantId]);

  useEffect(() => {
    if (!product || !variant) return;
    if (requestedVariantId !== variant.publicVariantId) {
      router.replace(getProductPagePath(product, variant), { scroll: false });
    }
  }, [product, variant, requestedVariantId, router]);

  const group = variant && selectedSize ? getSizeGroupForSize(variant, selectedSize) : undefined;
  const price = variant ? getPriceInfo(variant, selectedSize) : null;
  const stockLimit = typeof group?.stockQuantity === "number" ? Math.max(0, group.stockQuantity) : null;
  const isAvailable = Boolean(
    variant && variant.availability !== "Unavailable" && group && (stockLimit === null || stockLimit > 0)
  );
  const hasCartItem = Boolean(variant && selectedSize && cart.hasItem({
    productId: product?.productId ?? "",
    variantId: variant.variantId,
    selectedSize,
  }));
  const whatsappNumber = getWhatsAppNumber();
  const discountLabel = variant && selectedSize ? getDiscountLabel(variant, selectedSize) : "";
  const sizes = variant ? [...AVAILABLE_SIZES] : [];
  const canIncreaseQuantity = Boolean(isAvailable && (stockLimit === null || quantity < stockLimit));

  function navigateBack(focusSearch = false) {
    const returnPath = getProductReturnPath(slug);
    if (focusSearch) {
      requestCatalogueSearchFocus();
    }
    clearProductReturnPath();
    runProductViewTransition(() => {
      if (returnPath) {
        router.replace(returnPath, { scroll: false });
      } else {
        router.push(getFallbackCataloguePath(product));
      }
    });
  } 

  function selectVariant(nextVariant: ProductVariant) {
    if (!product) return;
    runProductViewTransition(() => {
      router.replace(getProductPagePath(product, nextVariant), { scroll: false });
    });
  }

  async function handleShare() {
    if (!product || !variant) return;
    const url = `${window.location.origin}${getProductPagePath(product, variant)}`;
    const text = "Checkout this product in Saanko.";

    try {
      if (navigator.share) {
        await navigator.share({ title: `${product.title} | Saanko`, text, url });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        setShareMessage("Message and product link copied");
        window.setTimeout(() => setShareMessage(""), 2200);
      } else {
        setShareMessage("Sharing is unavailable on this device");
        window.setTimeout(() => setShareMessage(""), 2200);
      }
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") {
        setShareMessage("Could not share this product");
        window.setTimeout(() => setShareMessage(""), 2200);
      }
    }
  }

  function handleAddToCart() {
    if (!product || !variant || !selectedSize || !group || !isAvailable) return;
    const identity = { productId: product.productId, variantId: variant.variantId, selectedSize };
    const addCount = Math.max(1, Math.min(quantity, stockLimit ?? quantity));
    for (let index = 0; index < addCount; index += 1) {
      cart.addItem(identity, stockLimit);
    }
  }

  function handleRequest() {
    if (
      !product ||
      !variant ||
      !whatsappNumber ||
      !selectedSize ||
      !price ||
      !isAvailable
    ) return;

    const productUrl = `${window.location.origin}${getProductPagePath(
      product,
      variant
    )}`;

    const itemLines = [
      `1. ${product.title}${
        variant.color ? ` (${variant.color})` : ""
      }`,
      `   Size: ${selectedSize} | Qty: ${quantity} | Unit: ${formatPrice(
        price.finalPrice
      )}`,
    ];

    if (price.hasDiscount) {
      itemLines.push(
        `   Discount: ${discountLabel}`,
        `   Original price: ${formatPrice(price.mrp)}`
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
      `Estimated total: ${formatPrice(price.finalPrice * quantity)}`,
      "Please confirm availability and the next steps to purchase.",
    ].join("\n");

    window.open(
      `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`,
      "_blank",
      "noopener,noreferrer"
    );
  }

  function toggleDetail(section: "highlights" | "style" | "about") {
    setDetailsOpen((current) => ({ ...current, [section]: !current[section] }));
  }

  if (!catalogue) {
    return <main className="saanko-product-page"><div className="saanko-product-state">Loading product details…</div></main>;
  }

  if (!product) {
    return (
      <main className="saanko-product-page">
        <div className="saanko-product-state">
          <span className="saanko-product-eyebrow">SAANKO COLLECTION</span>
          <h1>Product not found</h1>
          <p>This product may have been removed or its public link may be incorrect.</p>
          <button type="button" className="saanko-primary-button" onClick={() => router.push("/men/all")}>Browse catalogue</button>
        </div>
      </main>
    );
  }

  const galleryImages = variant?.images ?? [];
  const galleryAlt = `${product.title}${variant?.color ? ` in ${variant.color}` : ""}`;
  const badges = variant?.badges ?? [];
  const transitionName = `saanko-product-${product.publicSlug}-${variant?.publicVariantId ?? "none"}`;

  return (<>
    <main ref={pageRef} className="saanko-product-page">
      <div className="saanko-product-page-inner">
        <div ref={topbarRef} className="saanko-product-topbar">
          <div className="saanko-product-navigation">
            <button type="button" className="saanko-back-button" onClick={() => navigateBack(false)}>
              <ArrowLeft size={16} /> <span>Back to collection</span>
            </button>
            <button type="button" className="saanko-search-return-button" onClick={() => navigateBack(true)}>
              <Search size={16} /> <span>Search catalogue</span>
            </button>
          </div>
          <div className="saanko-product-breadcrumb">
            <span>{product.category}</span><i>/</i><span>{product.subcategory}</span>
          </div>
        </div>

        <div className="saanko-product-layout">
          <section className="saanko-product-visual-column" aria-label="Product images and colours">
            <ProductGallery
              key={variant?.publicVariantId ?? "no-variant"}
              images={galleryImages}
              alt={galleryAlt}
              badges={badges}
              availability={variant?.availability ?? null}
              transitionName={transitionName}
              onShare={handleShare}
            />

            {product.variants.length > 0 && (
              <div className="saanko-variant-strip" aria-label="Available colours">
                <div className="saanko-variant-strip-heading">
                  <span>Available colours</span>
                  <strong>{variant?.color ?? "Choose a colour"}</strong>
                </div>
                <div className="saanko-variant-options">
                  {product.variants.map((item) => (
                    <button
                      type="button"
                      key={item.publicVariantId}
                      className={`saanko-variant-option${item.publicVariantId === variant?.publicVariantId ? " is-selected" : ""}`}
                      onClick={() => selectVariant(item)}
                      aria-pressed={item.publicVariantId === variant?.publicVariantId}
                      title={`View ${item.color}`}
                    >
                      <span className="saanko-variant-thumb">
                        {item.images[0]
                          ? <img src={item.images[0]} alt="" loading="lazy" />
                          : <i style={{ backgroundColor: resolveColorHex(item.color, item.colorHex) }} />}
                      </span>
                      <span className="saanko-variant-option-copy">
                        <i style={{ backgroundColor: resolveColorHex(item.color, item.colorHex) }} />
                        <span>{item.color || "Colour"}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section
            ref={informationRef}
            className="saanko-product-information"
            aria-label="Product details"
            tabIndex={0}
          >
            <div ref={informationContentRef} className="saanko-product-information-content">
            <div className="saanko-product-heading">
              <span className="saanko-product-eyebrow">THE SAANKO EDIT</span>
              <h1>{product.title}</h1>
              {product.description && <p className="saanko-product-description">{product.description}</p>}
              {product.tags.length > 0 && (
                <div className="saanko-product-tags">
                  {product.tags.map((tag) => <span key={tag}>{tag}</span>)}
                </div>
              )}
            </div>

            {variant && price && (
              <div className="saanko-product-pricing">
                <div className="saanko-price-line">
                  <strong>{formatPrice(price.finalPrice)}</strong>
                  {price.hasDiscount && <del>{formatPrice(price.mrp)}</del>}
                  {discountLabel && <span>{discountLabel}</span>}
                </div>
                {price.hasDiscount && <p>Inclusive of the current offer</p>}
              </div>
            )}

            {variant && (
              <div className="saanko-product-selection">
                <div className="saanko-selection-title">
                  <div><span>Colour</span><strong>{variant.color || "Not specified"}</strong></div>
                  {sizeChart && (
                    <button type="button" className="saanko-size-chart-trigger" onClick={() => setShowSizeChart(true)}>
                      <Ruler size={15} /> View size chart
                    </button>
                  )}
                </div>

                <div className="saanko-size-options" aria-label="Select size">
                  {sizes.length > 0 ? sizes.map((size) => {
                    const sizeGroup = getSizeGroupForSize(variant, size);
                    const unavailable = variant.availability === "Unavailable"
                      || !sizeGroup
                      || (typeof sizeGroup.stockQuantity === "number" && sizeGroup.stockQuantity <= 0);
                    const isSelected = selectedSize === size;
                    const hasDifferentPrice = Boolean(sizeGroup && group && (
                      sizeGroup.finalPrice !== group.finalPrice || sizeGroup.price !== group.price
                    ));
                    return (
                      <button
                        type="button"
                        key={size}
                        className={`saanko-size-option${isSelected ? " is-selected" : ""}${unavailable ? " is-unavailable" : ""}`}
                        disabled={unavailable}
                        onClick={() => { setSelectedSize(size); setQuantity(1); }}
                        aria-pressed={isSelected}
                        title={unavailable ? `${size} is unavailable` : `${size}${typeof sizeGroup?.stockQuantity === "number" ? ` — ${sizeGroup.stockQuantity} in stock` : ""}`}
                      >
                        <strong>{size}</strong>
                        {typeof sizeGroup?.stockQuantity === "number" && (
                          <small className={`saanko-size-stock${sizeGroup.stockQuantity <= 0 ? " is-out" : ""}`}>
                            {sizeGroup.stockQuantity > 0 ? `${sizeGroup.stockQuantity} left` : "Out of stock"}
                          </small>
                        )}
                        {hasDifferentPrice && sizeGroup && (
                          <small className="saanko-size-price">
                            {formatPrice(sizeGroup.finalPrice)}
                          </small>
                        )}
                      </button>
                    );
                  }) : <p className="saanko-no-sizes">Size information is not currently available.</p>}
                </div>

                {selectedSize && group && typeof group.stockQuantity === "number" && (
                  <p className={`saanko-stock-note${group.stockQuantity === 0 ? " is-out" : ""}`}>
                    {group.stockQuantity > 0
                      ? `${group.stockQuantity} available in size ${selectedSize}`
                      : `Size ${selectedSize} is out of stock`}
                  </p>
                )}
                {variant.availability === "Coming Soon" && <p className="saanko-stock-note">This colour is coming soon.</p>}
                {variant.availability === "Unavailable" && <p className="saanko-stock-note is-out">This colour is currently unavailable.</p>}
              </div>
            )}

            {variant && selectedSize && price && (
              <div className="saanko-product-purchase">
                <div className="saanko-quantity-control" aria-label={`Quantity ${quantity}`}>
                  <button type="button" aria-label="Decrease quantity" onClick={() => setQuantity((value) => Math.max(1, value - 1))} disabled={quantity <= 1}>
                    <Minus size={15} />
                  </button>
                  <span>{quantity}</span>
                  <button type="button" aria-label="Increase quantity" onClick={() => setQuantity((value) => Math.min(stockLimit ?? Number.MAX_SAFE_INTEGER, value + 1))} disabled={!canIncreaseQuantity}>
                    <Plus size={15} />
                  </button>
                </div>
                <button
                  type="button"
                  className={`saanko-primary-button${hasCartItem ? " is-added" : ""}`}
                  onClick={handleAddToCart}
                  disabled={!isAvailable || !selectedSize || hasCartItem || !cart.isHydrated}
                >
                  {hasCartItem ? <><Check size={17} /> Added to cart</> : "Add to cart"}
                </button>
                <button
                  type="button"
                  className="saanko-whatsapp-button"
                  onClick={handleRequest}
                  disabled={!whatsappNumber || !isAvailable || !selectedSize}
                  title={!whatsappNumber ? "Set VITE_SAANKO_WHATSAPP_NUMBER to enable WhatsApp requests" : "Request this product on WhatsApp"}
                >
                  <MessageCircle size={16} /> Buy Now
                </button>
              </div>
            )}

            {!variant && (
              <div className="saanko-product-unavailable-panel">
                <p>This product is being prepared. Please contact Saanko for more information.</p>
              </div>
            )}

            <div className="saanko-product-accordions">
              {product.topHighlights.length > 0 && (
                <section className="saanko-product-accordion">
                  <button type="button" onClick={() => toggleDetail("highlights")} aria-expanded={detailsOpen.highlights}>
                    <span>Top Highlights</span><ChevronDown size={18} className={detailsOpen.highlights ? "is-open" : ""} />
                  </button>
                  {detailsOpen.highlights && (
                    <dl>{product.topHighlights.map((item) => (
                      <div key={`${item.key}-${item.value}`}><dt>{item.key}</dt><dd>{item.value}</dd></div>
                    ))}</dl>
                  )}
                </section>
              )}
              {product.style.length > 0 && (
                <section className="saanko-product-accordion">
                  <button type="button" onClick={() => toggleDetail("style")} aria-expanded={detailsOpen.style}>
                    <span>Style</span><ChevronDown size={18} className={detailsOpen.style ? "is-open" : ""} />
                  </button>
                  {detailsOpen.style && (
                    <dl>{product.style.map((item) => (
                      <div key={`${item.key}-${item.value}`}><dt>{item.key}</dt><dd>{item.value}</dd></div>
                    ))}</dl>
                  )}
                </section>
              )}
              {product.about.length > 0 && (
                <section className="saanko-product-accordion">
                  <button type="button" onClick={() => toggleDetail("about")} aria-expanded={detailsOpen.about}>
                    <span>About the Product</span><ChevronDown size={18} className={detailsOpen.about ? "is-open" : ""} />
                  </button>
                  {detailsOpen.about && (
                    <ul className="saanko-about-bullets">{product.about.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
                  )}
                </section>
              )}
            </div>
            </div>
          </section>
        </div>
      </div>

      {shareMessage && <div className="saanko-product-toast" role="status">{shareMessage}</div>}
      {showSizeChart && sizeChart && <SizeChartDialog chart={sizeChart} onClose={closeSizeChart} />}
    </main><Footer /></>
  );
}

export default function ProductDetailPage(props: Props) {
  return <ProductDetailContent {...props} />;
}
