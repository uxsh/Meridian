import { afterEach, describe, expect, it, vi } from "vitest";
import {
  publishWorkspaceEvent,
  subscribeWorkspaceEvents,
  type WorkspaceEventPayload,
} from "@/lib/events";

describe("workspace event bus", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("delivers events to matching workspace subscribers and stops after unsubscribe", async () => {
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

    expect(receivedA).toHaveLength(1);
    expect(receivedA[0]?.id).toBe("evt-1");
    expect(receivedB).toHaveLength(0);

    unsubA();
    unsubB();

    await publishWorkspaceEvent("ws-a", {
      id: "evt-2",
      action: "CHANNEL_CREATED",
      createdAt: "2026-12-26T00:00:01.000Z",
    });
    expect(receivedA).toHaveLength(1);
  });
});
