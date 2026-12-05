type ConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "error"
  | "disconnected";

interface CatalogueMeta {
  updatedAt: string;
  stale: boolean;
}

interface SnapshotMessage {
  type: "snapshot";
  catalogue: unknown;
  meta: CatalogueMeta;
}

interface ClientMessage {
  type: "RESYNC" | "DISCONNECT";
}

interface WorkerConnectEvent extends Event {
  ports: MessagePort[];
}

interface SharedWorkerScope {
  onconnect: ((event: WorkerConnectEvent) => void) | null;
}

const scope = self as unknown as SharedWorkerScope;

const ports = new Set<MessagePort>();

let socket: WebSocket | null = null;
let status: ConnectionStatus = "connecting";
let cachedSnapshot: SnapshotMessage | null = null;

let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let stableTimer: ReturnType<typeof setTimeout> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

let reconnectAttempts = 0;
let lastResyncAt = 0;

const IDLE_CLOSE_DELAY_MS = 1500;
const RESYNC_THROTTLE_MS = 2000;

function broadcast(message: unknown) {
  for (const port of ports) {
    try {
      port.postMessage(message);
    } catch {
      ports.delete(port);
    }
  }
}

function broadcastStatus(nextStatus: ConnectionStatus) {
  status = nextStatus;

  broadcast({
    type: "status",
    status,
  });
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function clearStableTimer() {
  if (stableTimer) {
    clearTimeout(stableTimer);
    stableTimer = null;
  }
}

function clearIdleTimer() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function scheduleReconnect() {
  if (ports.size === 0 || reconnectTimer) return;

  broadcastStatus("reconnecting");

  const delay = Math.min(
    1000 * 2 ** reconnectAttempts,
    30_000
  );

  reconnectAttempts += 1;

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delay);
}

function connect() {
  if (ports.size === 0 || socket || reconnectTimer) return;

  broadcastStatus(
    reconnectAttempts === 0 ? "connecting" : "reconnecting"
  );

  const protocol =
    self.location.protocol === "https:" ? "wss:" : "ws:";

  const clientId =
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const url =
    `${protocol}//${self.location.host}` +
    `/api/catalogue/live?clientId=${encodeURIComponent(clientId)}`;

  let currentSocket: WebSocket;

  try {
    currentSocket = new WebSocket(url);
  } catch (error) {
    console.error("Could not create catalogue WebSocket:", error);
    scheduleReconnect();
    return;
  }

  socket = currentSocket;

  currentSocket.onopen = () => {
    if (socket !== currentSocket) return;

    broadcastStatus("connected");

    clearStableTimer();

    stableTimer = setTimeout(() => {
      reconnectAttempts = 0;
    }, 30_000);
  };

  currentSocket.onmessage = (event: MessageEvent<string>) => {
    if (socket !== currentSocket) return;

    try {
      const message = JSON.parse(event.data) as
        | SnapshotMessage
        | { type: "status"; status: string };

      if (message.type === "snapshot") {
        cachedSnapshot = message;
        broadcast(message);
      }
    } catch (error) {
      console.error("Invalid catalogue message:", error);
    }
  };

  currentSocket.onerror = () => {
    if (socket !== currentSocket) return;

    broadcastStatus("error");
  };

  currentSocket.onclose = () => {
    if (socket !== currentSocket) return;

    socket = null;
    clearStableTimer();

    if (ports.size === 0) {
      broadcastStatus("disconnected");
      return;
    }

    scheduleReconnect();
  };
}

function requestResync() {
  const now = Date.now();

  if (now - lastResyncAt < RESYNC_THROTTLE_MS) return;

  if (socket?.readyState !== WebSocket.OPEN) return;

  lastResyncAt = now;

  try {
    socket.send(JSON.stringify({ type: "RESYNC" }));
  } catch (error) {
    console.error("Catalogue RESYNC failed:", error);
  }
}

function removePort(port: MessagePort) {
  ports.delete(port);

  try {
    port.close();
  } catch {}

  if (ports.size !== 0) return;

  clearIdleTimer();

  // A short grace period avoids unnecessary disconnect/reconnect
  // cycles during React development remounts.
  idleTimer = setTimeout(() => {
    idleTimer = null;

    if (ports.size !== 0) return;

    clearReconnectTimer();
    clearStableTimer();

    if (socket) {
      const currentSocket = socket;
      socket = null;

      try {
        currentSocket.close(1000, "No catalogue tabs remain.");
      } catch {}
    }

    broadcastStatus("disconnected");
  }, IDLE_CLOSE_DELAY_MS);
}

scope.onconnect = (event: WorkerConnectEvent) => {
  const port = event.ports[0];

  if (!port) return;

  clearIdleTimer();

  ports.add(port);

  port.onmessage = (messageEvent: MessageEvent<ClientMessage>) => {
    const message = messageEvent.data;

    if (message?.type === "RESYNC") {
      requestResync();
      return;
    }

    if (message?.type === "DISCONNECT") {
      removePort(port);
    }
  };

  port.onmessageerror = () => {
    removePort(port);
  };

  port.addEventListener("close", () => {
    removePort(port);
  });

  port.start();

  port.postMessage({
    type: "status",
    status,
  });

  if (cachedSnapshot) {
    port.postMessage(cachedSnapshot);
  }

  if (!socket && !reconnectTimer) {
    connect();
  }
};

export {};
