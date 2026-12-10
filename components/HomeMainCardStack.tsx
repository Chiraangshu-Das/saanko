"use client";

import { useMemo } from "react";
import { useCatalogue } from "@/components/useCatalogue";
import Maincard from "@/components/Maincard";
import type { MaincardProps, MaincardTag,} from "@/components/Maincard";
import type { CatalogueProduct,} from "@/lib/catalogue-normalizer";

/* =====================================================
   CATEGORY DEFINITIONS
===================================================== */

type HomeCategory =
  | "men"
  | "women"
  | "kids"
  | "family";

type MaincardDefinition = {
  key: HomeCategory;

  card: Omit<
    MaincardProps,
    "subcategoryImages" | "catalogueImages"
  >;
};

const MAIN_CARD_DEFINITIONS: MaincardDefinition[] = [
  {
    key: "men",
    card: {
      type: 1,
      Category: "MEN",
      href: "/men",
      src: "/men_image.png",
      tags: [
        { label: "Shirts", href: "/men/shirts" },
        { label: "Kurtas", href: "/men/kurtas" },
      ],
      svg: "/men_svg.png",
      svgpos: "right",
    },
  },

  {
    key: "women",
    card: {
      type: 2,
      Category: "WOMEN",
      href: "/women",
      src: "/women_image.png",
      tags: [
        {
          label: "Dresses & Coord Sets",
          href: "/women/dresses-and-coord-sets",
        },
        {
          label: "Sarees",
          href: "/women/sarees",
        },
      ],
      svg: "/women_svg.png",
      svgpos: "0px",
    },
  },

  {
    key: "kids",
    card: {
      type: 3,
      Category: "KIDS",
      href: "/kids",
      src: "/kids_image.png",
      tags: [
        { label: "Boys", href: "/kids/boys" },
        { label: "Girls", href: "/kids/girls" },
      ],
      svg: "/kids_svg.png",
      svgpos: "right",
    },
  },

  {
    key: "family",
    card: {
      type: 4,
      Category: "THE FAMILY EDIT",
      href: "/family-edit",
      src: "/family_image.png",
      tags: [
        {
          label: "Couple Sets",
          href: "/family-edit/couple-sets",
        },
        {
          label: "Family Sets",
          href: "/family-edit/family-sets",
        },
      ],
      svg: "/family_svg.png",
      svgpos: "right",
    },
  },
];

/* =====================================================
   NORMALIZATION
===================================================== */

function normalizeText(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function singularizeWord(word: string): string {
  if (word.length < 4) return word;

  if (word.endsWith("sses")) {
    return word.slice(0, -2);
  }

  if (word.endsWith("ies")) {
    return `${word.slice(0, -3)}y`;
  }

  if (word.endsWith("s") && !word.endsWith("ss")) {
    return word.slice(0, -1);
  }

  return word;
}

function normalizeSubcategory(value: string): string {
  return normalizeText(value)
    .split(" ")
    .map(singularizeWord)
    .join(" ");
}

/* =====================================================
   CATEGORY MATCHING
===================================================== */

const CATEGORY_ALIASES: Record<HomeCategory, string[]> = {
  men: [
    "men",
    "mens",
    "men s",
    "man",
  ],

  women: [
    "women",
    "womens",
    "women s",
    "woman",
  ],

  kids: [
    "kids",
    "kid",
    "children",
    "child",
  ],

  family: [
    "family",
    "family edit",
    "the family edit",
  ],
};

function matchesCategory(
  product: CatalogueProduct,
  category: HomeCategory
): boolean {
  const productCategory = normalizeText(product.category);

  return CATEGORY_ALIASES[category].some(
    (alias) => normalizeText(alias) === productCategory
  );
}

/* =====================================================
   SUBCATEGORY MATCHING
===================================================== */

function getTagAliases(tag: MaincardTag): string[] {
  const lastPathSegment =
    tag.href
      .split("?")[0]
      .split("/")
      .filter(Boolean)
      .pop() ?? "";

  const slugLabel = lastPathSegment.replace(/-/g, " ");

  const aliases = new Set([
    normalizeSubcategory(tag.label),
    normalizeSubcategory(slugLabel),
  ]);

  if (
    normalizeText(tag.label) ===
    "dresses and coord sets"
  ) {
    aliases.add(normalizeSubcategory("Dresses"));
    aliases.add(normalizeSubcategory("Coord Sets"));
  }

  return [...aliases].filter(Boolean);
}

function matchesSubcategory(
  product: CatalogueProduct,
  tag: MaincardTag
): boolean {
  const productSubcategory = normalizeSubcategory(
    product.subcategory
  );

  if (!productSubcategory) return false;

  return getTagAliases(tag).some((alias) => {
    return (
      productSubcategory === alias ||
      productSubcategory.includes(` ${alias} `) ||
      productSubcategory.startsWith(`${alias} `) ||
      productSubcategory.endsWith(` ${alias}`)
    );
  });
}

/* =====================================================
   CATALOGUE IMAGE COLLECTION
===================================================== */

function collectProductImages(
  products: CatalogueProduct[]
): string[] {
  const images = products.flatMap((product) => {
    const productImage = product.variants
      .flatMap((variant) => variant.images)
      .map((image) => image.trim())
      .find(Boolean);

    return productImage ? [productImage] : [];
  });

  return [...new Set(images)];
}

/* =====================================================
   HOMEPAGE COLLECTION CARDS
===================================================== */

export default function HomeMainCardStack() {
  const { catalogue } = useCatalogue();

  const cards = useMemo(() => {
    const products = catalogue?.products ?? [];

    return MAIN_CARD_DEFINITIONS.map(({ key, card }) => {
      // Match all products belonging to this parent category.
      const categoryProducts = products.filter((product) =>
        matchesCategory(product, key)
      );

      // Collect category-wide images for fallback use.
      const catalogueImages = collectProductImages(
        categoryProducts
      ).slice(0, 5);

      // Collect images separately for each subcategory.
      const subcategoryImages: Record<string, string[]> = {};

      for (const tag of card.tags) {
        const matchingProducts = categoryProducts.filter(
          (product) =>
            matchesSubcategory(product, tag)
        );

        subcategoryImages[tag.href] =
          collectProductImages(matchingProducts).slice(0, 5);
      }

      return {
        ...card,
        subcategoryImages,
        catalogueImages,
      };
    });
  }, [catalogue]);

  return (
    <section className="main-section">
      {cards.map((card) => (
        <Maincard
          key={`${card.href}-${card.type}`}
          {...card}
        />
      ))}
    </section>
  );
}
