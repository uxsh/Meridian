import { describe, expect, it } from "vitest";
import { proposalSchema } from "@/lib/proposals";

describe("proposal contracts", () => {
  it("rejects extra keys and incomplete action payloads", () => {
    const result = proposalSchema.safeParse({
      type: "CREATE_TASK",
      title: "Ship release",
      citations: [],
      rationale: "Launch brief calls for this",
      idempotencyKey: "launch-task-0001",
      unexpected: true,
    });
    expect(result.success).toBe(false);
  });
});
