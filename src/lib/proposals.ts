import {
  Prisma,
  ProposalStatus,
  WorkspaceRole,
} from "@prisma/client";
import {
  FallbackProvider,
  GeminiProvider,
  engineUsedToProviderType,
  estimateTokens,
  getWorkspaceAiProvider,
  proposalSchema,
  recordAiUsage,
  type GenerateProposalInput,
  type ProposalPayload,
} from "@/lib/ai/provider";
import { HttpError } from "@/lib/errors";
import { publishWorkspaceEvent } from "@/lib/events";
import { introducesCycle } from "@/lib/graph";
import { searchWorkspace } from "@/lib/ingestion";
import { prisma } from "@/lib/prisma";
import { refreshWorkspaceRisk } from "@/lib/tasks";
import { dispatchWorkspaceWebhooks } from "@/lib/webhooks";

export { proposalSchema, type ProposalPayload };

/**
 * Env-based proposal generation helper preserved for direct callers and contract tests.
 * Workspace-scoped flows use getWorkspaceAiProvider(workspaceId) inside createProposal().
 */
export async function generateProposal(input: GenerateProposalInput) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const provider = apiKey
    ? new GeminiProvider({ apiKey, model: process.env.GEMINI_MODEL })
    : new FallbackProvider();
  return provider.generateProposal(input);
}

type ApprovalTx = Prisma.TransactionClient;

async function validateWorkspaceReferences(
  tx: ApprovalTx,
  workspaceId: string,
  payload: ProposalPayload,
): Promise<void> {
  for (const citation of payload.citations) {
    const chunk = await tx.documentChunk.findFirst({
      where: {
        id: citation.chunkId,
        documentId: citation.documentId,
        document: { workspaceId },
      },
      select: { id: true },
    });
    if (!chunk) throw new HttpError(404, "Citation not found");
  }
  if (payload.type === "CREATE_TASK") {
    if (payload.projectId) {
      const project = await tx.project.findFirst({
        where: { id: payload.projectId, workspaceId },
        select: { id: true },
      });
      if (!project) throw new HttpError(404, "Project not found");
    }
    if (payload.ownerId) {
      const owner = await tx.membership.findFirst({
        where: { workspaceId, userId: payload.ownerId },
        select: { id: true },
      });
      if (!owner) throw new HttpError(404, "Workspace member not found");
    }
  }
  if (
    payload.type === "UPDATE_TASK_STATUS" ||
    payload.type === "REASSIGN_OWNER" ||
    payload.type === "FLAG_RISK"
  ) {
    const task = await tx.task.findFirst({
      where: { id: payload.taskId, workspaceId },
      select: { id: true },
    });
    if (!task) throw new HttpError(404, "Task not found");
  }
  if (payload.type === "ADD_DEPENDENCY") {
    const tasks = await tx.task.findMany({
      where: {
        workspaceId,
        id: { in: [payload.blockerTaskId, payload.blockedTaskId] },
      },
      select: { id: true },
    });
    if (tasks.length !== 2) throw new HttpError(404, "Task not found");
  }
  if (payload.type === "REASSIGN_OWNER" && payload.ownerId) {
    const owner = await tx.membership.findFirst({
      where: { workspaceId, userId: payload.ownerId },
      select: { id: true },
    });
    if (!owner) throw new HttpError(404, "Workspace member not found");
  }
}

