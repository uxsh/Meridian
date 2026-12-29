import { createHash } from "node:crypto";
import {
  DocumentKind,
  Prisma,
  ProposalStatus,
  WorkspaceRole,
} from "@prisma/client";
import {
  FallbackProvider,
  GeminiProvider,
  checkWorkspaceAiBudget,
  engineUsedToProviderType,
  estimateTokens,
  getWorkspaceAiProvider,
  proposalSchema,
  recordAiUsage,
  type GenerateProposalInput,
  type ProposalPayload,
} from "@/lib/ai/provider";
import type { PlanStepAction } from "@/lib/ai/types";
import { accessibleChannelsWhere } from "@/lib/channel-access";
import { HttpError } from "@/lib/errors";
import { publishWorkspaceEvent } from "@/lib/events";
import { introducesCycle } from "@/lib/graph";
import {
  chunkDocumentWithMetadata,
  hashDocumentContent,
  searchWorkspaceHybrid,
} from "@/lib/ingestion";
import { prisma } from "@/lib/prisma";
import { refreshWorkspaceRisk } from "@/lib/tasks";
import { dispatchWorkspaceWebhooks } from "@/lib/webhooks";

export { proposalSchema, type ProposalPayload };

export type DryRunStepDiff = {
  stepId: string;
  actionType: string;
  title: string;
  status: string;
  fields: Array<{ key: string; value: string }>;
};

export function buildProposalDryRunDiff(payload: ProposalPayload): DryRunStepDiff[] {
  if (payload.type === "MULTI_STEP_PLAN") {
    return payload.steps.map((step) => {
      const fields: Array<{ key: string; value: string }> = [];
      if (step.type === "CREATE_TASK") {
        if (step.description) fields.push({ key: "Description", value: step.description });
        if (step.ownerId) fields.push({ key: "Owner ID", value: step.ownerId });
        if (step.dueAt) fields.push({ key: "Due at", value: step.dueAt });
      } else if (step.type === "UPDATE_TASK_STATUS") {
        fields.push({ key: "Task ID", value: step.taskId });
        fields.push({ key: "Next status", value: step.statusValue.replaceAll("_", " ") });
        fields.push({ key: "Expected version", value: String(step.expectedVersion) });
      } else if (step.type === "ADD_DEPENDENCY") {
        fields.push({ key: "Blocker ID", value: step.blockerTaskId });
        fields.push({ key: "Blocked ID", value: step.blockedTaskId });
      } else if (step.type === "REASSIGN_OWNER") {
        fields.push({ key: "Task ID", value: step.taskId });
        fields.push({ key: "Owner ID", value: step.ownerId ?? "Unassigned" });
        fields.push({ key: "Expected version", value: String(step.expectedVersion) });
      } else if (step.type === "FLAG_RISK") {
        fields.push({ key: "Task ID", value: step.taskId });
        fields.push({ key: "Risk state", value: step.riskState.replaceAll("_", " ") });
        fields.push({ key: "Expected version", value: String(step.expectedVersion) });
      } else if (step.type === "DRAFT_DOCUMENT_SECTION") {
        fields.push({ key: "Document", value: step.title });
        fields.push({ key: "Section", value: step.sectionTitle });
        fields.push({ key: "Preview", value: step.content.slice(0, 220) });
      }

      return {
        stepId: step.id,
        actionType: step.type,
        title:
          "title" in step && step.title
            ? step.title
            : step.type.replaceAll("_", " "),
        status: step.status,
        fields,
      };
    });
  }

  const fields: Array<{ key: string; value: string }> = [];
  if (payload.type === "CREATE_TASK") {
    if (payload.description) fields.push({ key: "Details", value: payload.description });
    if (payload.ownerId) fields.push({ key: "Owner", value: payload.ownerId });
    if (payload.dueAt) fields.push({ key: "Due", value: payload.dueAt });
  } else if (payload.type === "UPDATE_TASK_STATUS") {
    fields.push({ key: "Task", value: payload.taskId });
    fields.push({ key: "New status", value: payload.status.replaceAll("_", " ") });
  } else if (payload.type === "ADD_DEPENDENCY") {
    fields.push({ key: "Waits on", value: payload.blockerTaskId });
    fields.push({ key: "Blocked task", value: payload.blockedTaskId });
  } else if (payload.type === "REASSIGN_OWNER") {
    fields.push({ key: "Task", value: payload.taskId });
    fields.push({ key: "New owner", value: payload.ownerId ?? "Unassigned" });
  } else if (payload.type === "FLAG_RISK") {
    fields.push({ key: "Task", value: payload.taskId });
    fields.push({ key: "Status", value: payload.riskState.replaceAll("_", " ") });
  }

  return [
    {
      stepId: "single",
      actionType: payload.type,
      title: "title" in payload && payload.title ? payload.title : payload.type.replaceAll("_", " "),
      status: "PENDING",
      fields,
    },
  ];
}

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

