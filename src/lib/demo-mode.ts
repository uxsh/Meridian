import { createHash, randomUUID } from "node:crypto";
import { hashSync } from "bcryptjs";
import type { PrismaClient } from "@prisma/client";

type Row = Record<string, unknown>;

export function isDemoMode(): boolean {
  const flag = process.env.DEMO_MODE?.trim().toLowerCase();
  if (flag === "true") return true;
  if (flag === "false" && process.env.DATABASE_URL?.trim()) return false;
  return !process.env.DATABASE_URL?.trim();
}

type SandboxStore = {
  users: Row[];
  workspaces: Row[];
  memberships: Row[];
  projects: Row[];
  tasks: Row[];
  taskDependencies: Row[];
  workspaceDocuments: Row[];
  documentChunks: Row[];
  documentUpdates: Row[];
  documentSnapshots: Row[];
  agentProposals: Row[];
  auditEvents: Row[];
  workspaceAiConfigs: Row[];
  aiUsageLogs: Row[];
  channels: Row[];
  channelMembers: Row[];
  messages: Row[];
  messageReactions: Row[];
  channelReadStates: Row[];
  savedItems: Row[];
  messageMentions: Row[];
  reminders: Row[];
  customEmojis: Row[];
  authTokens: Row[];
  outgoingWebhooks: Row[];
  webhookDeliveries: Row[];
  botTokens: Row[];
  userSessions: Row[];
};

const globalForDemo = globalThis as typeof globalThis & {
  meridianDemoStore?: SandboxStore;
  meridianDemoPasswordHash?: string;
};

function demoPasswordHash(): string {
  if (!globalForDemo.meridianDemoPasswordHash) {
    globalForDemo.meridianDemoPasswordHash = hashSync("meridian-demo", 10);
  }
  return globalForDemo.meridianDemoPasswordHash;
}

