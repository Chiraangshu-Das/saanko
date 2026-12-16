import {
  bindings,
  defineConfig,
  defineWorker,
  exports,
} from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "saanko",
    entrypoint: "./worker.ts",
    compatibilityDate: "2026-10-13",
    compatibilityFlags: ["nodejs_compat"],
    observability: {
      enabled: true,
      headSamplingRate: 1,
    },
    assets: {
      notFoundHandling: "none",
    },
    exports: {
      CatalogueDO: exports.durableObject({ storage: "sqlite" }),
      CatalogueGatewayDO: exports.durableObject({ storage: "sqlite" }),
      AdminMutationDO: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      ASSETS: bindings.assets(),
      IMAGES: bindings.images(),
      GOOGLE_SERVICE_ACCOUNT_JSON: bindings.secret(),
      GOOGLE_SPREADSHEET_ID: bindings.secret(),
      ADMIN_OWNER_PASSWORD: bindings.secret(),
      ADMIN_CLIENT_PASSWORD: bindings.secret(),
      ADMIN_SESSION_SECRET: bindings.secret(),
      R2_PUBLIC_BASE_URL: bindings.secret(),
      SAANKO_IMAGES: bindings.r2({ name: "saanko-catalogue-images" }),
      CATALOGUE: bindings.durableObject({
        worker: "saanko",
        exportName: "CatalogueDO",
      }),
      CATALOGUE_GATEWAYS: bindings.durableObject({
        worker: "saanko",
        exportName: "CatalogueGatewayDO",
      }),
      ADMIN_MUTATIONS: bindings.durableObject({
        worker: "saanko",
        exportName: "AdminMutationDO",
      }),
    },
  }),
});