async function applyPayload(
  tx: ApprovalTx,
  workspaceId: string,
  payload: ProposalPayload,
  actorId: string,
  requestId: string,
): Promise<unknown> {
  if (payload.type === "CREATE_TASK") {
    const task = await tx.task.create({
      data: {
        workspaceId,
        title: payload.title,
        description: payload.description,
        projectId: payload.projectId,
        ownerId: payload.ownerId,
        dueAt: payload.dueAt ? new Date(payload.dueAt) : undefined,
      },
    });
    await tx.auditEvent.create({
      data: {
        workspaceId,
        actorType: "USER",
        actorId,
        requestId,
        action: "TASK_CREATED_FROM_PROPOSAL",
        afterJson: { id: task.id, title: task.title },
      },
    });
    return task;
  }

  if (payload.type === "ADD_DEPENDENCY") {
    const edges = await tx.taskDependency.findMany({
      where: {
        blockerTask: { workspaceId },
        blockedTask: { workspaceId },
      },
      select: { blockerTaskId: true, blockedTaskId: true },
    });
    if (
      introducesCycle(edges, payload.blockerTaskId, payload.blockedTaskId)
    ) {
      throw new HttpError(409, "Dependency would create a cycle");
    }
    const dependency = await tx.taskDependency.upsert({
      where: {
        blockerTaskId_blockedTaskId: {
          blockerTaskId: payload.blockerTaskId,
          blockedTaskId: payload.blockedTaskId,
        },
      },
      create: {
        blockerTaskId: payload.blockerTaskId,
        blockedTaskId: payload.blockedTaskId,
      },
      update: {},
    });
    await refreshWorkspaceRisk(tx, workspaceId);
    return dependency;
  }

  const taskId = payload.taskId;
  const before = await tx.task.findFirst({
    where: { id: taskId, workspaceId },
  });
  if (!before) throw new HttpError(404, "Task not found");
  if (before.version !== payload.expectedVersion) {
    throw new HttpError(409, "Task has changed; reload before approving");
  }
  const data =
    payload.type === "UPDATE_TASK_STATUS"
      ? { status: payload.status }
      : payload.type === "REASSIGN_OWNER"
        ? { ownerId: payload.ownerId }
        : { riskState: payload.riskState };
  const result = await tx.task.updateMany({
    where: {
      id: taskId,
      workspaceId,
      version: payload.expectedVersion,
    },
    data: { ...data, version: { increment: 1 } },
  });
  if (result.count !== 1) {
    throw new HttpError(409, "Task has changed; reload before approving");
  }
  const after = await tx.task.findUniqueOrThrow({ where: { id: taskId } });
  if (payload.type === "UPDATE_TASK_STATUS") {
    await refreshWorkspaceRisk(tx, workspaceId);
  }
  await tx.auditEvent.create({
    data: {
      workspaceId,
      actorType: "USER",
      actorId,
      requestId,
      action: `TASK_${payload.type}`,
      beforeJson: {
        status: before.status,
        riskState: before.riskState,
        version: before.version,
      },
      afterJson: {
        status: after.status,
        riskState: after.riskState,
        version: after.version,
      },
    },
  });
  return after;
}

