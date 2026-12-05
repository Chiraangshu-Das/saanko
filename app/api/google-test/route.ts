import { readCatalogueSheets } from "@/lib/google-sheets";
import { normalizeCatalogue } from "@/lib/catalogue-normalizer";

export async function GET() {
  try {
    const result = await readCatalogueSheets();
    const catalogue = normalizeCatalogue(result.data);

    return Response.json({
      success: true,
      message: "Google Sheets and catalogue normalization successful.",
      spreadsheetId: result.spreadsheetId,
      sheets: result.sheets,

      // Verify permanent public IDs.
      publicIdVerification: catalogue.products.map((product) => ({
        title: product.title,
        publicSlug: product.publicSlug,

        variants: product.variants.map((variant) => ({
          color: variant.color,
          publicVariantId: variant.publicVariantId,
        })),
      })),

      catalogue: {
        products: catalogue.products.length,

        variants: catalogue.products.reduce(
          (total, product) => total + product.variants.length,
          0
        ),

        sizeGroups: catalogue.products.reduce(
          (total, product) =>
            total +
            product.variants.reduce(
              (variantTotal, variant) =>
                variantTotal + variant.sizeGroups.length,
              0
            ),
          0
        ),

        sizeOptions: catalogue.products.reduce(
          (total, product) =>
            total +
            product.variants.reduce(
              (variantTotal, variant) =>
                variantTotal +
                variant.sizeGroups.reduce(
                  (groupTotal, group) =>
                    groupTotal + group.sizes.length,
                  0
                ),
              0
            ),
          0
        ),

        sizeCharts: catalogue.sizeCharts.length,
      },
    });
  } catch (error) {
    console.error("Catalogue test failed:", error);

    return Response.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Unknown catalogue error.",
      },
      { status: 500 }
    );
  }
}
