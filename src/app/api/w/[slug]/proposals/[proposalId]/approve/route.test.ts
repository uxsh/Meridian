import { WorkspaceRole } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  approveProposal,
  buildProposalDryRunDiff,
  createProposal,
  proposalSchema,
  rejectProposal,
} from "@/lib/proposals";

describe("proposal contracts and multi-step execution", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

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

  it("builds structured dry-run diffs and executes per-step approval/skip for MULTI_STEP_PLAN", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("GEMINI_API_KEY", "");

    const proposal = await createProposal({
      workspaceId: "ws-meridian",
      prompt: "Coordinate Q4 database cutover and publish status section",
      idempotencyKey: "multi-step-test-001",
      requestId: "req-ms-1",
      userId: "user-alex",
      multiStep: true,
    });

    const parsed = proposalSchema.parse(proposal.payload);
    expect(parsed.type).toBe("MULTI_STEP_PLAN");

    const diff = buildProposalDryRunDiff(parsed);
    expect(diff.length).toBe(2);
    expect(diff[0]?.actionType).toBe("CREATE_TASK");
    expect(diff[1]?.actionType).toBe("DRAFT_DOCUMENT_SECTION");

    // Step 1 approved individually -> proposal remains PENDING
    const stepOneOutcome = await approveProposal({
      workspaceId: "ws-meridian",
      proposalId: proposal.id,
      actorId: "user-alex",
      requestId: "req-ms-step-1",
      role: WorkspaceRole.ADMIN,
      stepAction: { stepId: "step-1", decision: "APPROVED" },
    });
    expect(stepOneOutcome.proposal.status).toBe("PENDING");

    // Step 2 skipped -> proposal transitions to EDITED_AND_APPROVED cleanly
    const stepTwoOutcome = await rejectProposal({
      workspaceId: "ws-meridian",
      proposalId: proposal.id,
      actorId: "user-alex",
      requestId: "req-ms-step-2",
      role: WorkspaceRole.ADMIN,
      stepId: "step-2",
    });
    expect(stepTwoOutcome.proposal.status).toBe("EDITED_AND_APPROVED");

    const finalPayload = proposalSchema.parse(stepTwoOutcome.proposal.payload);
    expect(finalPayload.type).toBe("MULTI_STEP_PLAN");
    if (finalPayload.type === "MULTI_STEP_PLAN") {
      expect(finalPayload.steps[0]?.status).toBe("APPROVED");
      expect(finalPayload.steps[1]?.status).toBe("REJECTED");
    }

    const createdTasks = await prisma.task.findMany({
      where: { workspaceId: "ws-meridian" },
    });
    expect(
      createdTasks.some((t) => t.title.includes("Coordinate Q4 database cutover")),
    ).toBe(true);
  });

  it("materializes DRAFT_DOCUMENT_SECTION when approved inside MULTI_STEP_PLAN", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("GEMINI_API_KEY", "");

    const proposal = await createProposal({
      workspaceId: "ws-meridian",
      prompt: "Publish readiness checklist status doc",
      idempotencyKey: "multi-step-test-002",
      requestId: "req-ms-2",
      userId: "user-alex",
      multiStep: true,
    });

    const approved = await approveProposal({
      workspaceId: "ws-meridian",
      proposalId: proposal.id,
      actorId: "user-alex",
      requestId: "req-ms-2-all",
      role: WorkspaceRole.ADMIN,
    });

    expect(approved.proposal.status).toBe("APPROVED");
    const docs = await prisma.workspaceDocument.findMany({
      where: { workspaceId: "ws-meridian" },
    });
    expect(
      docs.some((d) => d.title.includes("Publish readiness checklist")),
    ).toBe(true);
  });
});