export async function createProposal(input: {
  workspaceId: string;
  prompt: string;
  idempotencyKey: string;
  requestId: string;
}) {
  const existing = await prisma.agentProposal.findUnique({
    where: {
      workspaceId_idempotencyKey: {
        workspaceId: input.workspaceId,
        idempotencyKey: input.idempotencyKey,
      },
    },
  });
  if (existing) return existing;
  const context = await searchWorkspace(input.workspaceId, input.prompt, 5);
  const provider = await getWorkspaceAiProvider(input.workspaceId);
  const citations = context.map(({ documentId, chunkId, quote }) => ({
    documentId,
    chunkId,
    quote,
  }));
  const generated = await provider.generateProposal({
    ...input,
    requestId: input.requestId,
    context: citations,
  });
  const usageProvider = engineUsedToProviderType(generated.engineUsed);
  if (usageProvider) {
    const contextText = citations.map((c) => c.quote).join("\n");
    const hasExactUsage = typeof generated.usage?.totalTokens === "number";
    const tokensUsed = hasExactUsage
      ? generated.usage!.totalTokens!
      : estimateTokens(input.prompt + contextText) +
        estimateTokens(JSON.stringify(generated.payload));
    await recordAiUsage({
      workspaceId: input.workspaceId,
      provider: usageProvider,
      model: generated.model,
      action: "GENERATE_PROPOSAL",
      tokensEstimate: tokensUsed,
      isEstimated: !hasExactUsage,
    });
  }
  try {
    const created = await prisma.$transaction(
      async (tx) => {
        const proposal = await tx.agentProposal.create({
          data: {
            workspaceId: input.workspaceId,
            idempotencyKey: input.idempotencyKey,
            payload: generated.payload as Prisma.InputJsonValue,
            engineUsed: generated.engineUsed,
            model: generated.model,
            latencyMs: generated.latencyMs,
          },
        });
        const audit = await tx.auditEvent.create({
          data: {
            workspaceId: input.workspaceId,
            actorType: "AGENT",
            proposalId: proposal.id,
            requestId: input.requestId,
            action: "AGENT_PROPOSAL_CREATED",
            afterJson: {
              idempotencyKey: proposal.idempotencyKey,
              engineUsed: proposal.engineUsed,
              model: proposal.model,
            },
          },
        });
        return { proposal, audit };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    await publishWorkspaceEvent(input.workspaceId, {
      id: created.audit.id,
      action: "PROPOSAL_CREATED",
      createdAt: created.audit.createdAt.toISOString(),
    });
    void dispatchWorkspaceWebhooks(input.workspaceId, "PROPOSAL_CREATED", {
      proposalId: created.proposal.id,
      type: generated.payload.type,
    });
    return created.proposal;
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return prisma.agentProposal.findUniqueOrThrow({
        where: {
          workspaceId_idempotencyKey: {
            workspaceId: input.workspaceId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
    }
    throw error;
  }
}

export async function approveProposal(input: {
  workspaceId: string;
  proposalId: string;
  actorId: string;
  requestId: string;
  editedPayload?: unknown;
  role: WorkspaceRole;
}) {
  if (input.role === WorkspaceRole.VIEWER) {
    throw new HttpError(403, "Viewers cannot approve proposals");
  }
  const outcome = await prisma.$transaction(
    async (tx) => {
      const proposal = await tx.agentProposal.findFirst({
        where: { id: input.proposalId, workspaceId: input.workspaceId },
      });
      if (!proposal) throw new HttpError(404, "Proposal not found");
      if (proposal.status !== ProposalStatus.PENDING) {
        return { proposal, duplicate: true as const };
      }
      const payload = proposalSchema.parse(
        input.editedPayload ?? proposal.payload,
      );
      await validateWorkspaceReferences(tx, input.workspaceId, payload);
      const applied = await applyPayload(
        tx,
        input.workspaceId,
        payload,
        input.actorId,
        input.requestId,
      );
      const nextStatus =
        input.editedPayload === undefined
          ? ProposalStatus.APPROVED
          : ProposalStatus.EDITED_AND_APPROVED;
      const update = await tx.agentProposal.updateMany({
        where: {
          id: proposal.id,
          workspaceId: input.workspaceId,
          status: ProposalStatus.PENDING,
        },
        data: {
          payload: payload as Prisma.InputJsonValue,
          status: nextStatus,
          decidedAt: new Date(),
        },
      });
      if (update.count !== 1) {
        throw new HttpError(409, "Proposal was already decided");
      }
      const audit = await tx.auditEvent.create({
        data: {
          workspaceId: input.workspaceId,
          actorType: "USER",
          actorId: input.actorId,
          proposalId: proposal.id,
          requestId: input.requestId,
          action: nextStatus,
          beforeJson: {
            status: proposal.status,
            payload: proposal.payload as Prisma.InputJsonValue,
          },
          afterJson: {
            status: nextStatus,
            payload: payload as Prisma.InputJsonValue,
            applied: JSON.parse(JSON.stringify(applied)) as Prisma.InputJsonValue,
          },
        },
      });
      return {
        proposal: { ...proposal, status: nextStatus, payload },
        duplicate: false as const,
        audit,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  if (!outcome.duplicate && outcome.audit) {
    await publishWorkspaceEvent(input.workspaceId, {
      id: outcome.audit.id,
      action: "PROPOSAL_DECIDED",
      createdAt: outcome.audit.createdAt.toISOString(),
    });
    void dispatchWorkspaceWebhooks(input.workspaceId, "PROPOSAL_DECIDED", {
      proposalId: outcome.proposal.id,
      status: outcome.proposal.status,
    });
    return { proposal: outcome.proposal, duplicate: false };
  }
  return { proposal: outcome.proposal, duplicate: outcome.duplicate };
}

export async function rejectProposal(input: {
  workspaceId: string;
  proposalId: string;
  actorId: string;
  requestId: string;
  role: WorkspaceRole;
  reason?: string;
}) {
  if (input.role === WorkspaceRole.VIEWER) {
    throw new HttpError(403, "Viewers cannot reject proposals");
  }
  const cleanReason = input.reason?.trim() || undefined;
  const outcome = await prisma.$transaction(
    async (tx) => {
      const proposal = await tx.agentProposal.findFirst({
        where: { id: input.proposalId, workspaceId: input.workspaceId },
      });
      if (!proposal) throw new HttpError(404, "Proposal not found");
      if (proposal.status !== ProposalStatus.PENDING) {
        return { proposal, duplicate: true as const };
      }
      const decidedAt = new Date();
      const update = await tx.agentProposal.updateMany({
        where: {
          id: proposal.id,
          workspaceId: input.workspaceId,
          status: ProposalStatus.PENDING,
        },
        data: { status: ProposalStatus.REJECTED, decidedAt },
      });
      if (update.count !== 1) {
        throw new HttpError(409, "Proposal was already decided");
      }
      const audit = await tx.auditEvent.create({
        data: {
          workspaceId: input.workspaceId,
          actorType: "USER",
          actorId: input.actorId,
          proposalId: proposal.id,
          requestId: input.requestId,
          action: "PROPOSAL_REJECTED",
          beforeJson: { status: proposal.status },
          afterJson: {
            status: ProposalStatus.REJECTED,
            ...(cleanReason ? { reason: cleanReason } : {}),
          },
        },
      });
      return {
        proposal: { ...proposal, status: ProposalStatus.REJECTED, decidedAt },
        duplicate: false as const,
        audit,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  if (!outcome.duplicate && outcome.audit) {
    await publishWorkspaceEvent(input.workspaceId, {
      id: outcome.audit.id,
      action: "PROPOSAL_DECIDED",
      createdAt: outcome.audit.createdAt.toISOString(),
    });
    void dispatchWorkspaceWebhooks(input.workspaceId, "PROPOSAL_DECIDED", {
      proposalId: outcome.proposal.id,
      status: outcome.proposal.status,
    });
    return { proposal: outcome.proposal, duplicate: false };
  }
  return { proposal: outcome.proposal, duplicate: outcome.duplicate };
}
