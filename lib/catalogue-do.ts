import { DurableObject } from "cloudflare:workers";

import { readCatalogueSheets } from "./google-sheets";
import { normalizeCatalogue } from "./catalogue-normalizer";

const REFRESH_INTERVAL_MS = 60_000;

const SNAPSHOT_KEY = "catalogueSnapshot";
const LAST_ATTEMPT_KEY = "lastAttemptAt";
const LAST_ERROR_KEY = "lastRefreshError";
const GATEWAYS_KEY = "activeGateways";
const GATEWAY_GENERATIONS_KEY = "gatewayGenerations";

interface CatalogueDOEnv {
  CATALOGUE_GATEWAYS: DurableObjectNamespace;
}

interface CatalogueSnapshot {
  catalogue: ReturnType<typeof normalizeCatalogue>;
  updatedAt: string;
}

type ActiveGateways = Record<string, number>;

export class CatalogueDO extends DurableObject<CatalogueDOEnv> {
  private readonly bindings: CatalogueDOEnv;

  constructor(ctx: DurableObjectState, env: CatalogueDOEnv) {
    super(ctx, env);
    this.bindings = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Register a gateway.
    if (request.method === "POST" && url.pathname === "/register") {
      const gateway = url.searchParams.get("gateway");
      const generation = Number(url.searchParams.get("generation") ?? "0");

      if (
        !gateway ||
        !/^gateway-\d+$/.test(gateway) ||
        !Number.isSafeInteger(generation) ||
        generation < 0
      ) {
        return Response.json(
          { error: "Invalid gateway registration." },
          { status: 400 }
        );
      }

      const accepted = await this.registerGateway(gateway, generation);

      return Response.json({
        success: true,
        accepted,
        snapshot: await this.getSnapshot(),
      });
    }

    // Unregister a gateway.
    if (request.method === "POST" && url.pathname === "/unregister") {
      const gateway = url.searchParams.get("gateway");
      const generation = Number(url.searchParams.get("generation"));

      if (
        !gateway ||
        !/^gateway-\d+$/.test(gateway) ||
        !Number.isSafeInteger(generation) ||
        generation < 0
      ) {
        return Response.json(
          { error: "Invalid gateway unregistration." },
          { status: 400 }
        );
      }

      await this.unregisterGateway(gateway, generation);

      return Response.json({ success: true });
    }

    // Retrieve the latest snapshot. 
    if (request.method === "GET" && url.pathname === "/snapshot") {
      const snapshot = await this.getSnapshot();

      const lastError =
        await this.ctx.storage.get<string>(LAST_ERROR_KEY);

      const lastAttempt =
        await this.ctx.storage.get<number>(LAST_ATTEMPT_KEY);

      const stale = Boolean(snapshot && (lastError || (lastAttempt !== undefined && Date.now() - lastAttempt > REFRESH_INTERVAL_MS * 2)));
      
      return Response.json(
        {
          success: true,
          available: Boolean(snapshot),
          stale,

          snapshot,

          diagnostics: {
            lastAttemptAt: lastAttempt
              ? new Date(lastAttempt).toISOString()
              : null,

            lastSuccessAt: snapshot?.updatedAt ?? null,

            lastError: lastError ?? null,
          },
        },
        {
          headers: {
            "Cache-Control": "no-store",
          },
        }
      );
    }

    return new Response("Not found", { status: 404 });
  }

  private async getSnapshot(): Promise<CatalogueSnapshot | null> {
    return (
      (await this.ctx.storage.get<CatalogueSnapshot>(SNAPSHOT_KEY)) ?? null
    );
  }

  private async getGateways(): Promise<ActiveGateways> {
    const stored = await this.ctx.storage.get<
      ActiveGateways | string[]
    >(GATEWAYS_KEY);

    if (!stored) return {};

    // Backward compatibility with the previous string[] format.
    if (Array.isArray(stored)) {
      const migrated: ActiveGateways = {};

      for (const gateway of stored) {
        migrated[gateway] = 0;
      }

      await this.ctx.storage.put(GATEWAYS_KEY, migrated);
      return migrated;
    }

    return stored;
  }

  private async getGatewayGenerations(): Promise<ActiveGateways> {
    return (
      (await this.ctx.storage.get<ActiveGateways>(
        GATEWAY_GENERATIONS_KEY
      )) ?? {}
    );
  }

  private async scheduleRefreshIfNeeded(): Promise<void> {
    const currentAlarm = await this.ctx.storage.getAlarm();

    if (currentAlarm !== null) return;

    const lastAttempt =
      (await this.ctx.storage.get<number>(LAST_ATTEMPT_KEY)) ?? 0;

    await this.ctx.storage.setAlarm(
      Math.max(Date.now(), lastAttempt + REFRESH_INTERVAL_MS)
    );
  }

  /**
   * Returns true when this registration is accepted.
   *
   * The lock protects only local Durable Object storage operations.
   * No network request is performed inside blockConcurrencyWhile().
   */
  private async registerGateway(
    gateway: string,
    generation: number
  ): Promise<boolean> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const gateways = await this.getGateways();
      const generations = await this.getGatewayGenerations();

      const highestGeneration = generations[gateway] ?? -1;
      const activeGeneration = gateways[gateway];

