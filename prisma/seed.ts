import { createHash } from "node:crypto";
import { hash } from "bcryptjs";
import {
  DocumentKind,
  EngineUsed,
  PrismaClient,
  TaskStatus,
  WorkspaceRole,
} from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const workspace = await prisma.workspace.upsert({
    where: { slug: "meridian" },
    update: { name: "Meridian Studio" },
    create: { slug: "meridian", name: "Meridian Studio" },
  });
  const passwordHash = await hash("meridian-demo", 12);
  const accounts = [
    { email: "alex@meridian.team", displayName: "Alex Morgan", role: WorkspaceRole.ADMIN },
    { email: "sam@meridian.team", displayName: "Sam Rivera", role: WorkspaceRole.MEMBER },
    { email: "jules@meridian.team", displayName: "Jules Chen", role: WorkspaceRole.VIEWER },
  ];
  const users = [];
  for (const account of accounts) {
    const user = await prisma.user.upsert({
      where: { email: account.email },
      update: { displayName: account.displayName },
      create: {
        email: account.email,
        displayName: account.displayName,
        passwordHash,
      },
    });
    await prisma.membership.upsert({
      where: {
        workspaceId_userId: { workspaceId: workspace.id, userId: user.id },
      },
      update: { role: account.role },
      create: {
        workspaceId: workspace.id,
        userId: user.id,
        role: account.role,
      },
    });
    users.push(user);
  }

  const project = await prisma.project.upsert({
    where: {
      workspaceId_name: { workspaceId: workspace.id, name: "Autumn launch" },
    },
    update: {},
    create: {
      workspaceId: workspace.id,
      name: "Autumn launch",
      description: "A focused release with a clear path to launch.",
    },
  });
  const taskSpecs = [
    {
      id: "meridian-task-brief",
      title: "Finalize launch narrative",
      status: TaskStatus.IN_PROGRESS,
      ownerId: users[0].id,
    },
    {
      id: "meridian-task-review",
      title: "Complete partner review",
      status: TaskStatus.TODO,
      ownerId: users[1].id,
    },
    {
      id: "meridian-task-release",
      title: "Prepare release checklist",
      status: TaskStatus.TODO,
      ownerId: users[0].id,
    },
  ];
  for (const task of taskSpecs) {
    await prisma.task.upsert({
      where: { id: task.id },
      update: {},
      create: {
        ...task,
        workspaceId: workspace.id,
        projectId: project.id,
      },
    });
  }
  await prisma.taskDependency.upsert({
    where: {
      blockerTaskId_blockedTaskId: {
        blockerTaskId: "meridian-task-brief",
        blockedTaskId: "meridian-task-review",
      },
    },
    update: {},
    create: {
      blockerTaskId: "meridian-task-brief",
      blockedTaskId: "meridian-task-review",
    },
  });
  await prisma.taskDependency.upsert({
    where: {
      blockerTaskId_blockedTaskId: {
        blockerTaskId: "meridian-task-review",
        blockedTaskId: "meridian-task-release",
      },
    },
    update: {},
    create: {
      blockerTaskId: "meridian-task-review",
      blockedTaskId: "meridian-task-release",
    },
  });

  const briefContent =
    "Autumn launch brief\n\nThe launch should feel considered, useful, and quietly confident. The first release is scoped around a clear onboarding path and dependable partner handoffs.\n\nPartner review follows the final narrative. The release checklist depends on partner review. Keep the rollout small, measure activation, and bring unresolved risks to the weekly review.";
  const contentHash = createHash("sha256").update(briefContent.trim()).digest("hex");
  const brief = await prisma.workspaceDocument.upsert({
    where: {
      workspaceId_contentHash: {
        workspaceId: workspace.id,
        contentHash,
      },
    },
    update: {},
    create: {
      workspaceId: workspace.id,
      title: "Autumn launch — brief",
      kind: DocumentKind.LAUNCH_BRIEF,
      contentHash,
    },
  });
  const paragraphs = briefContent.split(/\n{2,}/);
  await prisma.documentChunk.createMany({
    data: paragraphs.map((content, ordinal) => ({
      documentId: brief.id,
      ordinal,
      content,
      searchText: content.toLowerCase(),
    })),
    skipDuplicates: true,
  });

  await prisma.agentProposal.upsert({
    where: {
      workspaceId_idempotencyKey: {
        workspaceId: workspace.id,
        idempotencyKey: "seed-review-launch-checklist",
      },
    },
    update: {},
    create: {
      workspaceId: workspace.id,
      idempotencyKey: "seed-review-launch-checklist",
      payload: {
        type: "CREATE_TASK",
        title: "Review launch checklist with partners",
        description: "Confirm the checklist is ready for partner handoff.",
        citations: [],
        rationale: "The launch brief calls out a dependable partner handoff.",
        idempotencyKey: "seed-review-launch-checklist",
      },
      engineUsed: EngineUsed.FALLBACK,
      model: "seed-v1",
      latencyMs: 0,
    },
  });

  const generalChannel = await prisma.channel.upsert({
    where: {
      workspaceId_slug: { workspaceId: workspace.id, slug: "general" },
    },
    update: {},
    create: {
      workspaceId: workspace.id,
      name: "general",
      slug: "general",
      description: "Team-wide updates, decisions, and launch coordination.",
      isPrivate: false,
      createdById: users[0].id,
    },
  });
  const existingWelcome = await prisma.message.findFirst({
    where: { channelId: generalChannel.id },
    select: { id: true },
  });
  if (!existingWelcome) {
    const rootMsg = await prisma.message.create({
      data: {
        channelId: generalChannel.id,
        workspaceId: workspace.id,
        authorId: users[0].id,
        body: "Welcome to #general — Meridian stores unlimited message history in PostgreSQL. Reply in a thread to summarize or draft a proposal straight into the Agent inbox.",
      },
    });
    await prisma.message.create({
      data: {
        channelId: generalChannel.id,
        workspaceId: workspace.id,
        authorId: users[1].id,
        parentId: rootMsg.id,
        body: "Should we schedule the partner review handoff before Friday so the release checklist stays on track?",
      },
    });
  }

  const audit = await prisma.auditEvent.findFirst({
    where: { workspaceId: workspace.id, action: "DEMO_WORKSPACE_SEEDED" },
    select: { id: true },
  });
  if (!audit) {
    await prisma.auditEvent.create({
      data: {
        workspaceId: workspace.id,
        actorType: "SYSTEM",
        requestId: "seed-meridian",
        action: "DEMO_WORKSPACE_SEEDED",
        afterJson: { seededAt: new Date().toISOString() },
      },
    });
  }
  console.info(`Seeded demo workspace ${workspace.slug}`);
}

main()
  .catch((error: unknown) => {
    console.error("Prisma seed failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
