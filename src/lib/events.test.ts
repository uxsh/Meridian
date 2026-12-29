import { afterEach, describe, expect, it, vi } from "vitest";
import {
  publishWorkspaceEvent,
  subscribeWorkspaceEvents,
  type WorkspaceEventPayload,
} from "@/lib/events";
import {
  listDocumentPresence,
  listOnlineUserIds,
  touchPresence,
} from "@/lib/presence";

describe("workspace event bus & lease presence", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("delivers message, CRDT, and scan events to matching workspace subscribers", async () => {
    vi.stubEnv("REDIS_URL", "");
    const receivedA: WorkspaceEventPayload[] = [];
    const receivedB: WorkspaceEventPayload[] = [];

    const unsubA = subscribeWorkspaceEvents("ws-a", (event) => receivedA.push(event));
    const unsubB = subscribeWorkspaceEvents("ws-b", (event) => receivedB.push(event));

    await publishWorkspaceEvent("ws-a", {
      id: "evt-1",
      action: "MESSAGE_CREATED",
      createdAt: "2026-12-26T00:00:00.000Z",
    });

    await publishWorkspaceEvent("ws-a", {
      id: "evt-crdt",
      action: "DOCUMENT_CRDT_UPDATED",
      createdAt: "2026-12-26T00:00:00.500Z",
      documentUpdate: {
        documentId: "doc-1",
        docVersion: 3,
        updateBase64: "AQID",
        content: "Updated content",
        actorId: "usr-1",
      },
    });

    expect(receivedA).toHaveLength(2);
    expect(receivedA[0]?.id).toBe("evt-1");
    expect(receivedA[1]?.documentUpdate?.docVersion).toBe(3);
    expect(receivedB).toHaveLength(0);

    unsubA();
    unsubB();

    await publishWorkspaceEvent("ws-a", {
      id: "evt-2",
      action: "CHANNEL_CREATED",
      createdAt: "2026-12-26T00:00:01.000Z",
    });
    expect(receivedA).toHaveLength(2);
  });

  it("tracks online presence leases and document cursors per workspace", async () => {
    vi.stubEnv("REDIS_URL", "");
    await touchPresence("ws-lease", "usr-alice", {
      documentId: "doc-9",
      cursorPos: 42,
      displayName: "Alice",
    });

    const online = await listOnlineUserIds("ws-lease");
    expect(online).toContain("usr-alice");

    const docCursors = await listDocumentPresence("ws-lease", "doc-9");
    expect(docCursors).toHaveLength(1);
    expect(docCursors[0]).toMatchObject({
      userId: "usr-alice",
      displayName: "Alice",
      cursorPos: 42,
    });
  });
});