function createInitialStore(): SandboxStore {
  const now = new Date();
  const daysAgo = (days: number, hoursOffset = 0) =>
    new Date(now.getTime() - (days * 24 + hoursOffset) * 60 * 60 * 1000);
  const minsAgo = (mins: number) => new Date(now.getTime() - mins * 60 * 1000);
  const daysAhead = (days: number) =>
    new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

  const wsId = "ws-meridian";
  const alexId = "user-alex";
  const samId = "user-sam";
  const mayaId = "user-maya";
  const devonId = "user-devon";
  const priyaId = "user-priya";
  const julesId = "user-jules";

  const projLaunchId = "proj-autumn";
  const projBillingId = "proj-billing";
  const projMobileId = "proj-mobile";

  const docBriefId = "doc-brief";
  const docSyncId = "doc-weekly-sync";
  const docEngId = "doc-eng-status";
  const docLimitsId = "doc-rate-limits";

  const generalId = "ch-general";
  const productId = "ch-product";
  const engId = "ch-engineering";
  const designId = "ch-design";
  const privateId = "ch-leadership";
  const dmSamId = "ch-dm-alex-sam";
  const dmMayaId = "ch-dm-alex-maya";
  const dmDevonId = "ch-dm-alex-devon";

  const passwordHash = demoPasswordHash();

  const docsSpec = [
    {
      id: docBriefId,
      title: "Autumn launch — brief",
      kind: "LAUNCH_BRIEF",
      fileName: "autumn-launch-brief.md",
      mimeType: "text/markdown",
      createdAt: daysAgo(6, 2),
      paragraphs: [
        "Autumn launch brief\nThe v2.4 release focuses on faster onboarding, searchable team threads, and dependable partner handoffs before the end of the quarter.",
        "Scope & milestones\n1. Finalize onboarding narrative and empty-state guidance.\n2. Complete partner review with the beta cohort.\n3. Run full QA regression pass and publish the release checklist.\n4. Announce rollout in #general and monitor adoption for 72 hours.",
        "Dependencies & risks\nPartner review depends on the final narrative. The release checklist depends on partner review and load-test sign-off. Bring unresolved blockers to the Thursday review.",
      ],
    },
    {
      id: docSyncId,
      title: "Weekly product sync — notes",
      kind: "MEETING_TRANSCRIPT",
      fileName: "weekly-product-sync.txt",
      mimeType: "text/plain",
      createdAt: daysAgo(3, 5),
      paragraphs: [
        "Attendees: Alex Morgan, Sam Rivera, Maya Patel, Devon Brooks, Priya Nair, Jules Chen.",
        "Summary\nOnboarding conversion rose after trimming the first-run checklist to three steps. Design approved the updated frosted card contrast for both light and dark modes.",
        "Action items\n- Maya to investigate webhook retry spikes on the staging queue.\n- Sam to add keyboard shortcuts for switching channels and closing modals.\n- Priya to share the revised QA checklist before Friday afternoon.\n- Alex to confirm partner review timing with the pilot teams.",
      ],
    },
    {
      id: docEngId,
      title: "Engineering status update — week 42",
      kind: "STATUS_UPDATE",
      fileName: "eng-status-w42.md",
      mimeType: "text/markdown",
      createdAt: daysAgo(2, 1),
      paragraphs: [
        "Highlights\nSearch indexing now handles filtered queries (in:, from:, kind:) with sub-50ms p95 latency on the staging dataset. Real-time message reactions and pins broadcast cleanly over SSE.",
        "Open risk\nStaging webhook retry worker is currently blocked by an upstream rate-limit mismatch. This puts the automated billing reconciliation check at risk for Friday's dry run.",
        "Next week\nFinish document file upload support (up to 5 MB), run load tests on SSE reconnects, and cut the release candidate branch on Monday.",
      ],
    },
    {
      id: docLimitsId,
      title: "API rate limits & upload policy",
      kind: "STATUS_UPDATE",
      fileName: "api-policy.md",
      mimeType: "text/markdown",
      createdAt: daysAgo(1, 4),
      paragraphs: [
        "Upload limits\nTeam documents support direct file uploads up to 5 MB per file. Allowed formats: .txt, .md, .csv, .json, .log, .pdf, .png, .jpg, and .webp. Executable and raw HTML/SVG files are blocked.",
        "Rate limits\nChannel messages: 60/min per workspace. Document uploads and ingestion: 20/min. AI proposal drafts and thread summaries: 20/min with automatic fallback when an upstream provider is unavailable.",
      ],
    },
  ];

  const workspaceDocuments: Row[] = [];
  const documentChunks: Row[] = [];
  for (const doc of docsSpec) {
    const joined = doc.paragraphs.join("\n\n");
    const contentHash = createHash("sha256").update(joined.trim()).digest("hex");
    const fileData = Buffer.from(joined, "utf8").toString("base64");
    workspaceDocuments.push({
      id: doc.id,
      workspaceId: wsId,
      title: doc.title,
      kind: doc.kind,
      source: null,
      channelId: null,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      fileSize: Buffer.byteLength(joined, "utf8"),
      fileData,
      storageKey: null,
      storageProvider: "sandbox",
      thumbnailKey: null,
      scanStatus: "VERIFIED",
      scanDetail: null,
      scannedAt: doc.createdAt,
      collaborativeContent: joined,
      docVersion: 1,
      snapshotSeq: 0,
      indexedDocVersion: 1,
      indexedEmbeddingModel: null,
      indexedEmbeddingDims: null,
      indexingStatus: "INDEXED",
      contentHash,
      createdAt: doc.createdAt,
      updatedAt: doc.createdAt,
    });
    doc.paragraphs.forEach((content, ordinal) => {
      const headingLine = content.split("\n")[0] ?? "";
      const sectionTitle = headingLine.length <= 64 ? headingLine : null;
      documentChunks.push({
        id: `${doc.id}-chunk-${ordinal}`,
        documentId: doc.id,
        ordinal,
        content,
        searchText: content.toLowerCase(),
        sectionTitle,
        headingPath: sectionTitle ? [sectionTitle] : [],
        parentChunkId: null,
        tokenCount: Math.max(1, Math.ceil(content.length / 4)),
        embedding: null,
        embeddingModel: null,
        embeddingDims: null,
      });
    });
  }

  return {
    workspaces: [{ id: wsId, slug: "meridian", name: "Meridian", retentionDays: null, defaultReadOnlyForViewers: false, createdAt: daysAgo(14) }],
    users: [
      { id: alexId, email: "alex@meridian.team", displayName: "Alex Morgan", passwordHash, totpEnabled: false, totpSecretEnc: null, totpIv: null, totpAuthTag: null, totpKeyVersion: 1, sessionVersion: 1, createdAt: daysAgo(14) },
      { id: samId, email: "sam@meridian.team", displayName: "Sam Rivera", passwordHash, totpEnabled: false, totpSecretEnc: null, totpIv: null, totpAuthTag: null, totpKeyVersion: 1, sessionVersion: 1, createdAt: daysAgo(13) },
      { id: mayaId, email: "maya@meridian.team", displayName: "Maya Patel", passwordHash, totpEnabled: false, totpSecretEnc: null, totpIv: null, totpAuthTag: null, totpKeyVersion: 1, sessionVersion: 1, createdAt: daysAgo(12) },
      { id: devonId, email: "devon@meridian.team", displayName: "Devon Brooks", passwordHash, totpEnabled: false, totpSecretEnc: null, totpIv: null, totpAuthTag: null, totpKeyVersion: 1, sessionVersion: 1, createdAt: daysAgo(11) },
      { id: priyaId, email: "priya@meridian.team", displayName: "Priya Nair", passwordHash, totpEnabled: false, totpSecretEnc: null, totpIv: null, totpAuthTag: null, totpKeyVersion: 1, sessionVersion: 1, createdAt: daysAgo(10) },
      { id: julesId, email: "jules@meridian.team", displayName: "Jules Chen", passwordHash, totpEnabled: false, totpSecretEnc: null, totpIv: null, totpAuthTag: null, totpKeyVersion: 1, sessionVersion: 1, createdAt: daysAgo(9) },
    ],
    memberships: [
      { id: "mem-alex", workspaceId: wsId, userId: alexId, role: "ADMIN" },
      { id: "mem-sam", workspaceId: wsId, userId: samId, role: "MEMBER" },
      { id: "mem-maya", workspaceId: wsId, userId: mayaId, role: "MEMBER" },
      { id: "mem-devon", workspaceId: wsId, userId: devonId, role: "MEMBER" },
      { id: "mem-priya", workspaceId: wsId, userId: priyaId, role: "MEMBER" },
      { id: "mem-jules", workspaceId: wsId, userId: julesId, role: "VIEWER" },
    ],
    projects: [
      {
        id: projLaunchId,
        workspaceId: wsId,
        name: "Autumn launch",
        description: "Onboarding improvements, partner review, and release checklist.",
        createdAt: daysAgo(10),
      },
      {
        id: projBillingId,
        workspaceId: wsId,
        name: "Billing & Usage",
        description: "Webhook reliability, usage exports, and invoice checks.",
        createdAt: daysAgo(8),
      },
      {
        id: projMobileId,
        workspaceId: wsId,
        name: "Mobile Beta",
        description: "Responsive navigation and push notification tuning.",
        createdAt: daysAgo(5),
      },
    ],
    tasks: [
      {
        id: "meridian-task-narrative",
        workspaceId: wsId,
        projectId: projLaunchId,
        title: "Finalize launch narrative",
        description: "Approved by product and design; shared in #product for partner packet.",
        status: "DONE",
        riskState: "NORMAL",
        ownerId: alexId,
        dueAt: daysAgo(2),
        version: 2,
        createdAt: daysAgo(9),
        updatedAt: daysAgo(2),
      },
      {
        id: "meridian-task-review",
        workspaceId: wsId,
        projectId: projLaunchId,
        title: "Complete partner review",
        description: "Walk three pilot teams through the updated onboarding checklist and gather notes.",
        status: "IN_PROGRESS",
        riskState: "NORMAL",
        ownerId: alexId,
        dueAt: daysAhead(2),
        version: 1,
        createdAt: daysAgo(7),
        updatedAt: minsAgo(90),
      },
      {
        id: "meridian-task-release",
        workspaceId: wsId,
        projectId: projLaunchId,
        title: "Prepare release checklist",
        description: "Confirm migrations, rollback steps, and release notes before cutting the tag.",
        status: "TODO",
        riskState: "NORMAL",
        ownerId: priyaId,
        dueAt: daysAhead(4),
        version: 1,
        createdAt: daysAgo(6),
        updatedAt: daysAgo(1),
      },
      {
        id: "meridian-task-webhooks",
        workspaceId: wsId,
        projectId: projBillingId,
        title: "Fix webhook retry backoff",
        description: "Staging queue hits upstream 429 limits during burst retries; switch to exponential backoff with jitter.",
        status: "BLOCKED",
        riskState: "BLOCKED",
        ownerId: mayaId,
        dueAt: daysAhead(1),
        version: 3,
        createdAt: daysAgo(5),
        updatedAt: minsAgo(42),
      },
      {
        id: "meridian-task-reconcile",
        workspaceId: wsId,
        projectId: projBillingId,
        title: "Run billing reconciliation dry run",
        description: "Depends on webhook retry fix so all staging events settle before export.",
        status: "TODO",
        riskState: "AT_RISK",
        ownerId: mayaId,
        dueAt: daysAhead(3),
        version: 1,
        createdAt: daysAgo(4),
        updatedAt: minsAgo(42),
      },
      {
        id: "meridian-task-glass",
        workspaceId: wsId,
        projectId: projLaunchId,
        title: "Polish light theme card contrast",
        description: "Verify frosted surfaces, wave backdrop stops, and focus outlines meet AA contrast.",
        status: "DONE",
        riskState: "NORMAL",
        ownerId: devonId,
        dueAt: daysAgo(1),
        version: 2,
        createdAt: daysAgo(6),
        updatedAt: daysAgo(1),
      },
      {
        id: "meridian-task-shortcuts",
        workspaceId: wsId,
        projectId: projMobileId,
        title: "Add keyboard shortcuts for threads",
        description: "Support Escape to close drawer and Cmd+K jump-to filtering across DMs and docs.",
        status: "IN_PROGRESS",
        riskState: "NORMAL",
        ownerId: samId,
        dueAt: daysAhead(5),
        version: 1,
        createdAt: daysAgo(3),
        updatedAt: minsAgo(120),
      },
      {
        id: "meridian-task-uploads",
        workspaceId: wsId,
        projectId: projLaunchId,
        title: "Support device file uploads in Docs",
        description: "Allow teams to upload markdown, text, CSV, JSON, PDF, and images up to 5 MB with safe downloads.",
        status: "IN_PROGRESS",
        riskState: "NORMAL",
        ownerId: samId,
        dueAt: daysAhead(1),
        version: 1,
        createdAt: daysAgo(2),
        updatedAt: minsAgo(25),
      },
      {
        id: "meridian-task-qa",
        workspaceId: wsId,
        projectId: projMobileId,
        title: "Mobile Safari viewport QA sweep",
        description: "Check bottom spacing, modal scrolling, and composer focus behavior on iOS Safari.",
        status: "TODO",
        riskState: "NORMAL",
        ownerId: priyaId,
        dueAt: daysAhead(6),
        version: 1,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(1),
      },
    ],
    taskDependencies: [
      {
        id: "dep-1",
        blockerTaskId: "meridian-task-narrative",
        blockedTaskId: "meridian-task-review",
        createdAt: daysAgo(7),
      },
      {
        id: "dep-2",
        blockerTaskId: "meridian-task-review",
        blockedTaskId: "meridian-task-release",
        createdAt: daysAgo(6),
      },
      {
        id: "dep-3",
        blockerTaskId: "meridian-task-webhooks",
        blockedTaskId: "meridian-task-reconcile",
        createdAt: daysAgo(4),
      },
    ],
    workspaceDocuments,
    documentChunks,
    documentUpdates: [],
    documentSnapshots: [],
    agentProposals: [
      {
        id: "prop-seed-1",
        workspaceId: wsId,
        status: "PENDING",
        idempotencyKey: "seed-review-launch-checklist",
        payload: {
          type: "CREATE_TASK",
          title: "Schedule partner feedback debrief",
          description: "Book a 30-minute walkthrough with the pilot teams after partner review wraps.",
          citations: [
            {
              documentId: docBriefId,
              chunkId: `${docBriefId}-chunk-2`,
              quote: "Partner review depends on the final narrative. The release checklist depends on partner review.",
            },
          ],
          rationale: "The launch brief calls out partner sign-off before publishing the release checklist.",
          idempotencyKey: "seed-review-launch-checklist",
        },
        engineUsed: "POLLINATIONS",
        model: "openai",
        latencyMs: 640,
        createdAt: minsAgo(95),
        decidedAt: null,
      },
      {
        id: "prop-seed-2",
        workspaceId: wsId,
        status: "PENDING",
        idempotencyKey: "seed-load-test-sse",
        payload: {
          type: "CREATE_TASK",
          title: "Run SSE reconnect load test",
          description: "Validate stream catch-up behavior when 200+ workspace tabs reconnect after a rolling deploy.",
          citations: [
            {
              documentId: docEngId,
              chunkId: `${docEngId}-chunk-2`,
              quote: "run load tests on SSE reconnects, and cut the release candidate branch on Monday.",
            },
          ],
          rationale: "The week 42 engineering update lists SSE reconnect load testing as a prerequisite for Monday's release candidate.",
          idempotencyKey: "seed-load-test-sse",
        },
        engineUsed: "POLLINATIONS",
        model: "openai",
        latencyMs: 780,
        createdAt: minsAgo(38),
        decidedAt: null,
      },
      {
        id: "prop-seed-3",
        workspaceId: wsId,
        status: "APPROVED",
        idempotencyKey: "seed-doc-upload-task",
        payload: {
          type: "CREATE_TASK",
          title: "Support device file uploads in Docs",
          description: "Add safe file uploads up to 5 MB alongside text paste.",
          citations: [],
          rationale: "Requested during weekly sync so teams can attach briefs and screenshots directly.",
          idempotencyKey: "seed-doc-upload-task",
        },
        engineUsed: "POLLINATIONS",
        model: "openai",
        latencyMs: 590,
        createdAt: daysAgo(2),
        decidedAt: daysAgo(2),
      },
      {
        id: "prop-seed-4",
        workspaceId: wsId,
        status: "REJECTED",
        idempotencyKey: "seed-allow-svg-uploads",
        payload: {
          type: "CREATE_TASK",
          title: "Allow inline HTML and SVG uploads",
          description: "Permit rendering uploaded HTML files directly inside the document pane.",
          citations: [],
          rationale: "Rejected because raw HTML and SVG files introduce XSS risk; stick to safe raster images and downloads.",
          idempotencyKey: "seed-allow-svg-uploads",
        },
        engineUsed: "FALLBACK",
        model: "deterministic-v1",
        latencyMs: 12,
        createdAt: daysAgo(1),
        decidedAt: daysAgo(1),
      },
    ],
    auditEvents: [
      {
        id: "audit-seed-1",
        workspaceId: wsId,
        actorType: "SYSTEM",
        actorId: null,
        proposalId: null,
        requestId: "seed-meridian",
        action: "DEMO_WORKSPACE_SEEDED",
        beforeJson: null,
        afterJson: { workspace: "Meridian", accounts: 6 },
        createdAt: daysAgo(14),
      },
      {
        id: "audit-seed-2",
        workspaceId: wsId,
        actorType: "USER",
        actorId: alexId,
        proposalId: null,
        requestId: "seed-doc-1",
        action: "DOCUMENT_INGESTED",
        beforeJson: null,
        afterJson: { documentId: docBriefId, kind: "LAUNCH_BRIEF" },
        createdAt: daysAgo(6, 2),
      },
      {
        id: "audit-seed-3",
        workspaceId: wsId,
        actorType: "USER",
        actorId: devonId,
        proposalId: null,
        requestId: "seed-task-glass",
        action: "TASK_STATUS_UPDATED",
        beforeJson: { status: "IN_PROGRESS", title: "Polish light theme card contrast" },
        afterJson: { status: "DONE", title: "Polish light theme card contrast" },
        createdAt: daysAgo(1),
      },
      {
        id: "audit-seed-4",
        workspaceId: wsId,
        actorType: "USER",
        actorId: mayaId,
        proposalId: null,
        requestId: "seed-risk-1",
        action: "TASK_STATUS_UPDATED",
        beforeJson: { status: "IN_PROGRESS", title: "Fix webhook retry backoff" },
        afterJson: { status: "BLOCKED", title: "Fix webhook retry backoff" },
        createdAt: minsAgo(42),
      },
      {
        id: "audit-seed-5",
        workspaceId: wsId,
        actorType: "AGENT",
        actorId: null,
        proposalId: "prop-seed-2",
        requestId: "seed-prop-2",
        action: "AGENT_PROPOSAL_CREATED",
        beforeJson: null,
        afterJson: { engineUsed: "POLLINATIONS", model: "openai" },
        createdAt: minsAgo(38),
      },
    ],
    workspaceAiConfigs: [],
    aiUsageLogs: [
      {
        id: "usage-seed-1",
        workspaceId: wsId,
        provider: "POLLINATIONS",
        model: "openai",
        action: "GENERATE_PROPOSAL",
        tokensEstimate: 412,
        isEstimated: false,
        createdAt: minsAgo(95),
      },
      {
        id: "usage-seed-2",
        workspaceId: wsId,
        provider: "POLLINATIONS",
        model: "openai",
        action: "SUMMARIZE_THREAD",
        tokensEstimate: 288,
        isEstimated: false,
        createdAt: minsAgo(55),
      },
      {
        id: "usage-seed-3",
        workspaceId: wsId,
        provider: "POLLINATIONS",
        model: "openai",
        action: "GENERATE_PROPOSAL",
        tokensEstimate: 465,
        isEstimated: false,
        createdAt: minsAgo(38),
      },
    ],
    channels: [
      {
        id: generalId,
        workspaceId: wsId,
        name: "general",
        slug: "general",
        description: "Company updates, milestones, and launch coordination.",
        topic: "Autumn launch v2.4 • Review Thursdays at 14:00 UTC",
        canvas: "## Autumn Launch Canvas\n\n> Keep all release checklist updates and partner sign-offs linked here.\n\n| Milestone | Owner | Target |\n| --- | --- | --- |\n| Narrative lock | Alex Morgan | Done |\n| Partner review | Priya Nair | In progress |\n| Webhook backoff fix | Maya Patel | Blocked |",
        isPrivate: false,
        isDirect: false,
        isAnnouncement: false,
        readOnlyForViewers: true,
        retentionDays: null,
        archivedAt: null,
        createdById: alexId,
        createdAt: daysAgo(14),
      },
      {
        id: productId,
        workspaceId: wsId,
        name: "product",
        slug: "product",
        description: "Specs, customer feedback, and launch narrative.",
        isPrivate: false,
        isDirect: false,
        createdById: alexId,
        createdAt: daysAgo(12),
      },
      {
        id: engId,
        workspaceId: wsId,
        name: "engineering",
        slug: "engineering",
        description: "Shipping updates, incidents, PR reviews, and infra.",
        isPrivate: false,
        isDirect: false,
        createdById: mayaId,
        createdAt: daysAgo(11),
      },
      {
        id: designId,
        workspaceId: wsId,
        name: "design",
        slug: "design",
        description: "Liquid glass polish, typography, and accessibility checks.",
        isPrivate: false,
        isDirect: false,
        createdById: devonId,
        createdAt: daysAgo(10),
      },
      {
        id: privateId,
        workspaceId: wsId,
        name: "leadership",
        slug: "leadership",
        description: "Private planning channel for launch leads and stakeholders.",
        isPrivate: true,
        isDirect: false,
        createdById: alexId,
        createdAt: daysAgo(9),
      },
      {
        id: dmSamId,
        workspaceId: wsId,
        name: "Alex Morgan, Sam Rivera",
        slug: "dm-user-alex-user-sam",
        description: "",
        isPrivate: true,
        isDirect: true,
        createdById: alexId,
        createdAt: daysAgo(6),
      },
      {
        id: dmMayaId,
        workspaceId: wsId,
        name: "Alex Morgan, Maya Patel",
        slug: "dm-user-alex-user-maya",
        description: "",
        isPrivate: true,
        isDirect: true,
        createdById: alexId,
        createdAt: daysAgo(4),
      },
      {
        id: dmDevonId,
        workspaceId: wsId,
        name: "Alex Morgan, Devon Brooks",
        slug: "dm-user-alex-user-devon",
        description: "",
        isPrivate: true,
        isDirect: true,
        createdById: alexId,
        createdAt: daysAgo(3),
      },
    ],
    channelMembers: [
      { id: "cm-lead-alex", workspaceId: wsId, channelId: privateId, userId: alexId, createdAt: daysAgo(9) },
      { id: "cm-lead-maya", workspaceId: wsId, channelId: privateId, userId: mayaId, createdAt: daysAgo(9) },
      { id: "cm-lead-priya", workspaceId: wsId, channelId: privateId, userId: priyaId, createdAt: daysAgo(9) },
      { id: "cm-lead-jules", workspaceId: wsId, channelId: privateId, userId: julesId, createdAt: daysAgo(9) },
      { id: "cm-dm-sam-a", workspaceId: wsId, channelId: dmSamId, userId: alexId, createdAt: daysAgo(6) },
      { id: "cm-dm-sam-b", workspaceId: wsId, channelId: dmSamId, userId: samId, createdAt: daysAgo(6) },
      { id: "cm-dm-maya-a", workspaceId: wsId, channelId: dmMayaId, userId: alexId, createdAt: daysAgo(4) },
      { id: "cm-dm-maya-b", workspaceId: wsId, channelId: dmMayaId, userId: mayaId, createdAt: daysAgo(4) },
      { id: "cm-dm-devon-a", workspaceId: wsId, channelId: dmDevonId, userId: alexId, createdAt: daysAgo(3) },
      { id: "cm-dm-devon-b", workspaceId: wsId, channelId: dmDevonId, userId: devonId, createdAt: daysAgo(3) },
    ],
    messages: [
      {
        id: "msg-welcome",
        channelId: generalId,
        workspaceId: wsId,
        authorId: alexId,
        parentId: null,
        body: "Welcome to **#general**! We're targeting the **Autumn launch (v2.4)** next week. Use threads to summarize updates or draft proposals directly into the Inbox — all approvals stay human-reviewed.",
        pinnedAt: daysAgo(6),
        pinnedById: alexId,
        editedAt: null,
        deletedAt: null,
        createdAt: daysAgo(6),
        updatedAt: daysAgo(6),
      },
      {
        id: "msg-general-r1",
        channelId: generalId,
        workspaceId: wsId,
        authorId: samId,
        parentId: "msg-welcome",
        body: "Love how clean the new workspace feels. Device file uploads for Docs should be ready for review shortly!",
        pinnedAt: null,
        pinnedById: null,
        editedAt: null,
        deletedAt: null,
        createdAt: daysAgo(5, 22),
        updatedAt: daysAgo(5, 22),
      },
      {
        id: "msg-general-r2",
        channelId: generalId,
        workspaceId: wsId,
        authorId: priyaId,
        parentId: "msg-welcome",
        body: "Once uploads land, I'll run through the QA checklist on Chrome, Firefox, and iOS Safari.",
        pinnedAt: null,
        pinnedById: null,
        editedAt: null,
        deletedAt: null,
        createdAt: daysAgo(5, 20),
        updatedAt: daysAgo(5, 20),
      },
      {
        id: "msg-general-standup",
        channelId: generalId,
        workspaceId: wsId,
        authorId: priyaId,
        parentId: null,
        body: "Quick reminder: Thursday launch review is at 2:00 PM UTC. Please flag any blockers on the **Board** and check your open drafts in **Inbox**.",
        pinnedAt: null,
        pinnedById: null,
        editedAt: null,
        deletedAt: null,
        createdAt: minsAgo(68),
        updatedAt: minsAgo(68),
      },
      {
        id: "msg-product-1",
        channelId: productId,
        workspaceId: wsId,
        authorId: alexId,
        parentId: null,
        body: "Partner review packet is ready for `@Jules Chen` and the pilot teams. Biggest wins to highlight: instant search filters (`in:`, `from:`, `kind:`), private channel access, and human-approved AI drafts.",
        pinnedAt: daysAgo(2),
        pinnedById: alexId,
        editedAt: null,
        deletedAt: null,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(2),
      },
      {
        id: "msg-product-r1",
        channelId: productId,
        workspaceId: wsId,
        authorId: julesId,
        parentId: "msg-product-1",
        body: "Read through the narrative — crisp and easy to follow. No jargon, straight to the value.",
        pinnedAt: null,
        pinnedById: null,
        editedAt: null,
        deletedAt: null,
        createdAt: daysAgo(1, 20),
        updatedAt: daysAgo(1, 20),
      },
      {
        id: "msg-eng-1",
        channelId: engId,
        workspaceId: wsId,
        authorId: mayaId,
        parentId: null,
        body: "Heads up: staging webhook retries are hitting 429s under burst load. I marked **Fix webhook retry backoff** as `BLOCKED` so downstream billing reconciliation automatically flags as `AT_RISK`.",
        pinnedAt: minsAgo(41),
        pinnedById: mayaId,
        editedAt: null,
        deletedAt: null,
        createdAt: minsAgo(41),
        updatedAt: minsAgo(41),
      },
      {
        id: "msg-eng-r1",
        channelId: engId,
        workspaceId: wsId,
        authorId: samId,
        parentId: "msg-eng-1",
        body: "Want me to pair on capping jittered retry intervals to 30s? We can also add a regression test.",
        pinnedAt: null,
        pinnedById: null,
        editedAt: null,
        deletedAt: null,
        createdAt: minsAgo(32),
        updatedAt: minsAgo(32),
      },
      {
        id: "msg-eng-r2",
        channelId: engId,
        workspaceId: wsId,
        authorId: mayaId,
        parentId: "msg-eng-1",
        body: "Yes please! Let's summarize this thread later and draft a follow-up task if we split out the test harness.",
        pinnedAt: null,
        pinnedById: null,
        editedAt: null,
        deletedAt: null,
        createdAt: minsAgo(24),
        updatedAt: minsAgo(24),
      },
      {
        id: "msg-design-1",
        channelId: designId,
        workspaceId: wsId,
        authorId: devonId,
        parentId: null,
        body: "Updated both light and dark liquid glass palettes so SVG wave ribbons, task cards, and selects respond immediately to theme switching without flashing.",
        pinnedAt: null,
        pinnedById: null,
        editedAt: null,
        deletedAt: null,
        createdAt: daysAgo(1),
        updatedAt: daysAgo(1),
      },
      {
        id: "msg-lead-1",
        channelId: privateId,
        workspaceId: wsId,
        authorId: alexId,
        parentId: null,
        body: "Only invited launch leads can read `#leadership`. Use **Members** to invite or remove access. Go/no-go decision happens Friday at 15:00 UTC.",
        pinnedAt: null,
        pinnedById: null,
        editedAt: null,
        deletedAt: null,
        createdAt: daysAgo(3),
        updatedAt: daysAgo(3),
      },
      {
        id: "msg-dm-sam-1",
        channelId: dmSamId,
        workspaceId: wsId,
        authorId: samId,
        parentId: null,
        body: "Hey `@Alex Morgan` — file upload validation is limited to 5 MB and safe formats (.txt, .md, .csv, .json, .pdf, images). Ready for your check!",
        pinnedAt: null,
        pinnedById: null,
        editedAt: null,
        deletedAt: null,
        createdAt: minsAgo(19),
        updatedAt: minsAgo(19),
      },
      {
        id: "msg-dm-maya-1",
        channelId: dmMayaId,
        workspaceId: wsId,
        authorId: mayaId,
        parentId: null,
        body: "I'll push the retry backoff patch this afternoon once staging rate-limit headers stabilize.",
        pinnedAt: null,
        pinnedById: null,
        editedAt: null,
        deletedAt: null,
        createdAt: minsAgo(52),
        updatedAt: minsAgo(52),
      },
      {
        id: "msg-dm-devon-1",
        channelId: dmDevonId,
        workspaceId: wsId,
        authorId: devonId,
        parentId: null,
        body: "Checked the light mode screenshots on the Board and Docs pages — contrast looks great now.",
        pinnedAt: null,
        pinnedById: null,
        editedAt: null,
        deletedAt: null,
        createdAt: daysAgo(1, 3),
        updatedAt: daysAgo(1, 3),
      },
    ],
    messageReactions: [
      { id: "react-1", workspaceId: wsId, messageId: "msg-welcome", userId: alexId, emoji: "🚀", createdAt: daysAgo(6) },
      { id: "react-2", workspaceId: wsId, messageId: "msg-welcome", userId: samId, emoji: "🚀", createdAt: daysAgo(6) },
      { id: "react-3", workspaceId: wsId, messageId: "msg-welcome", userId: priyaId, emoji: "👍", createdAt: daysAgo(5) },
      { id: "react-4", workspaceId: wsId, messageId: "msg-welcome", userId: devonId, emoji: "🎉", createdAt: daysAgo(5) },
      { id: "react-5", workspaceId: wsId, messageId: "msg-product-1", userId: julesId, emoji: "👍", createdAt: daysAgo(1) },
      { id: "react-6", workspaceId: wsId, messageId: "msg-eng-1", userId: priyaId, emoji: "👀", createdAt: minsAgo(39) },
      { id: "react-7", workspaceId: wsId, messageId: "msg-eng-1", userId: samId, emoji: "👀", createdAt: minsAgo(34) },
      { id: "react-8", workspaceId: wsId, messageId: "msg-design-1", userId: alexId, emoji: "❤️", createdAt: daysAgo(1) },
      { id: "react-9", workspaceId: wsId, messageId: "msg-design-1", userId: samId, emoji: "✅", createdAt: daysAgo(1) },
    ],
    channelReadStates: [],
    savedItems: [
      {
        id: "save-seed-1",
        workspaceId: wsId,
        userId: alexId,
        messageId: "msg-eng-1",
        documentId: null,
        note: "Track before Friday billing dry run",
        createdAt: minsAgo(35),
      },
      {
        id: "save-seed-2",
        workspaceId: wsId,
        userId: alexId,
        messageId: null,
        documentId: docBriefId,
        note: "Key launch milestones",
        createdAt: daysAgo(2),
      },
    ],
    messageMentions: [
      {
        id: "mention-seed-1",
        workspaceId: wsId,
        channelId: dmSamId,
        messageId: "msg-dm-sam-1",
        userId: alexId,
        readAt: null,
        createdAt: minsAgo(19),
      },
      {
        id: "mention-seed-2",
        workspaceId: wsId,
        channelId: productId,
        messageId: "msg-product-1",
        userId: julesId,
        readAt: null,
        createdAt: daysAgo(2),
      },
    ],
    reminders: [
      {
        id: "rem-seed-1",
        workspaceId: wsId,
        userId: alexId,
        channelId: engId,
        messageId: "msg-eng-1",
        text: "Check webhook retry backoff fix with Maya",
        dueAt: daysAhead(1),
        notifiedAt: null,
        completedAt: null,
        createdAt: minsAgo(30),
      },
    ],
    customEmojis: [],
    authTokens: [],
    outgoingWebhooks: [],
    webhookDeliveries: [],
    botTokens: [],
    userSessions: [],
  };
}

