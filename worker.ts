import handler from "vinext/server/fetch-handler";
import {
  handleAdminRequest,
  type AdminEnv,
} from "./lib/admin-api";

export { CatalogueDO } from "./lib/catalogue-do";
export { CatalogueGatewayDO } from "./lib/catalogue-gateway-do";
export { AdminMutationDO } from "./lib/admin-mutation-do";

const INITIAL_GATEWAY_COUNT = 6;
const EXPANSION_BATCH_SIZE = 5;
const MAX_GATEWAY_COUNT =
  INITIAL_GATEWAY_COUNT + EXPANSION_BATCH_SIZE;

// This is a per-Worker-isolate routing hint.
// The gateway's own admission check remains authoritative.
let knownGatewayCount = INITIAL_GATEWAY_COUNT;

function hashClientId(value: string): number {
  let hash = 2166136261;

  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

async function connectToGateway(
  request: Request,
  env: Cloudflare.Env,
  gatewayIndex: number,
  poolSize: number
): Promise<Response> {
  const gatewayName = `gateway-${gatewayIndex}`;

  const gatewayId = env.CATALOGUE_GATEWAYS.idFromName(gatewayName);
  const gateway = env.CATALOGUE_GATEWAYS.get(gatewayId);

  const gatewayUrl = new URL(request.url);

  gatewayUrl.pathname = "/connect";
  gatewayUrl.searchParams.set("gateway", gatewayName);
  gatewayUrl.searchParams.set("pool", String(poolSize));

  return gateway.fetch(new Request(gatewayUrl, request));
}

function getCandidateIndices(
  clientId: string,
  poolSize: number
): number[] {
  const startIndex = hashClientId(clientId) % poolSize;
  const indices: number[] = [];

  for (let offset = 0; offset < poolSize; offset++) {
    indices.push((startIndex + offset) % poolSize);
  }

  return indices;
}

async function routeCatalogueConnection(
  request: Request,
  env: Cloudflare.Env,
  clientId: string
): Promise<Response> {
  let poolSize = Math.min(
    knownGatewayCount,
    MAX_GATEWAY_COUNT
  );

  const attempted = new Set<number>();

  while (attempted.size < poolSize) {
    const candidates = getCandidateIndices(clientId, poolSize);

    const gatewayIndex = candidates.find(
      (index) => !attempted.has(index)
    );

    if (gatewayIndex === undefined) break;

    let response = await connectToGateway(
      request,
      env,
      gatewayIndex,
      poolSize
    );

    const requestedExpansion =
      response.headers.get("X-Saanko-Gateway-Expand") === "true";

    if (requestedExpansion && poolSize < MAX_GATEWAY_COUNT) {
      // Remember the expanded pool in this Worker isolate.
      knownGatewayCount = MAX_GATEWAY_COUNT;
      poolSize = MAX_GATEWAY_COUNT;

      // Retry this same gateway with the expanded-pool flag.
      response = await connectToGateway(
        request,
        env,
        gatewayIndex,
        poolSize
      );
    }

    if (
      response.status === 503 &&
      response.headers.get("X-Saanko-Gateway-Full") === "true"
    ) {
      attempted.add(gatewayIndex);
      continue;
    }

    if (
      response.status === 503 &&
      response.headers.get("X-Saanko-Gateway-Expand") === "true"
    ) {
      attempted.add(gatewayIndex);
      continue;
    }

    return response;
  }

  return new Response("Catalogue connection capacity reached.", {
    status: 503,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

export default {
  async fetch(
    request: Request,
    env: Cloudflare.Env,
    ctx: ExecutionContext
  ): Promise<Response> {
    const url = new URL(request.url);

    
    // Authenticated admin API.
    if (url.pathname.startsWith("/api/admin")) {
      const isMutation =
        (url.pathname === "/api/admin/publish" &&
          request.method === "POST") ||
        (url.pathname === "/api/admin/product" &&
          request.method === "DELETE");

      if (isMutation) {
        const id = env.ADMIN_MUTATIONS.idFromName(
          "global-admin-mutations"
        );

        const stub = env.ADMIN_MUTATIONS.get(id);

        return stub.fetch(request);
      }

      return handleAdminRequest(
        request,
        env as unknown as AdminEnv
      );
    }

    // Existing public catalogue WebSocket architecture.
    if (url.pathname === "/api/catalogue/live") {
      if (request.method !== "GET") {
        return new Response("Method not allowed.", {
          status: 405,
        });
      }

      if (
        request.headers.get("Upgrade")?.toLowerCase() !== "websocket"
      ) {
        return new Response("WebSocket upgrade required.", {
          status: 426,
        });
      }

      const clientId = url.searchParams.get("clientId");

      if (!clientId || clientId.length > 128) {
        return new Response("Invalid client ID.", {
          status: 400,
        });
      }

      return routeCatalogueConnection(
        request,
        env,
        clientId
      );
    }

    return handler.fetch(request, env, ctx);
  },
};
