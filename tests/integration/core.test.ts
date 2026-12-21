import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import type { TaskStatus } from "@prisma/client";

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("PostgreSQL tenant and transaction integration", () => {
  let prisma: PrismaClient;
  let workspaceId = "";
  let userId = "";
  let otherWorkspaceId = "";
  let taskA = "";
  let taskB = "";
  let proposalId = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl;
    const prismaModule = await import("@/lib/prisma");
    prisma = prismaModule.prisma;
    const workspace = await prisma.workspace.create({
      data: { name: "Integration Meridian", slug: `integration-${crypto.randomUUID()}` },
    });
    const otherWorkspace = await prisma.workspace.create({
      data: { name: "Other workspace", slug: `other-${crypto.randomUUID()}` },
    });
    const user = await prisma.user.create({
      data: {
        email: `${crypto.randomUUID()}@test.meridian`,
        displayName: "Integration User",
        passwordHash: "unused-test-hash",
      },
    });
    workspaceId = workspace.id;
    otherWorkspaceId = otherWorkspace.id;
    userId = user.id;
    await prisma.membership.create({
      data: { workspaceId, userId, role: "ADMIN" },
    });
    const first = await prisma.task.create({
      data: { workspaceId, title: "Integration task A" },
    });
    const second = await prisma.task.create({
      data: { workspaceId, title: "Integration task B" },
    });
    taskA = first.id;
    taskB = second.id;
    const proposal = await prisma.agentProposal.create({
      data: {
        workspaceId,
        idempotencyKey: "integration-proposal-001",
        payload: {
          type: "CREATE_TASK",
          title: "Integration approved task",
          description: "",
          citations: [],
          rationale: "Approved in an integration test.",
          idempotencyKey: "integration-proposal-001",
        },
        engineUsed: "FALLBACK",
        model: "integration-test",
        latencyMs: 0,
      },
    });
    proposalId = proposal.id;
  });

  afterAll(async () => {
    if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } });
    if (otherWorkspaceId) {
      await prisma.workspace.delete({ where: { id: otherWorkspaceId } });
    }
    if (userId) await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it("hides cross-tenant task IDs as not found", async () => {
    const { updateTaskStatus } = await import("@/lib/tasks");
    await expect(
      updateTaskStatus({
        workspaceId: otherWorkspaceId,
        taskId: taskA,
        status: "IN_PROGRESS" satisfies TaskStatus,
        expectedVersion: 1,
        actorId: userId,
        requestId: "integration-cross-tenant",
        role: "ADMIN",
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("rejects a dependency cycle inside the graph transaction", async () => {
    const { addDependency } = await import("@/lib/tasks");
    await addDependency({
      workspaceId,
      blockerTaskId: taskA,
      blockedTaskId: taskB,
      actorId: userId,
      requestId: "integration-edge-1",
      role: "ADMIN",
    });
    await expect(
      addDependency({
        workspaceId,
        blockerTaskId: taskB,
        blockedTaskId: taskA,
        actorId: userId,
        requestId: "integration-edge-2",
        role: "ADMIN",
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("rejects stale task versions", async () => {
    const { updateTaskStatus } = await import("@/lib/tasks");
    const updated = await updateTaskStatus({
      workspaceId,
      taskId: taskA,
      status: "IN_PROGRESS",
      expectedVersion: 1,
      actorId: userId,
      requestId: "integration-version-1",
      role: "ADMIN",
    });
    expect(updated.version).toBe(2);
    await expect(
      updateTaskStatus({
        workspaceId,
        taskId: taskA,
        status: "DONE",
        expectedVersion: 1,
        actorId: userId,
        requestId: "integration-version-2",
        role: "ADMIN",
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("approves an edited proposal once and treats retries as idempotent", async () => {
    const { approveProposal } = await import("@/lib/proposals");
    const editedPayload = {
      type: "CREATE_TASK",
      title: "Edited integration task",
      description: "",
      citations: [],
      rationale: "Edited after review.",
      idempotencyKey: "integration-proposal-001",
    };
    const first = await approveProposal({
      workspaceId,
      proposalId,
      actorId: userId,
      requestId: "integration-approve",
      role: "ADMIN",
      editedPayload,
    });
    expect(first.duplicate).toBe(false);
    expect(first.proposal.status).toBe("EDITED_AND_APPROVED");
    const retry = await approveProposal({
      workspaceId,
      proposalId,
      actorId: userId,
      requestId: "integration-approve-retry",
      role: "ADMIN",
      editedPayload,
    });
    expect(retry.duplicate).toBe(true);
    expect(
      await prisma.task.count({ where: { workspaceId, title: editedPayload.title } }),
    ).toBe(1);
  });
});