function getStore(): SandboxStore {
  if (!globalForDemo.meridianDemoStore) {
    globalForDemo.meridianDemoStore = createInitialStore();
  }
  return globalForDemo.meridianDemoStore;
}

export function resetSandboxData(): void {
  globalForDemo.meridianDemoStore = createInitialStore();
}

function matchScalar(value: unknown, condition: unknown): boolean {
  if (condition === undefined) return true;
  if (condition === null) return value === null || value === undefined;
  if (typeof condition !== "object" || condition instanceof Date) {
    if (value instanceof Date && condition instanceof Date) {
      return value.getTime() === condition.getTime();
    }
    return value === condition;
  }
  const op = condition as Record<string, unknown>;
  if ("in" in op && Array.isArray(op.in)) return op.in.includes(value);
  if ("not" in op) return !matchScalar(value, op.not);
  if ("gt" in op) {
    const a = value instanceof Date ? value.getTime() : Number(value);
    const b = op.gt instanceof Date ? op.gt.getTime() : Number(op.gt);
    return a > b;
  }
  if ("gte" in op) {
    const a = value instanceof Date ? value.getTime() : Number(value);
    const b = op.gte instanceof Date ? op.gte.getTime() : Number(op.gte);
    return a >= b;
  }
  if ("lt" in op) {
    const a = value instanceof Date ? value.getTime() : Number(value);
    const b = op.lt instanceof Date ? op.lt.getTime() : Number(op.lt);
    return a < b;
  }
  if ("lte" in op) {
    const a = value instanceof Date ? value.getTime() : Number(value);
    const b = op.lte instanceof Date ? op.lte.getTime() : Number(op.lte);
    return a <= b;
  }
  if ("contains" in op && typeof op.contains === "string") {
    if (typeof value !== "string") return false;
    return op.mode === "insensitive"
      ? value.toLowerCase().includes(op.contains.toLowerCase())
      : value.includes(op.contains);
  }
  return true;
}

