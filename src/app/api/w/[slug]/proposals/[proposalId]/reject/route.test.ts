import { ProposalStatus, WorkspaceRole } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { rejectProposal } from "@/lib/proposals";

describe("rejectProposal", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects Viewers with 403", async () => {
    await expect(
      rejectProposal({
        workspaceId: "ws-1",
        proposalId: "prop-1",
        actorId: "viewer-1",
        requestId: "req-1",
        role: WorkspaceRole.VIEWER,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("atomically transitions PENDING -> REJECTED and logs PROPOSAL_REJECTED", async () => {
    const pendingProposal = {
      id: "prop-1",
      workspaceId: "ws-1",
      status: ProposalStatus.PENDING,
      payload: {},
      engineUsed: "FALLBACK" as const,
      model: "deterministic-v1",
      latencyMs: 0,
      idempotencyKey: "idem-1",
      createdAt: new Date(),
      decidedAt: null,
    };

    const auditCreate = vi.fn().mockResolvedValue({
      id: "audit-1",
      createdAt: new Date("2026-12-26T10:00:00.000Z"),
    });
    const tx = {
      agentProposal: {
        findFirst: vi.fn().mockResolvedValue(pendingProposal),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      auditEvent: {
        create: auditCreate,
      },
    };
    vi.spyOn(prisma, "$transaction").mockImplementation(
      (async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)) as unknown as typeof prisma.$transaction,
    );

    const result = await rejectProposal({
      workspaceId: "ws-1",
      proposalId: "prop-1",
      actorId: "member-1",
      requestId: "req-2",
      role: WorkspaceRole.MEMBER,
      reason: "Already tracked elsewhere",
    });

    expect(result.duplicate).toBe(false);
    expect(result.proposal.status).toBe(ProposalStatus.REJECTED);
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "PROPOSAL_REJECTED",
          afterJson: {
            status: ProposalStatus.REJECTED,
            reason: "Already tracked elsewhere",
          },
        }),
      }),
    );
  });

  it("treats already-decided proposals as duplicate without mutating", async () => {
    const tx = {
      agentProposal: {
        findFirst: vi.fn().mockResolvedValue({
          id: "prop-2",
          workspaceId: "ws-1",
          status: ProposalStatus.REJECTED,
          payload: {},
          engineUsed: "FALLBACK" as const,
          model: "deterministic-v1",
          latencyMs: 0,
          idempotencyKey: "idem-2",
          createdAt: new Date(),
          decidedAt: new Date(),
        }),
        updateMany: vi.fn(),
      },
      auditEvent: {
        create: vi.fn(),
      },
    };
    vi.spyOn(prisma, "$transaction").mockImplementation(
      (async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)) as unknown as typeof prisma.$transaction,
    );

    const result = await rejectProposal({
      workspaceId: "ws-1",
      proposalId: "prop-2",
      actorId: "admin-1",
      requestId: "req-3",
      role: WorkspaceRole.ADMIN,
    });

    expect(result.duplicate).toBe(true);
    expect(tx.agentProposal.updateMany).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });
});
