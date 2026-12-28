import {
  Prisma,
  TaskStatus,
  WorkspaceRole,
} from "@prisma/client";
import { HttpError } from "@/lib/errors";
import { introducesCycle, propagateRisk } from "@/lib/graph";
import { prisma } from "@/lib/prisma";

type Tx = Prisma.TransactionClient;

export async function refreshWorkspaceRisk(
  tx: Tx,
  workspaceId: string,
): Promise<void> {
  const tasks = await tx.task.findMany({
    where: { workspaceId },
    select: { id: true, riskState: true, status: true, dueAt: true },
  });
  const taskIds = tasks.map((task) => task.id);
  const edges = taskIds.length
    ? await tx.taskDependency.findMany({
        where: {
          blockerTaskId: { in: taskIds },
          blockedTaskId: { in: taskIds },
        },
        select: { blockerTaskId: true, blockedTaskId: true },
      })
    : [];
  const risks = propagateRisk(
    tasks.map((task) => ({
      id: task.id,
      riskState: task.riskState,
      status: task.status,
      dueAt: task.dueAt,
    })),
    edges,
  );
  for (const [id, riskState] of risks) {
    if (tasks.find((task) => task.id === id)?.riskState !== riskState) {
      await tx.task.update({
        where: { id },
        data: { riskState, version: { increment: 1 } },
      });
    }
  }
}

export async function createTask(input: {
  workspaceId: string;
  projectId?: string;
  title: string;
  description?: string;
  ownerId?: string;
  dueAt?: Date;
  actorId: string;
  requestId: string;
  role: WorkspaceRole;
}) {
  if (input.role === WorkspaceRole.VIEWER) {
    throw new HttpError(403, "Viewers cannot create tasks");
  }
  return prisma.$transaction(async (tx) => {
    if (input.projectId) {
      const project = await tx.project.findFirst({
        where: { id: input.projectId, workspaceId: input.workspaceId },
        select: { id: true },
      });
      if (!project) throw new HttpError(404, "Project not found");
    }
    if (input.ownerId) {
      const owner = await tx.membership.findFirst({
        where: { workspaceId: input.workspaceId, userId: input.ownerId },
        select: { id: true },
      });
      if (!owner) throw new HttpError(404, "Workspace member not found");
    }
    const task = await tx.task.create({
      data: {
        workspaceId: input.workspaceId,
        projectId: input.projectId,
        title: input.title.trim(),
        description: input.description ?? "",
        ownerId: input.ownerId,
        dueAt: input.dueAt,
      },
    });
    await tx.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorType: "USER",
        actorId: input.actorId,
        requestId: input.requestId,
        action: "TASK_CREATED",
        afterJson: { id: task.id, title: task.title },
      },
    });
    return task;
  });
}

export async function updateTaskStatus(input: {
  workspaceId: string;
  taskId: string;
  status?: TaskStatus;
  title?: string;
  description?: string;
  ownerId?: string | null;
  dueAt?: Date | null;
  expectedVersion: number;
  actorId: string;
  requestId: string;
  role: WorkspaceRole;
}) {
  if (input.role === WorkspaceRole.VIEWER) {
    throw new HttpError(403, "Viewers cannot update tasks");
  }
  return prisma.$transaction(async (tx) => {
    const before = await tx.task.findFirst({
      where: { id: input.taskId, workspaceId: input.workspaceId },
    });
    if (!before) throw new HttpError(404, "Task not found");
    if (before.version !== input.expectedVersion) {
      throw new HttpError(409, "Task has changed; reload before retrying");
    }
    if (input.ownerId) {
      const owner = await tx.membership.findFirst({
        where: { workspaceId: input.workspaceId, userId: input.ownerId },
        select: { id: true },
      });
      if (!owner) throw new HttpError(404, "Workspace member not found");
    }
    const patch: Prisma.TaskUpdateManyMutationInput = {
      version: { increment: 1 },
    };
    if (input.status !== undefined) patch.status = input.status;
    if (input.title !== undefined) patch.title = input.title.trim();
    if (input.description !== undefined) patch.description = input.description;
    if (input.ownerId !== undefined) patch.ownerId = input.ownerId;
    if (input.dueAt !== undefined) patch.dueAt = input.dueAt;

    const updated = await tx.task.updateMany({
      where: {
        id: before.id,
        workspaceId: input.workspaceId,
        version: input.expectedVersion,
      },
      data: patch,
    });
    if (updated.count !== 1) {
      throw new HttpError(409, "Task has changed; reload before retrying");
    }
    await refreshWorkspaceRisk(tx, input.workspaceId);
    const task = await tx.task.findUniqueOrThrow({ where: { id: before.id } });
    await tx.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorType: "USER",
        actorId: input.actorId,
        requestId: input.requestId,
        action: input.status && input.status !== before.status ? "TASK_STATUS_UPDATED" : "TASK_UPDATED",
        beforeJson: { status: before.status, title: before.title, version: before.version },
        afterJson: { status: task.status, title: task.title, version: task.version },
      },
    });
    return task;
  });
}