function relationValue(table: string, row: Row, key: string, store: SandboxStore): unknown {
  if (table === "memberships" && key === "workspace") {
    return store.workspaces.find((w) => w.id === row.workspaceId) ?? null;
  }
  if (table === "memberships" && key === "user") {
    return store.users.find((u) => u.id === row.userId) ?? null;
  }
  if (table === "taskDependencies" && key === "blockerTask") {
    return store.tasks.find((t) => t.id === row.blockerTaskId) ?? null;
  }
  if (table === "taskDependencies" && key === "blockedTask") {
    return store.tasks.find((t) => t.id === row.blockedTaskId) ?? null;
  }
  if (table === "documentChunks" && key === "document") {
    return store.workspaceDocuments.find((d) => d.id === row.documentId) ?? null;
  }
  if (table === "messages" && key === "author") {
    return store.users.find((u) => u.id === row.authorId) ?? null;
  }
  if (table === "messages" && key === "channel") {
    return store.channels.find((c) => c.id === row.channelId) ?? null;
  }
  if (table === "channelMembers" && key === "user") {
    return store.users.find((u) => u.id === row.userId) ?? null;
  }
  if (table === "channelMembers" && key === "channel") {
    return store.channels.find((c) => c.id === row.channelId) ?? null;
  }
  if (table === "messageReactions" && key === "user") {
    return store.users.find((u) => u.id === row.userId) ?? null;
  }
  if (table === "messageReactions" && key === "message") {
    return store.messages.find((m) => m.id === row.messageId) ?? null;
  }
  if (table === "savedItems" && key === "message") {
    return row.messageId ? (store.messages.find((m) => m.id === row.messageId) ?? null) : null;
  }
  if (table === "savedItems" && key === "document") {
    return row.documentId ? (store.workspaceDocuments.find((d) => d.id === row.documentId) ?? null) : null;
  }
  if (table === "messageMentions" && key === "message") {
    return store.messages.find((m) => m.id === row.messageId) ?? null;
  }
  if (table === "messageMentions" && key === "user") {
    return store.users.find((u) => u.id === row.userId) ?? null;
  }
  if (table === "userSessions" && key === "user") {
    return store.users.find((u) => u.id === row.userId) ?? null;
  }
  if (table === "documentSnapshots" && key === "author") {
    return store.users.find((u) => u.id === row.authorId) ?? null;
  }
  if (table === "documentSnapshots" && key === "document") {
    return store.workspaceDocuments.find((d) => d.id === row.documentId) ?? null;
  }
  if (table === "documentUpdates" && key === "document") {
    return store.workspaceDocuments.find((d) => d.id === row.documentId) ?? null;
  }
  if (table === "webhookDeliveries" && key === "webhook") {
    return store.outgoingWebhooks.find((w) => w.id === row.webhookId) ?? null;
  }
  if (table === "reminders" && key === "user") {
    return store.users.find((u) => u.id === row.userId) ?? null;
  }
  return undefined;
}

