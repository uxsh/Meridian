import { describe, expect, it } from "vitest";
import { introducesCycle, propagateRisk } from "@/lib/graph";

describe("task dependency graph", () => {
  it("rejects direct and indirect cycles", () => {
    const edges = [
      { blockerTaskId: "a", blockedTaskId: "b" },
      { blockerTaskId: "b", blockedTaskId: "c" },
    ];
    expect(introducesCycle(edges, "c", "a")).toBe(true);
    expect(introducesCycle(edges, "a", "c")).toBe(false);
    expect(introducesCycle(edges, "a", "a")).toBe(true);
  });

  it("propagates blocked risk deterministically downstream", () => {
    const result = propagateRisk(
      [
        { id: "a", status: "BLOCKED", riskState: "NORMAL", dueAt: null },
        { id: "b", status: "TODO", riskState: "NORMAL", dueAt: null },
        { id: "c", status: "TODO", riskState: "NORMAL", dueAt: null },
      ],
      [
        { blockerTaskId: "a", blockedTaskId: "b" },
        { blockerTaskId: "b", blockedTaskId: "c" },
      ],
    );
    expect(result.get("b")).toBe("BLOCKED");
    expect(result.get("c")).toBe("BLOCKED");
  });

  it("keeps downstream tasks normal when blockers are healthy", () => {
    const future = new Date(Date.now() + 86_400_000);
    const result = propagateRisk(
      [
        { id: "a", status: "IN_PROGRESS", riskState: "NORMAL", dueAt: future },
        { id: "b", status: "TODO", riskState: "NORMAL", dueAt: null },
        { id: "c", status: "TODO", riskState: "NORMAL", dueAt: null },
      ],
      [
        { blockerTaskId: "a", blockedTaskId: "b" },
        { blockerTaskId: "b", blockedTaskId: "c" },
      ],
    );
    expect(result.get("a")).toBe("NORMAL");
    expect(result.get("b")).toBe("NORMAL");
    expect(result.get("c")).toBe("NORMAL");
  });

  it("propagates at-risk and overdue states transitively without marking blocked", () => {
    const past = new Date(Date.now() - 86_400_000);
    const result = propagateRisk(
      [
        { id: "a", status: "IN_PROGRESS", riskState: "NORMAL", dueAt: past },
        { id: "b", status: "TODO", riskState: "NORMAL", dueAt: null },
        { id: "c", status: "TODO", riskState: "NORMAL", dueAt: null },
      ],
      [
        { blockerTaskId: "a", blockedTaskId: "b" },
        { blockerTaskId: "b", blockedTaskId: "c" },
      ],
    );
    expect(result.get("a")).toBe("AT_RISK");
    expect(result.get("b")).toBe("AT_RISK");
    expect(result.get("c")).toBe("AT_RISK");
  });

  it("ignores completed blockers", () => {
    const result = propagateRisk(
      [
        { id: "a", status: "DONE", riskState: "BLOCKED", dueAt: null },
        { id: "b", status: "TODO", riskState: "NORMAL", dueAt: null },
      ],
      [{ blockerTaskId: "a", blockedTaskId: "b" }],
    );
    expect(result.get("b")).toBe("NORMAL");
  });

  it("handles undefined dueAt without throwing", () => {
    const result = propagateRisk(
      [
        { id: "a", status: "TODO", riskState: "NORMAL", dueAt: undefined },
        { id: "b", status: "TODO", riskState: "NORMAL", dueAt: undefined },
      ],
      [{ blockerTaskId: "a", blockedTaskId: "b" }],
    );
    expect(result.get("a")).toBe("NORMAL");
    expect(result.get("b")).toBe("NORMAL");
  });
});