async function validateSingleStepReferences(
  tx: ApprovalTx,
  workspaceId: string,
  step: PlanStepAction,
): Promise<void> {
  if (step.type === "CREATE_TASK") {
    if (step.projectId) {
      const project = await tx.project.findFirst({
        where: { id: step.projectId, workspaceId },
        select: { id: true },
      });
      if (!project) throw new HttpError(404, "Project not found");
    }
    if (step.ownerId) {
      const owner = await tx.membership.findFirst({
        where: { workspaceId, userId: step.ownerId },
        select: { id: true },
      });
      if (!owner) throw new HttpError(404, "Workspace member not found");
    }
    return;
  }

  if (
    step.type === "UPDATE_TASK_STATUS" ||
    step.type === "REASSIGN_OWNER" ||
    step.type === "FLAG_RISK"
  ) {
    const task = await tx.task.findFirst({
      where: { id: step.taskId, workspaceId },
      select: { id: true },
    });
    if (!task) throw new HttpError(404, "Task not found");
    if (step.type === "REASSIGN_OWNER" && step.ownerId) {
      const owner = await tx.membership.findFirst({
        where: { workspaceId, userId: step.ownerId },
        select: { id: true },
      });
      if (!owner) throw new HttpError(404, "Workspace member not found");
    }
    return;
  }

  if (step.type === "ADD_DEPENDENCY") {
    const tasks = await tx.task.findMany({
      where: {
        workspaceId,
        id: { in: [step.blockerTaskId, step.blockedTaskId] },
      },
      select: { id: true },
    });
    if (tasks.length !== 2) throw new HttpError(404, "Task not found");
    return;
  }

  if (step.type === "DRAFT_DOCUMENT_SECTION" && step.documentId) {
    const doc = await tx.workspaceDocument.findFirst({
      where: { id: step.documentId, workspaceId },
      select: { id: true },
    });
    if (!doc) throw new HttpError(404, "Document not found");
  }
}