function matchWhere(table: string, row: Row, where: Row | undefined, store: SandboxStore): boolean {
  if (!where) return true;
  for (const [key, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    if (key === "OR" && Array.isArray(cond)) {
      if (!cond.some((sub) => matchWhere(table, row, sub as Row, store))) return false;
      continue;
    }
    if (key === "AND" && Array.isArray(cond)) {
      if (!cond.every((sub) => matchWhere(table, row, sub as Row, store))) return false;
      continue;
    }
    // Compound unique keys
    if (key === "workspaceId_userId" && typeof cond === "object" && cond !== null) {
      const c = cond as Row;
      if (row.workspaceId !== c.workspaceId || row.userId !== c.userId) return false;
      continue;
    }
    if (key === "workspaceId_slug" && typeof cond === "object" && cond !== null) {
      const c = cond as Row;
      if (row.workspaceId !== c.workspaceId || row.slug !== c.slug) return false;
      continue;
    }
    if (key === "workspaceId_contentHash" && typeof cond === "object" && cond !== null) {
      const c = cond as Row;
      if (row.workspaceId !== c.workspaceId || row.contentHash !== c.contentHash) return false;
      continue;
    }
    if (key === "workspaceId_idempotencyKey" && typeof cond === "object" && cond !== null) {
      const c = cond as Row;
      if (row.workspaceId !== c.workspaceId || row.idempotencyKey !== c.idempotencyKey) return false;
      continue;
    }
    if (key === "blockerTaskId_blockedTaskId" && typeof cond === "object" && cond !== null) {
      const c = cond as Row;
      if (row.blockerTaskId !== c.blockerTaskId || row.blockedTaskId !== c.blockedTaskId) return false;
      continue;
    }
    if (key === "channelId_userId" && typeof cond === "object" && cond !== null) {
      const c = cond as Row;
      if (row.channelId !== c.channelId || row.userId !== c.userId) return false;
      continue;
    }
    if (key === "messageId_userId_emoji" && typeof cond === "object" && cond !== null) {
      const c = cond as Row;
      if (row.messageId !== c.messageId || row.userId !== c.userId || row.emoji !== c.emoji) return false;
      continue;
    }
    if (key === "userId_messageId" && typeof cond === "object" && cond !== null) {
      const c = cond as Row;
      if (row.userId !== c.userId || row.messageId !== c.messageId) return false;
      continue;
    }
    if (key === "userId_documentId" && typeof cond === "object" && cond !== null) {
      const c = cond as Row;
      if (row.userId !== c.userId || row.documentId !== c.documentId) return false;
      continue;
    }
    if (key === "messageId_userId" && typeof cond === "object" && cond !== null) {
      const c = cond as Row;
      if (row.messageId !== c.messageId || row.userId !== c.userId) return false;
      continue;
    }
    if (key === "workspaceId_shortcode" && typeof cond === "object" && cond !== null) {
      const c = cond as Row;
      if (row.workspaceId !== c.workspaceId || row.shortcode !== c.shortcode) return false;
      continue;
    }
    if (key === "documentId_docVersion" && typeof cond === "object" && cond !== null) {
      const c = cond as Row;
      if (row.documentId !== c.documentId || row.docVersion !== c.docVersion) return false;
      continue;
    }
    if (key === "documentId_snapshotSeq" && typeof cond === "object" && cond !== null) {
      const c = cond as Row;
      if (row.documentId !== c.documentId || row.snapshotSeq !== c.snapshotSeq) return false;
      continue;
    }
    if (table === "channels" && key === "members" && typeof cond === "object" && cond !== null) {
      const filter = cond as { some?: Row; every?: Row; none?: Row };
      const members = store.channelMembers.filter((cm) => cm.channelId === row.id);
      if (filter.some && !members.some((cm) => matchWhere("channelMembers", cm, filter.some, store))) {
        return false;
      }
      if (filter.none && members.some((cm) => matchWhere("channelMembers", cm, filter.none, store))) {
        return false;
      }
      continue;
    }

    const rel = relationValue(table, row, key, store);
    if (rel !== undefined && typeof cond === "object" && cond !== null && !(cond instanceof Date)) {
      const relTable =
        key === "workspace"
          ? "workspaces"
          : key === "user" || key === "author"
            ? "users"
            : key === "blockerTask" || key === "blockedTask"
              ? "tasks"
              : key === "document"
                ? "workspaceDocuments"
                : key === "channel"
                  ? "channels"
                  : "";
      if (!rel || !matchWhere(relTable, rel as Row, cond as Row, store)) return false;
      continue;
    }

    if (!matchScalar(row[key], cond)) return false;
  }
  return true;
}

function compareValues(a: unknown, b: unknown, dir: "asc" | "desc"): number {
  const mult = dir === "desc" ? -1 : 1;
  if (a === b) return 0;
  if (a === null || a === undefined) return 1 * mult;
  if (b === null || b === undefined) return -1 * mult;
  if (a instanceof Date && b instanceof Date) return (a.getTime() - b.getTime()) * mult;
  if (typeof a === "number" && typeof b === "number") return (a - b) * mult;
  return String(a).localeCompare(String(b)) * mult;
}

function sortRows(table: string, rows: Row[], orderBy: unknown, store: SandboxStore): Row[] {
  if (!orderBy) return rows;
  const list = Array.isArray(orderBy) ? orderBy : [orderBy];
  return [...rows].sort((a, b) => {
    for (const item of list as Row[]) {
      const [key, val] = Object.entries(item)[0] ?? [];
      if (!key) continue;
      if (typeof val === "object" && val !== null) {
        const [subKey, subDir] = Object.entries(val as Row)[0] ?? [];
        const relA = relationValue(table, a, key, store) as Row | null;
        const relB = relationValue(table, b, key, store) as Row | null;
        const diff = compareValues(relA?.[subKey], relB?.[subKey], subDir === "desc" ? "desc" : "asc");
        if (diff !== 0) return diff;
      } else {
        const diff = compareValues(a[key], b[key], val === "desc" ? "desc" : "asc");
        if (diff !== 0) return diff;
      }
    }
    return 0;
  });
}

function projectRow(
  table: string,
  row: Row,
  args: { select?: Row; include?: Row } | undefined,
  store: SandboxStore,
): Row {
  const out: Row = { ...row };
  const include = args?.include;
  const select = args?.select;

  const hydrateKey = (key: string, spec: unknown): unknown => {
    if (key === "_count" && typeof spec === "object" && spec !== null) {
      const sel = (spec as { select?: Row }).select ?? {};
      const counts: Row = {};
      if ("messages" in sel && table === "channels") {
        const where = (sel.messages as { where?: Row } | true) === true ? undefined : (sel.messages as { where?: Row }).where;
        counts.messages = store.messages.filter(
          (m) => m.channelId === row.id && matchWhere("messages", m, where, store),
        ).length;
      }
      if ("replies" in sel && table === "messages") {
        const where = (sel.replies as { where?: Row } | true) === true ? undefined : (sel.replies as { where?: Row }).where;
        counts.replies = store.messages.filter(
          (m) => m.parentId === row.id && matchWhere("messages", m, where, store),
        ).length;
      }
      if ("chunks" in sel && table === "workspaceDocuments") {
        counts.chunks = store.documentChunks.filter((c) => c.documentId === row.id).length;
      }
      if ("members" in sel && table === "channels") {
        counts.members = store.channelMembers.filter((cm) => cm.channelId === row.id).length;
      }
      return counts;
    }
    if (table === "channels" && key === "members") {
      const rows = store.channelMembers.filter((cm) => cm.channelId === row.id);
      return rows.map((r) => projectRow("channelMembers", r, spec === true ? undefined : (spec as { select?: Row; include?: Row }), store));
    }
    if (table === "channels" && key === "readStates") {
      const s = spec === true ? {} : (spec as { select?: Row; include?: Row; where?: Row });
      const rows = store.channelReadStates.filter(
        (rs) => rs.channelId === row.id && matchWhere("channelReadStates", rs, s.where, store),
      );
      return rows.map((r) => projectRow("channelReadStates", r, s, store));
    }
    if (table === "messages" && key === "reactions") {
      const s = spec === true ? {} : (spec as { select?: Row; include?: Row; where?: Row });
      const rows = store.messageReactions.filter(
        (mr) => mr.messageId === row.id && matchWhere("messageReactions", mr, s.where, store),
      );
      return rows.map((r) => projectRow("messageReactions", r, s, store));
    }
    if (table === "tasks" && key === "blockers") {
      const rows = store.taskDependencies.filter((d) => d.blockedTaskId === row.id);
      return rows.map((r) => projectRow("taskDependencies", r, spec === true ? undefined : (spec as { select?: Row; include?: Row }), store));
    }
    if (table === "tasks" && key === "blocking") {
      const rows = store.taskDependencies.filter((d) => d.blockerTaskId === row.id);
      return rows.map((r) => projectRow("taskDependencies", r, spec === true ? undefined : (spec as { select?: Row; include?: Row }), store));
    }
    if (table === "workspaceDocuments" && key === "chunks") {
      const s = spec === true ? {} : (spec as { orderBy?: unknown; take?: number; select?: Row });
      let rows = store.documentChunks.filter((c) => c.documentId === row.id);
      rows = sortRows("documentChunks", rows, s.orderBy, store);
      if (typeof s.take === "number") rows = rows.slice(0, s.take);
      return rows.map((r) => projectRow("documentChunks", r, s.select ? { select: s.select } : undefined, store));
    }
    const rel = relationValue(table, row, key, store);
    if (rel && typeof rel === "object") {
      const relTable =
        key === "workspace"
          ? "workspaces"
          : key === "user" || key === "author"
            ? "users"
            : key === "document"
              ? "workspaceDocuments"
              : key === "channel"
                ? "channels"
                : key === "message"
                  ? "messages"
                  : "";
      return projectRow(relTable, rel as Row, spec === true ? undefined : (spec as { select?: Row; include?: Row }), store);
    }
    return row[key];
  };

  if (select) {
    const picked: Row = {};
    for (const [k, v] of Object.entries(select)) {
      if (!v) continue;
      picked[k] = hydrateKey(k, v);
    }
    return picked;
  }

  if (include) {
    for (const [k, v] of Object.entries(include)) {
      if (!v) continue;
      out[k] = hydrateKey(k, v);
    }
  }
  return out;
}

function applyDataPatch(existing: Row, data: Row): Row {
  const next: Row = { ...existing };
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    if (
      typeof v === "object" &&
      v !== null &&
      !(v instanceof Date) &&
      "increment" in v &&
      typeof (v as { increment: unknown }).increment === "number"
    ) {
      next[k] = (Number(next[k] ?? 0)) + (v as { increment: number }).increment;
    } else {
      next[k] = v;
    }
  }
  if ("updatedAt" in existing && !("updatedAt" in data)) {
    next.updatedAt = new Date();
  }
  return next;
}

