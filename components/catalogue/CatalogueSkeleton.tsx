"use client";

export default function CatalogueSkeleton() {
  return (
    <div className="catalogue-skeleton-grid" aria-label="Loading catalogue">
      {Array.from({ length: 8 }, (_, index) => (
        <div className="catalogue-skeleton-card" key={index}>
          <div className="catalogue-skeleton-image" />
          <div className="catalogue-skeleton-line catalogue-skeleton-line-short" />
          <div className="catalogue-skeleton-line" />
          <div className="catalogue-skeleton-line catalogue-skeleton-line-medium" />
          <div className="catalogue-skeleton-pills"><i /><i /><i /></div>
          <div className="catalogue-skeleton-line catalogue-skeleton-line-short" />
          <div className="catalogue-skeleton-button" />
        </div>
      ))}
    </div>
  );
}
