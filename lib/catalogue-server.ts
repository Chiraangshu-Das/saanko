import { env } from "cloudflare:workers";
import type { Catalogue } from "@/lib/catalogue-normalizer";

type DurableObjectStubLike = {
  fetch(request: Request): Promise<Response>;
};

type DurableObjectNamespaceLike = {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStubLike;
};

type SnapshotResponse = {
  success?: boolean;
  snapshot?: {
    catalogue?: Catalogue;
    updatedAt?: string;
  } | null;
};

/**
 * Read the already-normalized catalogue snapshot from the existing coordinator.
 * This does not trigger a fresh Google Sheets read for every product-page view.
 */
export async function getCatalogueFromSnapshot(): Promise<Catalogue | null> {
  try {
    const namespace = (env as unknown as { CATALOGUE?: DurableObjectNamespaceLike }).CATALOGUE;
    if (!namespace) return null;

    const id = namespace.idFromName("global-catalogue");
    const stub = namespace.get(id);
    const response = await stub.fetch(
      new Request("https://catalogue.internal/snapshot", { method: "GET" })
    );

    if (!response.ok) return null;
    const result = (await response.json()) as SnapshotResponse;
    return result.snapshot?.catalogue ?? null;
  } catch (error) {
    console.error("Could not read the Saanko catalogue snapshot for metadata:", error);
    return null;
  }
}
