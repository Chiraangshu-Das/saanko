import { DurableObject } from "cloudflare:workers";

const INITIAL_GATEWAY_COUNT = 6;
const EXPANSION_BATCH_SIZE = 5;
const MAX_GATEWAY_COUNT =
  INITIAL_GATEWAY_COUNT + EXPANSION_BATCH_SIZE;

const SOFT_CONNECTION_LIMIT = 28_000;
const HARD_CONNECTION_LIMIT = 30_000;

const SNAPSHOT_KEY = "gatewaySnapshot";
const ACTIVE_KEY = "gatewayActive";
const GENERATION_KEY = "gatewayGeneration";

interface CatalogueSnapshot {
  catalogue: unknown;
  updatedAt: string;
}

interface RegistrationResponse {
  success: boolean;
  accepted: boolean;
  snapshot: CatalogueSnapshot | null;
}

interface GatewayAttachment {
  gateway: string;
}

interface Activation {
  shouldRegister: boolean;
  generation: number;
}

interface Deactivation {
  shouldUnregister: boolean;
  generation: number;
}

interface CatalogueGatewayDOEnv {
  CATALOGUE: DurableObjectNamespace;
}

export class CatalogueGatewayDO extends DurableObject<CatalogueGatewayDOEnv> {
  private readonly bindings: CatalogueGatewayDOEnv;

  constructor(ctx: DurableObjectState, env: CatalogueGatewayDOEnv) {
    super(ctx, env);
    this.bindings = env;
  }

  private coordinator() {
    const id = this.bindings.CATALOGUE.idFromName("global-catalogue");
    return this.bindings.CATALOGUE.get(id);
  }

  private async getSnapshot(): Promise<CatalogueSnapshot | null> {
    return (
      (await this.ctx.storage.get<CatalogueSnapshot>(SNAPSHOT_KEY)) ?? null
    );
  }

  private async saveSnapshot(snapshot: CatalogueSnapshot): Promise<void> {
    await this.ctx.storage.put(SNAPSHOT_KEY, snapshot);
  }

  private snapshotMessage(snapshot: CatalogueSnapshot): string {
    return JSON.stringify({
      type: "snapshot",
      catalogue: snapshot.catalogue,
      meta: {
        updatedAt: snapshot.updatedAt,
        stale: false,
      },
    });
  }

  private async sendSnapshot(
    socket: WebSocket,
    snapshot: CatalogueSnapshot
  ): Promise<void> {
    socket.send(this.snapshotMessage(snapshot));
  }

