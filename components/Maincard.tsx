
"use client";

import { useEffect, useState } from "react";
import type { CSSProperties, TransitionEvent } from "react";

import "./Maincard.css";

export type MaincardTag = {
  label: string;
  href: string;
};

export type MaincardProps = {
  type: number | string;
  Category: string;
  href: string;
  src: string;
  tags: MaincardTag[];
  svg: string;
  svgpos?: string;
  subcategoryImages?: Record<string, string[]>;
  catalogueImages?: string[];
};

/* -------------------------------------------------------
   DEFAULT FIRST IMAGES
------------------------------------------------------- */

const DEFAULT_SUBCATEGORY_IMAGES: Record<string, string[]> = {
  shirts: ["/shirts-first.png"],
  kurtas: ["/kurtas-first.png"],
  sarees: ["/sarees-first.png"],
  dresses: ["/dresses-first.png"],
  boys: ["/boys-first.png"],
  girls: ["/girls-first.png"],
  "couple-sets": ["/couples-first.png"],
  "family-sets": ["/family-first.png"],
};

type PanelKind = "all" | "subcategory";

type PanelProps = {
  kind: PanelKind;
  title: string;
  href: string;
  images: string[];
  active: boolean;
  slot: number;
  onActivate: () => void;
  reducedMotion: boolean;
};

/* -------------------------------------------------------
   CATEGORY NAME NORMALIZATION
------------------------------------------------------- */

function getSubcategoryKey(label: string): string {
  const normalized = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  if (normalized.includes("couple")) return "couple-sets";
  if (normalized.includes("family")) return "family-sets";
  if (normalized.includes("shirt")) return "shirts";
  if (normalized.includes("kurta")) return "kurtas";
  if (normalized.includes("saree")) return "sarees";

  if (
    normalized.includes("dress") ||
    normalized.includes("coord") ||
    normalized.includes("co ord")
  ) {
    return "dresses";
  }

  if (normalized.includes("boy")) return "boys";
  if (normalized.includes("girl")) return "girls";

  return "";
}

/* -------------------------------------------------------
   PORTRAIT LABELS
------------------------------------------------------- */

function getPortraitLabel(label: string): string {
  const normalized = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  if (normalized === "view all") return "VIEW";
  if (normalized === "dresses coord sets") return "DRESSES";
  if (normalized === "couple sets") return "COUPLES";
  if (normalized === "family sets") return "Family";
  if (normalized === "shop now") return "SHOP";
  if (normalized === "the family edit") return "FAMILY EDIT";

  return label;
}

function getLandscapeLabel(label: string): string {
  const normalized = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  if (normalized === "dresses coord sets") return "DRESSES";
  if (normalized === "the family edit") return "Family Edit";

  return label;
}

/* -------------------------------------------------------
   REDUCED MOTION PREFERENCE
------------------------------------------------------- */

function usePrefersReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );

    const updatePreference = () => {
      setReducedMotion(mediaQuery.matches);
    };

    updatePreference();

    mediaQuery.addEventListener("change", updatePreference);

    return () => {
      mediaQuery.removeEventListener("change", updatePreference);
    };
  }, []);

  return reducedMotion;
}

/* -------------------------------------------------------
   IMAGE CAROUSEL
------------------------------------------------------- */