function duplicateError(message = "Unique constraint violation"): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = "P2002";
  return err;
}

function makeDelegate(table: keyof SandboxStore) {
  return {
    async findMany(args?: { where?: Row; orderBy?: unknown; take?: number; skip?: number; select?: Row; include?: Row }) {
      const store = getStore();
      let rows = store[table].filter((r) => matchWhere(table, r, args?.where, store));
      rows = sortRows(table, rows, args?.orderBy, store);
      if (typeof args?.skip === "number" && args.skip > 0) rows = rows.slice(args.skip);
      if (typeof args?.take === "number") rows = rows.slice(0, args.take);
      return rows.map((r) => projectRow(table, r, args, store));
    },
    async findFirst(args?: { where?: Row; orderBy?: unknown; select?: Row; include?: Row }) {
      const store = getStore();
      let rows = store[table].filter((r) => matchWhere(table, r, args?.where, store));
      rows = sortRows(table, rows, args?.orderBy, store);
      return rows[0] ? projectRow(table, rows[0], args, store) : null;
    },
    async findUnique(args: { where: Row; select?: Row; include?: Row }) {
      const store = getStore();
      const row = store[table].find((r) => matchWhere(table, r, args.where, store));
      return row ? projectRow(table, row, args, store) : null;
    },
    async findUniqueOrThrow(args: { where: Row; select?: Row; include?: Row }) {
      const store = getStore();
      const row = store[table].find((r) => matchWhere(table, r, args.where, store));
      if (!row) throw new Error(`Record not found in ${table}`);
      return projectRow(table, row, args, store);
    },
    async count(args?: { where?: Row }) {
      const store = getStore();
      return store[table].filter((r) => matchWhere(table, r, args?.where, store)).length;
    },
    async aggregate(args?: { where?: Row; _count?: Row; _sum?: Row }) {
      const store = getStore();
      const rows = store[table].filter((r) => matchWhere(table, r, args?.where, store));
      const out: Row = {};
      if (args?._count) {
        const c: Row = {};
        for (const k of Object.keys(args._count)) c[k] = rows.length;
        out._count = c;
      }
      if (args?._sum) {
        const s: Row = {};
        for (const k of Object.keys(args._sum)) {
          s[k] = rows.reduce((acc, r) => acc + (typeof r[k] === "number" ? (r[k] as number) : 0), 0);
        }
        out._sum = s;
      }
      return out;
    },
    async create(args: { data: Row; select?: Row; include?: Row }) {
      const store = getStore();
      const now = new Date();
      const data = { ...args.data };
      const nestedChunks =
        table === "workspaceDocuments" &&
        data.chunks &&
        typeof data.chunks === "object" &&
        "create" in (data.chunks as Row)
          ? ((data.chunks as { create: Row[] }).create ?? [])
          : null;
      if (nestedChunks) delete data.chunks;

      if (table === "channels") {
        if (store.channels.some((c) => c.workspaceId === data.workspaceId && c.slug === data.slug)) {
          throw duplicateError("Channel slug already exists");
        }
      }
      if (table === "workspaceDocuments") {
        if (store.workspaceDocuments.some((d) => d.workspaceId === data.workspaceId && d.contentHash === data.contentHash)) {
          throw duplicateError("Document hash already exists");
        }
      }
      if (table === "agentProposals") {
        if (store.agentProposals.some((p) => p.workspaceId === data.workspaceId && p.idempotencyKey === data.idempotencyKey)) {
          throw duplicateError("Proposal idempotencyKey already exists");
        }
      }

      const cleanData: Row = {};
      for (const [k, v] of Object.entries(data)) {
        if (v !== undefined) cleanData[k] = v;
      }

      const row: Row = {
        id: typeof cleanData.id === "string" ? cleanData.id : randomUUID(),
        description: table === "tasks" || table === "channels" ? "" : undefined,
        topic: table === "channels" ? "" : undefined,
        canvas: table === "channels" ? "" : undefined,
        isAnnouncement: table === "channels" ? false : undefined,
        readOnlyForViewers: table === "channels" ? true : undefined,
        retentionDays: table === "channels" || table === "workspaces" ? null : undefined,
        archivedAt: table === "channels" ? null : undefined,
        isModerator: table === "channelMembers" ? false : undefined,
        riskState: table === "tasks" ? "NORMAL" : undefined,
        version: table === "tasks" ? 1 : undefined,
        totpEnabled: table === "users" ? false : undefined,
        sessionVersion: table === "users" ? 1 : undefined,
        isPrivate: table === "channels" ? false : undefined,
        isDirect: table === "channels" ? false : undefined,
        parentId: table === "messages" ? null : undefined,
        forwardedFromId: table === "messages" ? null : undefined,
        forwardedAuthorName: table === "messages" ? null : undefined,
        forwardedChannelName: table === "messages" ? null : undefined,
        deliverAt: table === "messages" ? null : undefined,
        deliveredAt: table === "messages" ? null : undefined,
        pinnedAt: table === "messages" ? null : undefined,
        pinnedById: table === "messages" ? null : undefined,
        editedAt: table === "messages" ? null : undefined,
        deletedAt: table === "messages" ? null : undefined,
        readAt: table === "messageMentions" ? null : undefined,
        notifiedAt: table === "reminders" ? null : undefined,
        completedAt: table === "reminders" ? null : undefined,
        usedAt: table === "authTokens" ? null : undefined,
        revokedAt: table === "userSessions" || table === "botTokens" ? null : undefined,
        isActive: table === "outgoingWebhooks" ? true : undefined,
        lastStatus: table === "outgoingWebhooks" ? null : undefined,
        lastTriggeredAt: table === "outgoingWebhooks" ? null : undefined,
        lastUsedAt: table === "botTokens" ? null : undefined,
        beforeJson: table === "auditEvents" ? null : undefined,
        afterJson: table === "auditEvents" ? null : undefined,
        actorId: table === "auditEvents" ? null : undefined,
        proposalId: table === "auditEvents" ? null : undefined,
        userAgent: table === "auditEvents" || table === "userSessions" ? null : undefined,
        ipHash: table === "auditEvents" || table === "userSessions" ? null : undefined,
        source: table === "workspaceDocuments" ? null : undefined,
        channelId: table === "workspaceDocuments" ? null : undefined,
        fileName: table === "workspaceDocuments" ? null : undefined,
        mimeType: table === "workspaceDocuments" ? null : undefined,
        fileSize: table === "workspaceDocuments" ? null : undefined,
        fileData: table === "workspaceDocuments" ? null : undefined,
        storageKey: table === "workspaceDocuments" || table === "customEmojis" ? null : undefined,
        storageProvider: table === "workspaceDocuments" || table === "customEmojis" ? null : undefined,
        thumbnailKey: table === "workspaceDocuments" ? null : undefined,
        scanStatus: table === "workspaceDocuments" || table === "customEmojis" ? "VERIFIED" : undefined,
        scanDetail: table === "workspaceDocuments" ? null : undefined,
        scannedAt: table === "workspaceDocuments" ? null : undefined,
        collaborativeContent: table === "workspaceDocuments" ? null : undefined,
        docVersion: table === "workspaceDocuments" ? 1 : undefined,
        snapshotSeq: table === "workspaceDocuments" ? 0 : undefined,
        indexedDocVersion: table === "workspaceDocuments" ? 0 : undefined,
        indexedEmbeddingModel: table === "workspaceDocuments" ? null : undefined,
        indexedEmbeddingDims: table === "workspaceDocuments" ? null : undefined,
        indexingStatus: table === "workspaceDocuments" ? "IDLE" : undefined,
        totpKeyVersion: table === "users" ? 1 : undefined,
        keyVersion: table === "workspaceAiConfigs" || table === "outgoingWebhooks" ? 1 : undefined,
        embeddingProvider: table === "workspaceAiConfigs" ? null : undefined,
        embeddingModel: table === "workspaceAiConfigs" ? null : undefined,
        embeddingDims: table === "workspaceAiConfigs" ? null : undefined,
        embeddingCompatibility: table === "workspaceAiConfigs" ? "lexical_fallback" : undefined,
        embeddingWarning: table === "workspaceAiConfigs" ? null : undefined,
        monthlyTokenBudget: table === "workspaceAiConfigs" ? null : undefined,
        dailyTokenBudget: table === "workspaceAiConfigs" ? null : undefined,
        enforceBudget: table === "workspaceAiConfigs" ? false : undefined,
        previousSecretEnc: table === "outgoingWebhooks" ? null : undefined,
        previousSecretIv: table === "outgoingWebhooks" ? null : undefined,
        previousSecretAuthTag: table === "outgoingWebhooks" ? null : undefined,
        previousKeyVersion: table === "outgoingWebhooks" ? null : undefined,
        secretRotatedAt: table === "outgoingWebhooks" ? null : undefined,
        attempt: table === "webhookDeliveries" ? 0 : undefined,
        maxAttempts: table === "webhookDeliveries" ? 5 : undefined,
        status: table === "tasks" ? "TODO" : table === "agentProposals" || table === "webhookDeliveries" ? "PENDING" : undefined,
        dueAt: table === "tasks" ? null : undefined,
        ownerId: table === "tasks" ? null : undefined,
        projectId: table === "tasks" ? null : undefined,
        decidedAt: table === "agentProposals" ? null : undefined,
        createdAt: now,
        lastSeenAt: table === "userSessions" ? now : undefined,
        updatedAt:
          table === "tasks" ||
          table === "messages" ||
          table === "workspaceAiConfigs" ||
          table === "workspaceDocuments" ||
          table === "webhookDeliveries"
            ? now
            : undefined,
        ...cleanData,
      };
      for (const k of Object.keys(row)) {
        if (row[k] === undefined) delete row[k];
      }
      store[table].push(row);

      if (nestedChunks) {
        for (const chunk of nestedChunks) {
          store.documentChunks.push({
            id: randomUUID(),
            documentId: row.id,
            sectionTitle: null,
            headingPath: [],
            parentChunkId: null,
            tokenCount: 0,
            embedding: null,
            embeddingModel: null,
            embeddingDims: null,
            ...chunk,
          });
        }
      }
      return projectRow(table, row, args, store);
    },
    async update(args: { where: Row; data: Row; select?: Row; include?: Row }) {
      const store = getStore();
      const idx = store[table].findIndex((r) => matchWhere(table, r, args.where, store));
      if (idx === -1) throw new Error(`Record not found in ${table}`);
      const data = { ...args.data };
      const nestedChunks =
        table === "workspaceDocuments" &&
        data.chunks &&
        typeof data.chunks === "object" &&
        "create" in (data.chunks as Row)
          ? ((data.chunks as { create: Row[] }).create ?? [])
          : null;
      if (nestedChunks) delete data.chunks;
      store[table][idx] = applyDataPatch(store[table][idx], data);
      if (nestedChunks) {
        const docId = store[table][idx].id;
        for (const chunk of nestedChunks) {
          store.documentChunks.push({
            id: randomUUID(),
            documentId: docId,
            sectionTitle: null,
            headingPath: [],
            parentChunkId: null,
            tokenCount: 0,
            embedding: null,
            embeddingModel: null,
            embeddingDims: null,
            ...chunk,
          });
        }
      }
      return projectRow(table, store[table][idx], args, store);
    },
    async updateMany(args: { where?: Row; data: Row }) {
      const store = getStore();
      let count = 0;
      store[table] = store[table].map((r) => {
        if (matchWhere(table, r, args.where, store)) {
          count += 1;
          return applyDataPatch(r, args.data);
        }
        return r;
      });
      return { count };
    },
    async upsert(args: { where: Row; create: Row; update: Row; select?: Row; include?: Row }) {
      const store = getStore();
      const idx = store[table].findIndex((r) => matchWhere(table, r, args.where, store));
      if (idx !== -1) {
        store[table][idx] = applyDataPatch(store[table][idx], args.update);
        return projectRow(table, store[table][idx], args, store);
      }
      const delegate = makeDelegate(table);
      return delegate.create({ data: args.create, select: args.select, include: args.include });
    },
    async delete(args: { where: Row }) {
      const store = getStore();
      const idx = store[table].findIndex((r) => matchWhere(table, r, args.where, store));
      if (idx === -1) throw new Error(`Record not found in ${table}`);
      const [removed] = store[table].splice(idx, 1);
      return removed;
    },
    async deleteMany(args?: { where?: Row }) {
      const store = getStore();
      const before = store[table].length;
      store[table] = store[table].filter((r) => !matchWhere(table, r, args?.where, store));
      return { count: before - store[table].length };
    },
  };
}

