"use client";

import {
  createContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";

export type ConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "error"
  | "disconnected";

export interface CatalogueMeta {
  updatedAt: string;
  stale: boolean;
}

interface CatalogueSnapshotMessage {
  type: "snapshot";
  catalogue: unknown;
  meta: CatalogueMeta;
}

export interface CatalogueContextValue {
  catalogue: unknown;
  meta: CatalogueMeta | null;
  status: ConnectionStatus;
  isConnected: boolean;
}

export const CatalogueContext =
  createContext<CatalogueContextValue | null>(null);

export default function CatalogueProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [catalogue, setCatalogue] = useState<unknown>(null);
  const [meta, setMeta] = useState<CatalogueMeta | null>(null);
  const [status, setStatus] =
    useState<ConnectionStatus>("connecting");

  useEffect(() => {
    let stopped = false;
    let sharedPort: MessagePort | null = null;
    let sharedWorker: SharedWorker | null = null;
    let fallbackSocket: WebSocket | null = null;

    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let stableTimer: ReturnType<typeof setTimeout> | null = null;
    let reconnectAttempts = 0;
    let fallbackStarted = false;

    function handleMessage(data: unknown) {
      if (!data || typeof data !== "object") return;

      const message = data as
        | CatalogueSnapshotMessage
        | { type: "status"; status: ConnectionStatus };

      if (message.type === "snapshot") {
        setCatalogue(message.catalogue);
        setMeta(message.meta);
      }

      if (message.type === "status") {
        setStatus(message.status);
      }
    }

    function startFallback() {
      if (stopped || fallbackStarted) return;

      fallbackStarted = true;

      if (sharedPort) {
        try {
          sharedPort.postMessage({ type: "DISCONNECT" });
          sharedPort.close();
        } catch {}

        sharedPort = null;
      }

      function connectFallback() {
        if (stopped) return;

        setStatus(
          reconnectAttempts === 0 ? "connecting" : "reconnecting"
        );

        const protocol =
          window.location.protocol === "https:" ? "wss:" : "ws:";

        const clientId =
          typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

        const url =
          `${protocol}//${window.location.host}` +
          `/api/catalogue/live?clientId=${encodeURIComponent(clientId)}`;

        const currentSocket = new WebSocket(url);
        fallbackSocket = currentSocket;

        currentSocket.onopen = () => {
          if (stopped || fallbackSocket !== currentSocket) return;

          setStatus("connected");

          if (stableTimer) clearTimeout(stableTimer);

          stableTimer = setTimeout(() => {
            reconnectAttempts = 0;
          }, 30_000);
        };

        currentSocket.onmessage = (event: MessageEvent<string>) => {
          if (stopped || fallbackSocket !== currentSocket) return;

          try {
            handleMessage(JSON.parse(event.data));
          } catch (error) {
            console.error("Invalid catalogue message:", error);
          }
        };

        currentSocket.onerror = () => {
          if (fallbackSocket === currentSocket) {
            setStatus("error");
          }
        };

        currentSocket.onclose = () => {
          if (stopped || fallbackSocket !== currentSocket) return;

          fallbackSocket = null;

          if (stableTimer) {
            clearTimeout(stableTimer);
            stableTimer = null;
          }

          setStatus("reconnecting");

          const delay = Math.min(
            1000 * 2 ** reconnectAttempts,
            30_000
          );

          reconnectAttempts += 1;

          reconnectTimer = setTimeout(connectFallback, delay);
        };
      }

      connectFallback();
    }

    function handleVisibilityChange() {
      if (document.visibilityState !== "visible") return;

      if (sharedPort) {
        sharedPort.postMessage({ type: "RESYNC" });
        return;
      }

      if (fallbackSocket?.readyState === WebSocket.OPEN) {
        fallbackSocket.send(JSON.stringify({ type: "RESYNC" }));
      }
    }

    document.addEventListener(
      "visibilitychange",
      handleVisibilityChange
    );

    if (typeof SharedWorker === "function") {
      try {
        sharedWorker = new SharedWorker(
          new URL("../workers/catalogue-shared-worker.ts", import.meta.url),
          {
            type: "module",
            name: "saanko-catalogue",
          }
        );

        sharedPort = sharedWorker.port;

        sharedPort.onmessage = (event: MessageEvent<unknown>) => {
          if (!stopped) handleMessage(event.data);
        };

        sharedPort.onmessageerror = () => {
          if (!stopped) setStatus("error");
        };

        sharedPort.start();

        sharedWorker.addEventListener(
          "error",
          () => {
            if (!stopped) startFallback();
          },
          { once: true }
        );
      } catch (error) {
        console.error("SharedWorker unavailable:", error);
        startFallback();
      }
    } else {
      startFallback();
    }

    return () => {
      stopped = true;

      document.removeEventListener(
        "visibilitychange",
        handleVisibilityChange
      );

      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (stableTimer) clearTimeout(stableTimer);

      if (sharedPort) {
        try {
          sharedPort.postMessage({ type: "DISCONNECT" });
          sharedPort.close();
        } catch {}
      }

      if (fallbackSocket) {
        fallbackSocket.close(
          1000,
          "Catalogue provider unmounted."
        );
      }
    };
  }, []);

  const value = useMemo<CatalogueContextValue>(
    () => ({
      catalogue,
      meta,
      status,
      isConnected: status === "connected",
    }),
    [catalogue, meta, status]
  );

  return (
    <CatalogueContext.Provider value={value}>
      {children}
    </CatalogueContext.Provider>
  );
}