      // Reject registrations older than the latest known generation.
      if (generation < highestGeneration) {
        return false;
      }

      // Reject delayed registration from an already-unregistered generation.
      if (
        generation === highestGeneration &&
        activeGeneration === undefined
      ) {
        return false;
      }

      generations[gateway] = generation;
      gateways[gateway] = generation;

      await this.ctx.storage.put(
        GATEWAY_GENERATIONS_KEY,
        generations
      );

      await this.ctx.storage.put(GATEWAYS_KEY, gateways);

      await this.scheduleRefreshIfNeeded();

      return true;
    });
  }

  private async unregisterGateway(
    gateway: string,
    generation: number
  ): Promise<void> {
    await this.ctx.blockConcurrencyWhile(async () => {
      const gateways = await this.getGateways();
      const generations = await this.getGatewayGenerations();

      const highestGeneration = generations[gateway] ?? -1;

      // Ignore delayed unregistrations from older generations.
      if (generation < highestGeneration) {
        return;
      }

      // Preserve the latest generation even after removal.
      generations[gateway] = generation;

      const activeGeneration = gateways[gateway];

      if (
        activeGeneration !== undefined &&
        activeGeneration <= generation
      ) {
        delete gateways[gateway];
      }

      await this.ctx.storage.put(
        GATEWAY_GENERATIONS_KEY,
        generations
      );

      await this.ctx.storage.put(GATEWAYS_KEY, gateways);

      // Stop scheduled refreshes when no gateways remain.
      if (Object.keys(gateways).length === 0) {
        await this.ctx.storage.deleteAlarm();
      }
    });
  }

  async alarm(): Promise<void> {
    const shouldRefresh = await this.ctx.blockConcurrencyWhile(async () => {
      const gateways = await this.getGateways();

      if (Object.keys(gateways).length === 0) {
        return false;
      }

      const now = Date.now();

      const lastAttempt =
        (await this.ctx.storage.get<number>(LAST_ATTEMPT_KEY)) ?? 0;

      // Enforce the global 60-second refresh interval.
      if (now - lastAttempt < REFRESH_INTERVAL_MS) {
        await this.ctx.storage.setAlarm(
          lastAttempt + REFRESH_INTERVAL_MS
        );

        return false;
      }

      // Reserve the refresh slot before making Google requests.
      await this.ctx.storage.put(LAST_ATTEMPT_KEY, now);

      return true;
    });

    if (!shouldRefresh) return;

    try {
      console.log("Refreshing Saanko catalogue from Google Sheets.");

      // One complete batch read of all four spreadsheet ranges.
      const result = await readCatalogueSheets();

      const catalogue = normalizeCatalogue(result.data);
      const previous = await this.getSnapshot();

      const snapshot: CatalogueSnapshot = {
        catalogue,
        updatedAt: new Date().toISOString(),
      };

      // Save only after the complete read and normalization succeed.
      await this.ctx.storage.put(SNAPSHOT_KEY, snapshot);
      await this.ctx.storage.delete(LAST_ERROR_KEY);

      const changed =
        !previous ||
        JSON.stringify(previous.catalogue) !== JSON.stringify(catalogue);

      if (changed) {
        await this.broadcastSnapshot(snapshot);
      }

      console.log(
        changed
          ? "Catalogue updated and broadcast."
          : "Catalogue unchanged."
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unknown refresh error.";

      console.error("Saanko catalogue refresh failed:", error);

      // Retain the previous valid snapshot.
      await this.ctx.storage.put(LAST_ERROR_KEY, message);
    } finally {
      // Always restore the alarm schedule, even after a refresh failure.
      await this.ctx.blockConcurrencyWhile(async () => {
        const gateways = await this.getGateways();

        if (Object.keys(gateways).length > 0) {
          const lastAttempt =
            (await this.ctx.storage.get<number>(LAST_ATTEMPT_KEY)) ?? 0;

          await this.ctx.storage.setAlarm(
            Math.max(Date.now(), lastAttempt + REFRESH_INTERVAL_MS)
          );
        } else {
          await this.ctx.storage.deleteAlarm();
        }
      });
    }
  }

  private async broadcastSnapshot(
    snapshot: CatalogueSnapshot
  ): Promise<void> {
    const gateways = await this.getGateways();

    const message = JSON.stringify({
      type: "snapshot",
      catalogue: snapshot.catalogue,
      meta: {
        updatedAt: snapshot.updatedAt,
        stale: false,
      },
    });

    const results = await Promise.allSettled(
      Object.keys(gateways).map(async (gateway) => {
        const id = this.bindings.CATALOGUE_GATEWAYS.idFromName(gateway);
        const stub = this.bindings.CATALOGUE_GATEWAYS.get(id);

        const response = await stub.fetch(
          new Request(
            "https://catalogue.internal/broadcast",
            {
              method: "POST",
              body: message,
            }
          )
        );

        if (!response.ok) {
          throw new Error(
            `Broadcast to ${gateway} failed with status ${response.status}.`
          );
        }
      })
    );

    for (const result of results) {
      if (result.status === "rejected") {
        console.error(
          "Catalogue gateway broadcast failed:",
          result.reason
        );
      }
    }
  }
}