async function validateWorkspaceReferences(
  tx: ApprovalTx,
  workspaceId: string,
  payload: ProposalPayload,
  targetStepIds?: Set<string>,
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

  if (payload.type === "MULTI_STEP_PLAN") {
    for (const step of payload.steps) {
      if (targetStepIds && !targetStepIds.has(step.id)) continue;
      if (step.status === "REJECTED") continue;
      await validateSingleStepReferences(tx, workspaceId, step);
    }
    return;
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

async function applyPlanStep(
  tx: ApprovalTx,
  workspaceId: string,
  step: PlanStepAction,
  actorId: string,
  requestId: string,
): Promise<unknown> {
  if (step.type === "CREATE_TASK") {
    const task = await tx.task.create({
      data: {
        workspaceId,
        title: step.title,
        description: step.description,
        projectId: step.projectId,
        ownerId: step.ownerId,
        dueAt: step.dueAt ? new Date(step.dueAt) : undefined,
      },
    });
    await tx.auditEvent.create({
      data: {
        workspaceId,
        actorType: "USER",
        actorId,
        requestId,
        action: "TASK_CREATED_FROM_PROPOSAL",
        afterJson: { id: task.id, title: task.title, stepId: step.id },
      },
    });
    return task;
  }

  if (step.type === "ADD_DEPENDENCY") {
    const edges = await tx.taskDependency.findMany({
      where: {
        blockerTask: { workspaceId },
        blockedTask: { workspaceId },
      },
      select: { blockerTaskId: true, blockedTaskId: true },
    });
    if (introducesCycle(edges, step.blockerTaskId, step.blockedTaskId)) {
      throw new HttpError(409, "Dependency would create a cycle");
    }
    const dependency = await tx.taskDependency.upsert({
      where: {
        blockerTaskId_blockedTaskId: {
          blockerTaskId: step.blockerTaskId,
          blockedTaskId: step.blockedTaskId,
        },
      },
      create: {
        blockerTaskId: step.blockerTaskId,
        blockedTaskId: step.blockedTaskId,
      },
      update: {},
    });
    await refreshWorkspaceRisk(tx, workspaceId);
    return dependency;
  }

  if (step.type === "DRAFT_DOCUMENT_SECTION") {
    const sectionMarkdown = `## ${step.sectionTitle}\n\n${step.content}`;
    if (step.documentId) {
      const existingDoc = await tx.workspaceDocument.findFirst({
        where: { id: step.documentId, workspaceId },
        include: { chunks: { orderBy: { ordinal: "asc" } } },
      });
      if (!existingDoc) throw new HttpError(404, "Target document not found");
      const baseText =
        existingDoc.collaborativeContent ??
        existingDoc.chunks.map((c) => c.content).join("\n\n");
      const nextContent = baseText.trim()
        ? `${baseText.trim()}\n\n${sectionMarkdown}`
        : sectionMarkdown;
      const nextHash = hashDocumentContent(nextContent);
      const nextVersion = existingDoc.docVersion + 1;
      const chunks = chunkDocumentWithMetadata(nextContent);

      await tx.documentChunk.deleteMany({
        where: { documentId: existingDoc.id },
      });
      const updated = await tx.workspaceDocument.update({
        where: { id: existingDoc.id },
        data: {
          contentHash: nextHash,
          collaborativeContent: nextContent,
          docVersion: nextVersion,
          indexedDocVersion: nextVersion,
          indexingStatus: "READY",
          chunks: {
            create: chunks.map((chunk) => ({
              id: chunk.id,
              ordinal: chunk.ordinal,
              content: chunk.content,
              sectionTitle: chunk.sectionTitle,
              headingPath: chunk.headingPath ? [chunk.headingPath] : [],
              parentChunkId: chunk.parentChunkId,
              tokenCount: chunk.tokenCount,
              searchText: chunk.searchText,
            })),
          },
        },
      });
      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorType: "USER",
          actorId,
          requestId,
          action: "DOCUMENT_SECTION_DRAFTED",
          afterJson: {
            documentId: updated.id,
            title: updated.title,
            sectionTitle: step.sectionTitle,
            docVersion: nextVersion,
          },
        },
      });
      return updated;
    }

    const fullContent = `# ${step.title}\n\n${sectionMarkdown}`;
    const baseHash = hashDocumentContent(fullContent);
    const uniqueHash = createHash("sha256")
      .update(`${baseHash}:${requestId}:${step.id}`)
      .digest("hex");
    const chunks = chunkDocumentWithMetadata(fullContent);
    const createdDoc = await tx.workspaceDocument.create({
      data: {
        workspaceId,
        title: step.title,
        kind: DocumentKind.STATUS_UPDATE,
        source: `proposal-step:${step.id}`,
        contentHash: uniqueHash,
        collaborativeContent: fullContent,
        docVersion: 1,
        indexedDocVersion: 1,
        indexingStatus: "READY",
        chunks: {
          create: chunks.map((chunk) => ({
            id: chunk.id,
            ordinal: chunk.ordinal,
            content: chunk.content,
            sectionTitle: chunk.sectionTitle,
            headingPath: chunk.headingPath ? [chunk.headingPath] : [],
            parentChunkId: chunk.parentChunkId,
            tokenCount: chunk.tokenCount,
            searchText: chunk.searchText,
          })),
        },
      },
    });
    await tx.auditEvent.create({
      data: {
        workspaceId,
        actorType: "USER",
        actorId,
        requestId,
        action: "DOCUMENT_SECTION_DRAFTED",
        afterJson: {
          documentId: createdDoc.id,
          title: createdDoc.title,
          sectionTitle: step.sectionTitle,
        },
      },
    });
    return createdDoc;
  }

  const taskId = step.taskId;
  const before = await tx.task.findFirst({
    where: { id: taskId, workspaceId },
  });
  if (!before) throw new HttpError(404, "Task not found");
  if (before.version !== step.expectedVersion) {
    throw new HttpError(409, "Task has changed; reload before approving");
  }
  const data =
    step.type === "UPDATE_TASK_STATUS"
      ? { status: step.statusValue }
      : step.type === "REASSIGN_OWNER"
        ? { ownerId: step.ownerId }
        : { riskState: step.riskState };
  const result = await tx.task.updateMany({
    where: {
      id: taskId,
      workspaceId,
      version: step.expectedVersion,
    },
    data: { ...data, version: { increment: 1 } },
  });
  if (result.count !== 1) {
    throw new HttpError(409, "Task has changed; reload before approving");
  }
  const after = await tx.task.findUniqueOrThrow({ where: { id: taskId } });
  if (step.type === "UPDATE_TASK_STATUS") {
    await refreshWorkspaceRisk(tx, workspaceId);
  }
  await tx.auditEvent.create({
    data: {
      workspaceId,
      actorType: "USER",
      actorId,
      requestId,
      action: `TASK_${step.type}`,
      beforeJson: {
        status: before.status,
        riskState: before.riskState,
        version: before.version,
      },
      afterJson: {
        status: after.status,
        riskState: after.riskState,
        version: after.version,
        stepId: step.id,
      },
    },
  });
  return after;
}