function MaincardImageCarousel({
  images,
  category,
  reducedMotion,
  interval = 4000,
}: {
  images: string[];
  category: string;
  reducedMotion: boolean;
  interval?: number;
}) {
  const [slideIndex, setSlideIndex] = useState(0);
  const [transitionEnabled, setTransitionEnabled] = useState(true);

  const imageSignature = images.join("|");

  useEffect(() => {
    setSlideIndex(0);
    setTransitionEnabled(true);
  }, [imageSignature]);

  useEffect(() => {
    if (images.length <= 1 || reducedMotion) {
      return;
    }

    const timer = window.setInterval(() => {
      setSlideIndex((current) =>
        current >= images.length ? 0 : current + 1
      );
    }, interval);

    return () => window.clearInterval(timer);
  }, [images.length, imageSignature, interval, reducedMotion]);

  const trackImages =
    images.length > 1 ? [...images, images[0]] : images;

  function handleTransitionEnd(
    event: TransitionEvent<HTMLDivElement>
  ) {
    if (event.target !== event.currentTarget) return;

    if (images.length <= 1 || slideIndex !== images.length) {
      return;
    }

    setTransitionEnabled(false);
    setSlideIndex(0);

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setTransitionEnabled(true);
      });
    });
  }

  if (images.length === 0) {
    return (
      <div className="maincard-panel-image-placeholder" />
    );
  }

  return (
    <div
      className="maincard-panel-media-track-window"
      aria-label={`${category} collection images`}
    >
      <div
        className={[
          "maincard-panel-media-track",
          transitionEnabled ? "is-animated" : "is-resetting",
        ].join(" ")}
        style={{
          transform: `translate3d(-${slideIndex * 100}%, 0, 0)`,
        }}
        onTransitionEnd={handleTransitionEnd}
      >
        {trackImages.map((image, index) => (
          <div
            className="maincard-panel-media-slide"
            key={`${image}-${index}`}
            aria-hidden={index !== slideIndex}
          >
            <img
              src={image}
              alt={`${category} collection ${index + 1}`}
              loading={index === 0 ? "eager" : "lazy"}
              draggable={false}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------
   INDIVIDUAL PANEL
------------------------------------------------------- */

function MaincardPanel({
  kind,
  title,
  href,
  images,
  active,
  slot,
  onActivate,
  reducedMotion,
}: PanelProps) {
  const isSubcategory = kind === "subcategory";

  const displayTitle = isSubcategory ? title : "VIEW ALL";
  const portraitTitle = getPortraitLabel(displayTitle);
  const landscapeTitle = getLandscapeLabel(displayTitle);

  const displaySubtitle = isSubcategory ? "SHOP NOW" : title;
  const portraitSubtitle = getPortraitLabel(displaySubtitle);
  const landscapeSubtitle = getLandscapeLabel(displaySubtitle);

  return (
    <article
      className={[
        "maincard-panel",
        isSubcategory
          ? "maincard-panel--subcategory"
          : "maincard-panel--all",
        `maincard-panel--slot-${slot}`,
        active ? "is-active" : "is-muted",
      ].join(" ")}
      style={
        {
          "--panel-slot": slot,
          zIndex: isSubcategory ? (active ? 20 : slot + 1) : 40,
        } as CSSProperties
      }
      onPointerEnter={onActivate}
      onFocusCapture={onActivate}
    >
      <a
        href={href}
        className="maincard-panel-link"
        aria-label={
          isSubcategory
            ? `Shop ${title}`
            : `View all ${title}`
        }
      >
        <div className="maincard-panel-info">
          <h2 className="maincard-panel-title">
            <span className="maincard-panel-title-full">
              {landscapeTitle}
            </span>

            <span className="maincard-panel-title-portrait">
              {portraitTitle}
            </span>
          </h2>

          <div className="maincard-panel-subtitle">
            <span className="maincard-panel-subtitle-full">
              {landscapeSubtitle}
            </span>

            <span className="maincard-panel-subtitle-portrait">
              {portraitSubtitle}
            </span>
          </div>

          <span className="maincard-panel-rail-decoration" />
        </div>

        {isSubcategory && (
          <div className="maincard-panel-media">
            <MaincardImageCarousel
              images={images}
              category={title}
              reducedMotion={reducedMotion}
            />
          </div>
        )}
      </a>
    </article>
  );
}

/* -------------------------------------------------------
   MAIN CARD
------------------------------------------------------- */

export default function Maincard({
  type,
  Category,
  href,
  tags,
  subcategoryImages = {},
}: MaincardProps) {
  const reducedMotion = usePrefersReducedMotion();

  const visibleTags = tags.slice(0, 2);
  const subcategoryCount = visibleTags.length;

  const [activeIndex, setActiveIndex] = useState(
    subcategoryCount > 0 ? 1 : 0
  );

  const [hoveredIndex, setHoveredIndex] = useState<number | null>(
    null
  );

  /*
   * Synchronized automatic rotation.
   * View All remains permanently visible.
   */
  useEffect(() => {
    if (subcategoryCount === 0 || reducedMotion) {
      return;
    }

    const updateRotation = () => {
      const nextIndex =
        (Math.floor(Date.now() / 5000) % subcategoryCount) + 1;

      setActiveIndex(nextIndex);
    };

    updateRotation();

    const timer = window.setInterval(updateRotation, 250);

    return () => window.clearInterval(timer);
  }, [subcategoryCount, reducedMotion]);

  const displayedActiveIndex =
    hoveredIndex ?? activeIndex;

  /*
   * Each subcategory gets its own image list.
   * Custom images take priority over default images.
   */
  function getSubcategoryImages(tag: MaincardTag): string[] {
    const key = getSubcategoryKey(tag.label);

    const customImages =
      subcategoryImages[tag.href] ??
      (key ? subcategoryImages[key] : undefined);

    const defaultImages =
      key ? DEFAULT_SUBCATEGORY_IMAGES[key] ?? [] : [];

    const selectedImages =
      customImages && customImages.length > 0
        ? customImages
        : defaultImages;

    return [
      ...new Set(
        selectedImages
          .map((image) => image.trim())
          .filter(Boolean)
      ),
    ].slice(0, 5);
  }

  const panels: PanelProps[] = [
    {
      kind: "all",
      title: Category.toUpperCase(),
      href,
      images: [],
      active: true,
      slot: 0,
      onActivate: () => setHoveredIndex(null),
      reducedMotion,
    },

    ...visibleTags.map(
      (tag, index): PanelProps => ({
        kind: "subcategory",
        title: tag.label.toUpperCase(),
        href: tag.href,
        images: getSubcategoryImages(tag),
        active: displayedActiveIndex === index + 1,
        slot: index + 1,
        onActivate: () => setHoveredIndex(index + 1),
        reducedMotion,
      })
    ),
  ];

  return (
    <div
      className="maincard-container"
      data-type={type}
      onPointerLeave={() => setHoveredIndex(null)}
      onBlurCapture={(event) => {
        const nextTarget = event.relatedTarget as Node | null;

        if (
          !nextTarget ||
          !event.currentTarget.contains(nextTarget)
        ) {
          setHoveredIndex(null);
        }
      }}
    >
      <div className="maincard-subcategory-stack">
        {panels.map((panel) => (
          <MaincardPanel
            key={`${panel.href}-${panel.slot}`}
            {...panel}
          />
        ))}
      </div>
    </div>
  );
}