  private async broadcastSnapshot(
    snapshot: CatalogueSnapshot
  ): Promise<void> {
    const message = this.snapshotMessage(snapshot);

    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message);
      } catch (error) {
        console.error("Could not send catalogue snapshot:", error);
      }
    }
  }

  // This lock only performs local storage operations.
  // Coordinator network requests happen after this method returns.
  private async activateGateway(): Promise<Activation> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const active =
        (await this.ctx.storage.get<boolean>(ACTIVE_KEY)) ?? false;

      const generation =
        (await this.ctx.storage.get<number>(GENERATION_KEY)) ?? 0;

      if (active) {
        return {
          shouldRegister: false,
          generation,
        };
      }

      const nextGeneration = generation + 1;

      await this.ctx.storage.put(GENERATION_KEY, nextGeneration);
      await this.ctx.storage.put(ACTIVE_KEY, true);

      return {
        shouldRegister: true,
        generation: nextGeneration,
      };
    });
  }

  // Roll back an activation only if its generation is still current.
  private async rollbackFailedActivation(
    generation: number
  ): Promise<boolean> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const currentGeneration =
        (await this.ctx.storage.get<number>(GENERATION_KEY)) ?? 0;

      const active =
        (await this.ctx.storage.get<boolean>(ACTIVE_KEY)) ?? false;

      if (!active || currentGeneration !== generation) {
        return false;
      }

      await this.ctx.storage.put(ACTIVE_KEY, false);

      for (const socket of this.ctx.getWebSockets()) {
        try {
          socket.close(1011, "Catalogue registration failed.");
        } catch (error) {
          console.error("Could not close failed gateway socket:", error);
        }
      }

      return true;
    });
  }

  private async deactivateIfEmpty(): Promise<Deactivation> {
    return this.ctx.blockConcurrencyWhile(async () => {
      if (this.ctx.getWebSockets().length > 0) {
        return {
          shouldUnregister: false,
          generation: 0,
        };
      }

      const active =
        (await this.ctx.storage.get<boolean>(ACTIVE_KEY)) ?? false;

      if (!active) {
        return {
          shouldUnregister: false,
          generation: 0,
        };
      }

      const generation =
        (await this.ctx.storage.get<number>(GENERATION_KEY)) ?? 0;

      await this.ctx.storage.put(ACTIVE_KEY, false);

      return {
        shouldUnregister: true,
        generation,
      };
    });
  }

  private async unregisterGeneration(
    gateway: string,
    generation: number
  ): Promise<void> {
    try {
      const response = await this.coordinator().fetch(
        new Request(
          `https://catalogue.internal/unregister?gateway=${encodeURIComponent(
            gateway
          )}&generation=${generation}`,
          { method: "POST" }
        )
      );

      if (!response.ok) {
        console.error(
          "Coordinator rejected gateway unregistration:",
          response.status
        );
      }
    } catch (error) {
      console.error("Gateway unregistration failed:", error);
    }
  }

  private async unregisterIfEmpty(gateway: string): Promise<void> {
    if (!gateway) return;

    const result = await this.deactivateIfEmpty();

    if (!result.shouldUnregister) return;

    await this.unregisterGeneration(gateway, result.generation);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Receive and distribute coordinator snapshot updates.
    if (request.method === "POST" && url.pathname === "/broadcast") {
      try {
        const message = await request.text();

        const parsed = JSON.parse(message) as {
          type?: string;
          catalogue?: unknown;
          meta?: { updatedAt?: string };
        };

        if (parsed.type !== "snapshot" || !parsed.meta?.updatedAt) {
          return new Response("Invalid snapshot message.", {
            status: 400,
          });
        }

        const snapshot: CatalogueSnapshot = {
          catalogue: parsed.catalogue,
          updatedAt: parsed.meta.updatedAt,
        };

        await this.saveSnapshot(snapshot);
        await this.broadcastSnapshot(snapshot);

        return new Response(null, { status: 204 });
      } catch (error) {
        console.error("Gateway broadcast failed:", error);

        return new Response("Invalid broadcast.", {
          status: 400,
        });
      }
    }

    // Establish a browser WebSocket connection.
    if (request.method === "GET" && url.pathname === "/connect") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("WebSocket upgrade required.", {
          status: 426,
        });
      }

      const gatewayName = url.searchParams.get("gateway");

      if (!gatewayName || !/^gateway-\d+$/.test(gatewayName)) {
        return new Response("Invalid gateway identifier.", {
          status: 400,
        });
      }

      const gatewayIndex = Number(gatewayName.slice("gateway-".length));

      if (
        !Number.isInteger(gatewayIndex) ||
        gatewayIndex < 0 ||
        gatewayIndex >= MAX_GATEWAY_COUNT
      ) {
        return new Response("Unknown gateway.", {
          status: 400,
        });
      }

      const expandedPool =
        url.searchParams.get("pool") === String(MAX_GATEWAY_COUNT);

      const currentConnections = this.ctx.getWebSockets().length;

      if (currentConnections >= HARD_CONNECTION_LIMIT) {
        return new Response("Gateway connection capacity reached.", {
          status: 503,
          headers: {
            "X-Saanko-Gateway-Full": "true",
            "Cache-Control": "no-store",
          },
        });
      }

      // Initial gateways signal expansion at 28,000 connections
      // until the Worker learns that the pool has expanded to 11.
      if (
        gatewayIndex < INITIAL_GATEWAY_COUNT &&
        currentConnections >= SOFT_CONNECTION_LIMIT &&
        !expandedPool
      ) {
        return new Response("Gateway expansion required.", {
          status: 503,
          headers: {
            "X-Saanko-Gateway-Expand": "true",
            "Cache-Control": "no-store",
          },
        });
      }

      // Accept the WebSocket before the first await.
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      server.serializeAttachment({
        gateway: gatewayName,
      } satisfies GatewayAttachment);

      this.ctx.acceptWebSocket(server);

      try {
        const cachedSnapshot = await this.getSnapshot();
        const activation = await this.activateGateway();

        let latestSnapshot = cachedSnapshot;
        let snapshotWasBroadcast = false;

        if (activation.shouldRegister) {
          try {
            const registration = await this.coordinator().fetch(
              new Request(
                `https://catalogue.internal/register?gateway=${encodeURIComponent(
                  gatewayName
                )}&generation=${activation.generation}`,
                { method: "POST" }
              )
            );

            if (!registration.ok) {
              throw new Error(
                `Coordinator registration failed: ${registration.status}`
              );
            }

            const result =
              (await registration.json()) as RegistrationResponse;

            if (!result.success || !result.accepted) {
              throw new Error("Coordinator rejected gateway registration.");
            }

            if (result.snapshot) {
              latestSnapshot = result.snapshot;

              await this.saveSnapshot(result.snapshot);
              await this.broadcastSnapshot(result.snapshot);

              snapshotWasBroadcast = true;
            }
          } catch (error) {
            console.error("Gateway registration failed:", error);

            const rolledBack = await this.rollbackFailedActivation(
              activation.generation
            );

            if (rolledBack) {
              await this.unregisterGeneration(
                gatewayName,
                activation.generation
              );
            }

            return new Response("Catalogue service unavailable.", {
              status: 503,
              headers: {
                "Cache-Control": "no-store",
              },
            });
          }
        }

        // Send waiting status ONLY when no snapshot is available.
        if (!latestSnapshot) {
          try {
            server.send(
              JSON.stringify({
                type: "status",
                status: "waiting-for-catalogue",
              })
            );
          } catch (error) {
            console.error("Could not send waiting status:", error);
          }
        } else if (!snapshotWasBroadcast) {
          // A coordinator broadcast already included this socket.
          // Avoid sending the same snapshot twice.
          try {
            await this.sendSnapshot(server, latestSnapshot);
          } catch (error) {
            console.error("Could not send initial catalogue snapshot:", error);
          }
        }

        return new Response(null, {
          status: 101,
          webSocket: client,
        });
      } catch (error) {
        console.error("Catalogue connection setup failed:", error);

        try {
          server.close(1011, "Catalogue service unavailable.");
        } catch {}

        return new Response("Catalogue service unavailable.", {
          status: 503,
          headers: {
            "Cache-Control": "no-store",
          },
        });
      }
    }

    return new Response("Not found", { status: 404 });
  }

  async webSocketMessage(
    socket: WebSocket,
    message: string | ArrayBuffer
  ): Promise<void> {
    if (typeof message !== "string") return;

    try {
      const data = JSON.parse(message) as { type?: string };

      if (data.type !== "RESYNC") return;

      const snapshot = await this.getSnapshot();

      if (snapshot) {
        await this.sendSnapshot(socket, snapshot);
      }
    } catch (error) {
      console.error("WebSocket message handling failed:", error);
    }
  }

  async webSocketClose(
    socket: WebSocket,
    _code: number,
    _reason: string,
    _wasClean: boolean
  ): Promise<void> {
    const attachment =
      socket.deserializeAttachment() as GatewayAttachment | null;

    await this.unregisterIfEmpty(attachment?.gateway ?? "");
  }

  async webSocketError(
    socket: WebSocket,
    error: unknown
  ): Promise<void> {
    console.error("Catalogue WebSocket error:", error);

    const attachment =
      socket.deserializeAttachment() as GatewayAttachment | null;

    await this.unregisterIfEmpty(attachment?.gateway ?? "");
  }
}