async function applyPayload(
  tx: ApprovalTx,
  workspaceId: string,
  payload: ProposalPayload,
  actorId: string,
  requestId: string,
): Promise<unknown> {
  if (payload.type === "MULTI_STEP_PLAN") {
    const appliedSteps: unknown[] = [];
    for (const step of payload.steps) {
      if (step.status === "REJECTED" || step.status === "APPROVED") continue;
      appliedSteps.push(
        await applyPlanStep(tx, workspaceId, step, actorId, requestId),
      );
    }
    return appliedSteps;
  }

  if (payload.type === "CREATE_TASK") {
    return applyPlanStep(
      tx,
      workspaceId,
      {
        id: "single",
        status: "PENDING",
        type: "CREATE_TASK",
        title: payload.title,
        description: payload.description,
        projectId: payload.projectId,
        ownerId: payload.ownerId,
        dueAt: payload.dueAt,
      },
      actorId,
      requestId,
    );
  }

  if (payload.type === "ADD_DEPENDENCY") {
    return applyPlanStep(
      tx,
      workspaceId,
      {
        id: "single",
        status: "PENDING",
        type: "ADD_DEPENDENCY",
        blockerTaskId: payload.blockerTaskId,
        blockedTaskId: payload.blockedTaskId,
      },
      actorId,
      requestId,
    );
  }

  if (payload.type === "UPDATE_TASK_STATUS") {
    return applyPlanStep(
      tx,
      workspaceId,
      {
        id: "single",
        status: "PENDING",
        type: "UPDATE_TASK_STATUS",
        taskId: payload.taskId,
        statusValue: payload.status,
        expectedVersion: payload.expectedVersion,
      },
      actorId,
      requestId,
    );
  }

  if (payload.type === "REASSIGN_OWNER") {
    return applyPlanStep(
      tx,
      workspaceId,
      {
        id: "single",
        status: "PENDING",
        type: "REASSIGN_OWNER",
        taskId: payload.taskId,
        ownerId: payload.ownerId,
        expectedVersion: payload.expectedVersion,
      },
      actorId,
      requestId,
    );
  }

  return applyPlanStep(
    tx,
    workspaceId,
    {
      id: "single",
      status: "PENDING",
      type: "FLAG_RISK",
      taskId: payload.taskId,
      riskState: payload.riskState,
      expectedVersion: payload.expectedVersion,
    },
    actorId,
    requestId,
  );
}