export function createSandboxPrisma(): PrismaClient {
  const client = {
    user: makeDelegate("users"),
    workspace: makeDelegate("workspaces"),
    membership: makeDelegate("memberships"),
    project: makeDelegate("projects"),
    task: makeDelegate("tasks"),
    taskDependency: makeDelegate("taskDependencies"),
    workspaceDocument: makeDelegate("workspaceDocuments"),
    documentChunk: makeDelegate("documentChunks"),
    documentUpdate: makeDelegate("documentUpdates"),
    documentSnapshot: makeDelegate("documentSnapshots"),
    agentProposal: makeDelegate("agentProposals"),
    auditEvent: makeDelegate("auditEvents"),
    workspaceAiConfig: makeDelegate("workspaceAiConfigs"),
    aiUsageLog: makeDelegate("aiUsageLogs"),
    channel: makeDelegate("channels"),
    channelMember: makeDelegate("channelMembers"),
    message: makeDelegate("messages"),
    messageReaction: makeDelegate("messageReactions"),
    channelReadState: makeDelegate("channelReadStates"),
    savedItem: makeDelegate("savedItems"),
    messageMention: makeDelegate("messageMentions"),
    reminder: makeDelegate("reminders"),
    customEmoji: makeDelegate("customEmojis"),
    authToken: makeDelegate("authTokens"),
    outgoingWebhook: makeDelegate("outgoingWebhooks"),
    webhookDelivery: makeDelegate("webhookDeliveries"),
    botToken: makeDelegate("botTokens"),
    userSession: makeDelegate("userSessions"),
    async $transaction<T>(
      fnOrOps: ((tx: PrismaClient) => Promise<T>) | Array<Promise<unknown>>,
    ): Promise<T> {
      if (Array.isArray(fnOrOps)) {
        return Promise.all(fnOrOps) as unknown as Promise<T>;
      }
      return fnOrOps(client as unknown as PrismaClient);
    },
    async $disconnect() {
      return undefined;
    },
  };
  return client as unknown as PrismaClient;
}
