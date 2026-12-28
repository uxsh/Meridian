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
    update: { name: "Meridian" },
    create: { slug: "meridian", name: "Meridian" },
  });
  const passwordHash = await hash("meridian-demo", 12);
  const accounts = [
    { email: "alex@meridian.team", displayName: "Alex Morgan", role: WorkspaceRole.ADMIN },
    { email: "sam@meridian.team", displayName: "Sam Rivera", role: WorkspaceRole.MEMBER },
    { email: "maya@meridian.team", displayName: "Maya Patel", role: WorkspaceRole.MEMBER },
    { email: "devon@meridian.team", displayName: "Devon Brooks", role: WorkspaceRole.MEMBER },
    { email: "priya@meridian.team", displayName: "Priya Nair", role: WorkspaceRole.MEMBER },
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
      description: "Onboarding improvements, partner review, and release checklist.",
    },
  });
  const taskSpecs = [
    {
      id: "meridian-task-brief",
      title: "Finalize launch narrative",
      description: "Approved by product and design; shared in #product for partner packet.",
      status: TaskStatus.DONE,
      ownerId: users[0].id,
    },
    {
      id: "meridian-task-review",
      title: "Complete partner review",
      description: "Walk pilot teams through updated onboarding checklist.",
      status: TaskStatus.IN_PROGRESS,
      ownerId: users[0].id,
    },
    {
      id: "meridian-task-release",
      title: "Prepare release checklist",
      description: "Confirm migrations, rollback steps, and release notes.",
      status: TaskStatus.TODO,
      ownerId: users[4].id,
    },
    {
      id: "meridian-task-webhooks",
      title: "Fix webhook retry backoff",
      description: "Switch burst retries to exponential backoff with jitter.",
      status: TaskStatus.BLOCKED,
      ownerId: users[2].id,
    },
    {
      id: "meridian-task-uploads",
      title: "Support device file uploads in Docs",
      description: "Allow safe file uploads up to 5 MB alongside text paste.",
      status: TaskStatus.IN_PROGRESS,
      ownerId: users[1].id,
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
    "Autumn launch brief\n\nThe v2.4 release focuses on faster onboarding, searchable team threads, and dependable partner handoffs.\n\nPartner review follows the final narrative. The release checklist depends on partner review. Bring unresolved risks to the weekly review.";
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
      fileName: "autumn-launch-brief.md",
      mimeType: "text/markdown",
      fileSize: Buffer.byteLength(briefContent, "utf8"),
      fileData: Buffer.from(briefContent, "utf8").toString("base64"),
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
        title: "Schedule partner feedback debrief",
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

  const channelSpecs = [
    { slug: "general", name: "general", description: "Company updates, milestones, and launch coordination.", isPrivate: false },
    { slug: "product", name: "product", description: "Specs, customer feedback, and launch narrative.", isPrivate: false },
    { slug: "engineering", name: "engineering", description: "Shipping updates, incidents, PR reviews, and infra.", isPrivate: false },
    { slug: "design", name: "design", description: "UI polish, typography, and accessibility checks.", isPrivate: false },
  ];
  const createdChannels = [];
  for (const spec of channelSpecs) {
    const ch = await prisma.channel.upsert({
      where: {
        workspaceId_slug: { workspaceId: workspace.id, slug: spec.slug },
      },
      update: {},
      create: {
        workspaceId: workspace.id,
        name: spec.name,
        slug: spec.slug,
        description: spec.description,
        isPrivate: spec.isPrivate,
        createdById: users[0].id,
      },
    });
    createdChannels.push(ch);
  }
  const generalChannel = createdChannels[0];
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
        body: "Welcome to #general — Meridian stores unlimited message history in PostgreSQL. Reply in a thread to summarize or draft a proposal straight into the Inbox.",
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
        afterJson: { workspace: "Meridian", accounts: accounts.length },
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
