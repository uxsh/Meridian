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
});
