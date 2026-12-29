"use client";

export type RealtimeTransportMode = "ws" | "sse";

export type RealtimeHandlers = {
  onStatus?: (status: "connecting" | "live" | "offline", mode: RealtimeTransportMode) => void;
  onEvent?: (eventName: string, data: unknown) => void;
};

export type RealtimeConnection = {
  mode: () => RealtimeTransportMode;
  sendPresenceLease: (payload: {
    channelId?: string;
    documentId?: string;
    cursorPos?: number;
  }) => Promise<void>;
  close: () => void;
};

/**
 * Dual-path workspace realtime transport:
 * - Always supports first-class SSE (/api/w/[slug]/events) + HTTP delta/presence leases.
 * - Optionally upgrades to /ws when NEXT_PUBLIC_REALTIME_WS_ENABLED=true and the host supports upgrades,
 *   automatically falling back to SSE + HTTP without dropping updates if WebSocket fails.
 */
export function connectWorkspaceRealtime(
  slug: string,
  handlers: RealtimeHandlers,
): RealtimeConnection {
  let closed = false;
  let activeMode: RealtimeTransportMode = "sse";
  let source: EventSource | null = null;
  let socket: WebSocket | null = null;

  const startSse = () => {
    if (closed || typeof EventSource === "undefined") return;
    if (source) {
      source.close();
      source = null;
    }
    activeMode = "sse";
    handlers.onStatus?.("connecting", "sse");
    const sse = new EventSource(`/api/w/${slug}/events`);
    source = sse;

    sse.onopen = () => handlers.onStatus?.("live", "sse");
    sse.onerror = () => handlers.onStatus?.("offline", "sse");

    const eventNames = [
      "message",
      "message_updated",
      "message_deleted",
      "reaction_updated",
      "pin_updated",
      "typing",
      "reminder",
      "channel_updated",
      "document_crdt_updated",
      "document_scan_updated",
      "audit",
    ];
    for (const eventName of eventNames) {
      sse.addEventListener(eventName, (ev) => {
        try {
          const parsed: unknown = JSON.parse((ev as MessageEvent<string>).data);
          handlers.onEvent?.(eventName, parsed);
        } catch {
          // Ignore malformed JSON frame
        }
      });
    }
  };

  const wsOptIn = process.env.NEXT_PUBLIC_REALTIME_WS_ENABLED === "true";
  if (
    wsOptIn &&
    typeof window !== "undefined" &&
    typeof WebSocket !== "undefined"
  ) {
    try {
      const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${wsProto}//${window.location.host}/ws?workspace=${encodeURIComponent(slug)}`;
      const ws = new WebSocket(wsUrl);
      socket = ws;
      activeMode = "ws";
      handlers.onStatus?.("connecting", "ws");

      let opened = false;
      ws.onopen = () => {
        opened = true;
        activeMode = "ws";
        handlers.onStatus?.("live", "ws");
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { event?: string; data?: unknown };
          if (msg.event) {
            handlers.onEvent?.(msg.event, msg.data);
          }
        } catch {
          // Ignore invalid frame
        }
      };
      ws.onerror = () => {
        if (!opened && !closed) {
          socket = null;
          startSse();
        }
      };
      ws.onclose = () => {
        if (!closed) {
          socket = null;
          startSse();
        }
      };
    } catch {
      startSse();
    }
  } else {
    startSse();
  }

  return {
    mode: () => activeMode,
    async sendPresenceLease(payload) {
      if (closed) return;
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "presence_lease", ...payload }));
        return;
      }
      await fetch(`/api/w/${slug}/presence`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }).catch(() => undefined);
    },
    close() {
      closed = true;
      source?.close();
      source = null;
      if (socket && socket.readyState <= WebSocket.OPEN) {
        socket.close();
      }
      socket = null;
    },
  };
}
