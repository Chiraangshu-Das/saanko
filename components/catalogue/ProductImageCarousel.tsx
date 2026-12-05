"use client";

import { useEffect, useRef, useState } from "react";
import type { TransitionEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

type Props = {
  images: string[];
  alt: string;
};

export default function ProductImageCarousel({ images, alt }: Props) {
  const [mouseActive, setMouseActive] = useState(false);
  const [focusActive, setFocusActive] = useState(false);
  const [trackIndex, setTrackIndex] = useState(1);
  const [transitionEnabled, setTransitionEnabled] = useState(true);
  const [isAnimating, setIsAnimating] = useState(false);
  const touchStart = useRef<number | null>(null);
  const safeImages = images.filter(Boolean);
  const imageSignature = safeImages.join("\u001f");
  const hasMultipleImages = safeImages.length > 1;
  const activeIndex = safeImages.length === 0
    ? 0
    : trackIndex === 0
      ? safeImages.length - 1
      : trackIndex === safeImages.length + 1
        ? 0
        : trackIndex - 1;

  useEffect(() => {
    setTransitionEnabled(false);
    setTrackIndex(1);
    setIsAnimating(false);
    const frame = window.requestAnimationFrame(() => setTransitionEnabled(true));
    return () => window.cancelAnimationFrame(frame);
  }, [imageSignature]);

  function move(direction: number) {
    if (!hasMultipleImages || isAnimating) return;
    setIsAnimating(true);
    setTrackIndex((current) => current + direction);
  }

  function showImage(index: number) {
    if (!hasMultipleImages || isAnimating) return;
    const target = index + 1;
    if (target === trackIndex) return;
    setIsAnimating(true);
    setTrackIndex(target);
  }

  function handleTrackTransitionEnd(event: TransitionEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || event.propertyName !== "transform") return;

    if (trackIndex === 0) {
      // The last real image has slid in from the left using the leading clone.
      // Jump to its real slide without a visible reverse animation.
      setTransitionEnabled(false);
      setTrackIndex(safeImages.length);
      // Give the browser a full paint at the equivalent real slide position
      // before re-enabling transitions. A single frame can be coalesced with
      // the state update and cause the visible "double slide" on wraparound.
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setTransitionEnabled(true);
          setIsAnimating(false);
        });
      });
      return;
    }

    if (trackIndex === safeImages.length + 1) {
      // The first real image has slid in from the right using the trailing clone.
      setTransitionEnabled(false);
      setTrackIndex(1);
      // Give the browser a full paint at the equivalent real slide position
      // before re-enabling transitions. A single frame can be coalesced with
      // the state update and cause the visible "double slide" on wraparound.
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setTransitionEnabled(true);
          setIsAnimating(false);
        });
      });
      return;
    }

    setIsAnimating(false);
  }

  useEffect(() => {
    if ((!mouseActive && !focusActive) || !hasMultipleImages) return;

    function handleWindowKeyDown(event: KeyboardEvent) {
      const target = event.target;
      if (
        target instanceof HTMLElement
        && target.closest("input, textarea, select, [contenteditable='true']")
      ) return;

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        move(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        move(1);
      }
    }

    window.addEventListener("keydown", handleWindowKeyDown);
    return () => window.removeEventListener("keydown", handleWindowKeyDown);
  }, [focusActive, hasMultipleImages, isAnimating, mouseActive]);

  const trackImages = hasMultipleImages
    ? [safeImages[safeImages.length - 1], ...safeImages, safeImages[0]]
    : safeImages;

  return (
    <div
      className="product-card-image-carousel"
      role="group"
      aria-label={`${alt} image gallery`}
      tabIndex={hasMultipleImages ? 0 : -1}
      onMouseEnter={() => setMouseActive(true)}
      onMouseLeave={() => setMouseActive(false)}
      onFocusCapture={() => setFocusActive(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusActive(false);
      }}
      onTouchStart={(event) => { touchStart.current = event.touches[0]?.clientX ?? null; }}
      onTouchEnd={(event) => {
        if (touchStart.current === null) return;
        const end = event.changedTouches[0]?.clientX ?? touchStart.current;
        const difference = end - touchStart.current;
        if (Math.abs(difference) > 35) move(difference < 0 ? 1 : -1);
        touchStart.current = null;
      }}
    >
      {trackImages.length > 0 ? (
        <div
          className={`product-card-image-track${transitionEnabled ? " is-animated" : ""}`}
          style={{ transform: hasMultipleImages ? `translateX(-${trackIndex * 100}%)` : "translateX(0)" }}
          onTransitionEnd={handleTrackTransitionEnd}
        >
          {trackImages.map((src, index) => {
            const isClone = hasMultipleImages && (index === 0 || index === trackImages.length - 1);
            return (
              <img
                key={`${index}-${src}`}
                src={src}
                alt={isClone ? "" : alt}
                aria-hidden={isClone ? true : undefined}
                draggable={false}
              />
            );
          })}
        </div>
      ) : (
        <div className="product-card-no-image"><span>Saanko</span></div>
      )}

      {hasMultipleImages && (
        <>
          <button
            type="button"
            className="product-image-arrow product-image-arrow-left"
            onClick={() => move(-1)}
            disabled={isAnimating}
            aria-label="Previous product image"
          >
            <ChevronLeft size={17} />
          </button>
          <button
            type="button"
            className="product-image-arrow product-image-arrow-right"
            onClick={() => move(1)}
            disabled={isAnimating}
            aria-label="Next product image"
          >
            <ChevronRight size={17} />
          </button>
          <div className="product-image-dots" aria-label={`Image ${activeIndex + 1} of ${safeImages.length}`}>
            {safeImages.map((_, index) => (
              <button
                type="button"
                key={index}
                className={index === activeIndex ? "is-current" : ""}
                onClick={() => showImage(index)}
                disabled={isAnimating}
                aria-label={`Show image ${index + 1}`}
                aria-current={index === activeIndex ? "true" : undefined}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