export async function createProposal(input: {
  workspaceId: string;
  prompt: string;
  idempotencyKey: string;
  requestId: string;
  userId?: string;
  multiStep?: boolean;
  documentId?: string;
  selectedText?: string;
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

  const fullPrompt = input.selectedText
    ? `${input.prompt}\n\nSelected excerpt:\n${input.selectedText}`
    : input.prompt;

  await checkWorkspaceAiBudget(input.workspaceId, estimateTokens(fullPrompt));

  let accessibleChannelIds: string[] | undefined;
  if (input.userId) {
    const channels = await prisma.channel.findMany({
      where: accessibleChannelsWhere(input.workspaceId, input.userId),
      select: { id: true },
    });
    accessibleChannelIds = channels.map((c) => c.id);
  }

  const hybrid = await searchWorkspaceHybrid(input.workspaceId, fullPrompt, 5, {
    accessibleChannelIds,
  });

  const provider = await getWorkspaceAiProvider(input.workspaceId);
  const citations = hybrid.results.map(({ documentId, chunkId, quote, sectionTitle }) => ({
    documentId,
    chunkId,
    quote,
    sectionTitle,
  }));

  const generated = await provider.generateProposal({
    workspaceId: input.workspaceId,
    prompt: fullPrompt,
    idempotencyKey: input.idempotencyKey,
    requestId: input.requestId,
    context: citations,
    multiStep: input.multiStep,
  });

  const usageProvider = engineUsedToProviderType(generated.engineUsed);
  if (usageProvider) {
    const contextText = citations.map((c) => c.quote).join("\n");
    const hasExactUsage = typeof generated.usage?.totalTokens === "number";
    const tokensUsed = hasExactUsage
      ? generated.usage!.totalTokens!
      : estimateTokens(fullPrompt + contextText) +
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
              retrievalMode: hybrid.retrievalMode,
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
  stepIds?: string[];
  stepAction?: {
    stepId: string;
    decision: "APPROVED" | "REJECTED";
  };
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

      // Single-step decision inside a MULTI_STEP_PLAN
      if (payload.type === "MULTI_STEP_PLAN" && input.stepAction) {
        const target = payload.steps.find((s) => s.id === input.stepAction!.stepId);
        if (!target) throw new HttpError(404, "Proposal step not found");
        if (target.status !== "PENDING") {
          throw new HttpError(409, "This step has already been decided");
        }

        let applied: unknown = null;
        if (input.stepAction.decision === "APPROVED") {
          await validateWorkspaceReferences(
            tx,
            input.workspaceId,
            payload,
            new Set([target.id]),
          );
          applied = await applyPlanStep(
            tx,
            input.workspaceId,
            target,
            input.actorId,
            input.requestId,
          );
        }

        const updatedSteps: PlanStepAction[] = payload.steps.map((s) =>
          s.id === target.id ? { ...s, status: input.stepAction!.decision } : s,
        );
        const updatedPayload: ProposalPayload = { ...payload, steps: updatedSteps };

        const anyPending = updatedSteps.some((s) => s.status === "PENDING");
        const anyApproved = updatedSteps.some((s) => s.status === "APPROVED");
        const anyRejected = updatedSteps.some((s) => s.status === "REJECTED");

        const nextStatus: ProposalStatus = anyPending
          ? ProposalStatus.PENDING
          : !anyApproved
            ? ProposalStatus.REJECTED
            : anyRejected || input.editedPayload !== undefined
              ? ProposalStatus.EDITED_AND_APPROVED
              : ProposalStatus.APPROVED;

        const decidedAt = anyPending ? null : new Date();
        const update = await tx.agentProposal.updateMany({
          where: {
            id: proposal.id,
            workspaceId: input.workspaceId,
            status: ProposalStatus.PENDING,
          },
          data: {
            payload: updatedPayload as Prisma.InputJsonValue,
            status: nextStatus,
            decidedAt,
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
            action: `PROPOSAL_STEP_${input.stepAction.decision}`,
            beforeJson: { status: proposal.status, stepId: target.id },
            afterJson: {
              status: nextStatus,
              stepId: target.id,
              decision: input.stepAction.decision,
              applied: applied ? (JSON.parse(JSON.stringify(applied)) as Prisma.InputJsonValue) : null,
            },
          },
        });

        return {
          proposal: {
            ...proposal,
            status: nextStatus,
            payload: updatedPayload,
            decidedAt,
          },
          duplicate: false as const,
          audit,
        };
      }

      // Full-proposal or subset approval
      let normalizedPayload: ProposalPayload = payload;
      let partialSelection = false;
      if (payload.type === "MULTI_STEP_PLAN") {
        const selectedSet = input.stepIds ? new Set(input.stepIds) : null;
        if (selectedSet) {
          partialSelection = payload.steps.some(
            (s) => s.status === "PENDING" && !selectedSet.has(s.id),
          );
        }
        await validateWorkspaceReferences(
          tx,
          input.workspaceId,
          payload,
          selectedSet ?? undefined,
        );
        const appliedList: unknown[] = [];
        const finalSteps: PlanStepAction[] = [];
        for (const step of payload.steps) {
          if (step.status !== "PENDING") {
            finalSteps.push(step);
            continue;
          }
          if (!selectedSet || selectedSet.has(step.id)) {
            appliedList.push(
              await applyPlanStep(
                tx,
                input.workspaceId,
                step,
                input.actorId,
                input.requestId,
              ),
            );
            finalSteps.push({ ...step, status: "APPROVED" });
          } else {
            finalSteps.push({ ...step, status: "REJECTED" });
          }
        }
        normalizedPayload = { ...payload, steps: finalSteps };
        const nextStatus =
          input.editedPayload !== undefined || partialSelection
            ? ProposalStatus.EDITED_AND_APPROVED
            : finalSteps.every((s) => s.status === "REJECTED")
              ? ProposalStatus.REJECTED
              : ProposalStatus.APPROVED;

        const decidedAt = new Date();
        const update = await tx.agentProposal.updateMany({
          where: {
            id: proposal.id,
            workspaceId: input.workspaceId,
            status: ProposalStatus.PENDING,
          },
          data: {
            payload: normalizedPayload as Prisma.InputJsonValue,
            status: nextStatus,
            decidedAt,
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
              payload: normalizedPayload as Prisma.InputJsonValue,
              applied: JSON.parse(JSON.stringify(appliedList)) as Prisma.InputJsonValue,
            },
          },
        });
        return {
          proposal: { ...proposal, status: nextStatus, payload: normalizedPayload, decidedAt },
          duplicate: false as const,
          audit,
        };
      }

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
  stepId?: string;
}) {
  if (input.role === WorkspaceRole.VIEWER) {
    throw new HttpError(403, "Viewers cannot reject proposals");
  }
  if (input.stepId) {
    return approveProposal({
      workspaceId: input.workspaceId,
      proposalId: input.proposalId,
      actorId: input.actorId,
      requestId: input.requestId,
      role: input.role,
      stepAction: { stepId: input.stepId, decision: "REJECTED" },
    });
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