export async function addDependency(input: {
  workspaceId: string;
  blockerTaskId: string;
  blockedTaskId: string;
  actorId: string;
  requestId: string;
  role: WorkspaceRole;
}) {
  if (input.role === WorkspaceRole.VIEWER) {
    throw new HttpError(403, "Viewers cannot change dependencies");
  }
  return prisma.$transaction(async (tx) => {
    const tasks = await tx.task.findMany({
      where: {
        workspaceId: input.workspaceId,
        id: { in: [input.blockerTaskId, input.blockedTaskId] },
      },
      select: { id: true },
    });
    if (
      tasks.length !== 2 ||
      input.blockerTaskId === input.blockedTaskId
    ) {
      throw new HttpError(404, "Task not found");
    }
    const edges = await tx.taskDependency.findMany({
      where: {
        blockerTask: { workspaceId: input.workspaceId },
        blockedTask: { workspaceId: input.workspaceId },
      },
      select: { blockerTaskId: true, blockedTaskId: true },
    });
    if (
      introducesCycle(edges, input.blockerTaskId, input.blockedTaskId)
    ) {
      throw new HttpError(409, "Dependency would create a cycle");
    }
    const existing = await tx.taskDependency.findUnique({
      where: {
        blockerTaskId_blockedTaskId: {
          blockerTaskId: input.blockerTaskId,
          blockedTaskId: input.blockedTaskId,
        },
      },
    });
    if (existing) return existing;
    const dependency = await tx.taskDependency.create({
      data: {
        blockerTaskId: input.blockerTaskId,
        blockedTaskId: input.blockedTaskId,
      },
    });
    await refreshWorkspaceRisk(tx, input.workspaceId);
    await tx.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorType: "USER",
        actorId: input.actorId,
        requestId: input.requestId,
        action: "DEPENDENCY_ADDED",
        afterJson: {
          blockerTaskId: input.blockerTaskId,
          blockedTaskId: input.blockedTaskId,
        },
      },
    });
    return dependency;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function removeDependency(input: {
  workspaceId: string;
  blockerTaskId: string;
  blockedTaskId: string;
  actorId: string;
  requestId: string;
  role: WorkspaceRole;
}) {
  if (input.role === WorkspaceRole.VIEWER) {
    throw new HttpError(403, "Viewers cannot change dependencies");
  }
  return prisma.$transaction(async (tx) => {
    const tasks = await tx.task.findMany({
      where: {
        workspaceId: input.workspaceId,
        id: { in: [input.blockerTaskId, input.blockedTaskId] },
      },
      select: { id: true },
    });
    if (tasks.length !== 2) {
      throw new HttpError(404, "Task not found");
    }
    const deleted = await tx.taskDependency.deleteMany({
      where: {
        blockerTaskId: input.blockerTaskId,
        blockedTaskId: input.blockedTaskId,
      },
    });
    await refreshWorkspaceRisk(tx, input.workspaceId);
    if (deleted.count > 0) {
      await tx.auditEvent.create({
        data: {
          workspaceId: input.workspaceId,
          actorType: "USER",
          actorId: input.actorId,
          requestId: input.requestId,
          action: "DEPENDENCY_REMOVED",
          afterJson: {
            blockerTaskId: input.blockerTaskId,
            blockedTaskId: input.blockedTaskId,
          },
        },
      });
    }
    return { ok: true, removed: deleted.count };
  });
}

export async function deleteTask(input: {
  workspaceId: string;
  taskId: string;
  actorId: string;
  requestId: string;
  role: WorkspaceRole;
}) {
  if (input.role === WorkspaceRole.VIEWER) {
    throw new HttpError(403, "Viewers cannot delete tasks");
  }
  return prisma.$transaction(async (tx) => {
    const existing = await tx.task.findFirst({
      where: { id: input.taskId, workspaceId: input.workspaceId },
    });
    if (!existing) throw new HttpError(404, "Task not found");

    await tx.taskDependency.deleteMany({
      where: {
        OR: [
          { blockerTaskId: existing.id },
          { blockedTaskId: existing.id },
        ],
      },
    });
    await tx.task.delete({ where: { id: existing.id } });
    await refreshWorkspaceRisk(tx, input.workspaceId);
    await tx.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorType: "USER",
        actorId: input.actorId,
        requestId: input.requestId,
        action: "TASK_DELETED",
        beforeJson: {
          id: existing.id,
          title: existing.title,
          status: existing.status,
        },
      },
    });
    return { ok: true, id: existing.id };
  });
}

export async function duplicateTaskWarnings(
  workspaceId: string,
  title: string,
) {
  const words = title
    .toLowerCase()
    .split(/\W+/)
    .filter((word) => word.length > 3);
  if (words.length === 0) return [];
  const tasks = await prisma.task.findMany({
    where: { workspaceId, status: { not: TaskStatus.DONE } },
    select: { id: true, title: true, status: true },
    take: 100,
  });
  const query = new Set(words);
  return tasks
    .map((task) => {
      const candidate = new Set(
        task.title.toLowerCase().split(/\W+/).filter((word) => word.length > 3),
      );
      const overlap =
        [...query].filter((word) => candidate.has(word)).length /
        Math.max(query.size, candidate.size);
      return { ...task, overlap };
    })
    .filter((task) => task.overlap >= 0.5)
    .sort((a, b) => b.overlap - a.overlap);
}

