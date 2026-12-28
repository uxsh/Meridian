import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { extractAuditRequestMeta } from "@/lib/audit";
import { getAccessibleChannel } from "@/lib/channel-access";
import { formatBoardMarkdown, formatChannelMarkdown, rowsToCsv } from "@/lib/csv";
import { prisma } from "@/lib/prisma";
import { requireRole, requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const url = new URL(request.url);
    const format = (url.searchParams.get("format") ?? "json").toLowerCase();
    const scope = (url.searchParams.get("scope") ?? "workspace").toLowerCase();
    const channelSlug = url.searchParams.get("channel") ?? "";
    const meta = extractAuditRequestMeta(request);

    if (scope === "channel" && channelSlug) {
      const { user, workspace } = await requireWorkspace(slug);
      const channel = await getAccessibleChannel(workspace.id, channelSlug, user.id);
      const messages = await prisma.message.findMany({
        where: {
          workspaceId: workspace.id,
          channelId: channel.id,
          deletedAt: null,
          OR: [{ deliverAt: null }, { deliveredAt: { not: null } }],
        },
        orderBy: { createdAt: "asc" },
        include: { author: { select: { displayName: true } } },
      });

      await prisma.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: "CHANNEL_EXPORTED",
          userAgent: meta.userAgent,
          ipHash: meta.ipHash,
          afterJson: { channelSlug: channel.slug, format, messages: messages.length },
        },
      });

      if (format === "md" || format === "markdown") {
        const md = formatChannelMarkdown({
          workspaceName: workspace.name,
          channelName: channel.name,
          topic: channel.topic || undefined,
          messages: messages.map((m) => ({
            authorName: m.author.displayName,
            body: m.body,
            createdAt: m.createdAt.toISOString(),
            parentId: m.parentId,
          })),
        });
        return new Response(md, {
          headers: {
            "content-type": "text/markdown; charset=utf-8",
            "content-disposition": `attachment; filename="${workspace.slug}-${channel.slug}.md"`,
          },
        });
      }

      const csv = rowsToCsv(
        ["id", "createdAt", "author", "parentId", "body"],
        messages.map((m) => [
          m.id,
          m.createdAt.toISOString(),
          m.author.displayName,
          m.parentId ?? "",
          m.body,
        ]),
      );
      return new Response(csv, {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="${workspace.slug}-${channel.slug}.csv"`,
        },
      });
    }

    if (scope === "board") {
      const { user, workspace } = await requireWorkspace(slug);
      const [tasks, members] = await Promise.all([
        prisma.task.findMany({
          where: { workspaceId: workspace.id },
          orderBy: [{ status: "asc" }, { createdAt: "asc" }],
        }),
        prisma.membership.findMany({
          where: { workspaceId: workspace.id },
          include: { user: { select: { id: true, displayName: true } } },
        }),
      ]);
      const nameById = new Map(members.map((m) => [m.user.id, m.user.displayName]));

      await prisma.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: user.id,
          requestId,
          action: "BOARD_EXPORTED",
          userAgent: meta.userAgent,
          ipHash: meta.ipHash,
          afterJson: { format, tasks: tasks.length },
        },
      });

      if (format === "md" || format === "markdown") {
        const md = formatBoardMarkdown({
          workspaceName: workspace.name,
          tasks: tasks.map((t) => ({
            title: t.title,
            status: t.status,
            riskState: t.riskState,
            ownerName: t.ownerId ? (nameById.get(t.ownerId) ?? "") : "",
            dueAt: t.dueAt?.toISOString() ?? null,
            description: t.description ?? "",
          })),
        });
        return new Response(md, {
          headers: {
            "content-type": "text/markdown; charset=utf-8",
            "content-disposition": `attachment; filename="${workspace.slug}-board.md"`,
          },
        });
      }

      const csv = rowsToCsv(
        ["id", "title", "status", "riskState", "owner", "dueAt", "description"],
        tasks.map((t) => [
          t.id,
          t.title,
          t.status,
          t.riskState,
          t.ownerId ? (nameById.get(t.ownerId) ?? "") : "",
          t.dueAt?.toISOString() ?? "",
          t.description ?? "",
        ]),
      );
      return new Response(csv, {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="${workspace.slug}-board.csv"`,
        },
      });
    }

    const { user, workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);

    const [
      members,
      channels,
      channelMembers,
      messages,
      reactions,
      tasks,
      dependencies,
      documents,
      proposals,
      auditEvents,
    ] = await Promise.all([
      prisma.membership.findMany({
        where: { workspaceId: workspace.id },
        include: { user: { select: { id: true, email: true, displayName: true } } },
      }),
      prisma.channel.findMany({ where: { workspaceId: workspace.id } }),
      prisma.channelMember.findMany({ where: { workspaceId: workspace.id } }),
      prisma.message.findMany({
        where: { workspaceId: workspace.id, deletedAt: null },
        orderBy: { createdAt: "asc" },
      }),
      prisma.messageReaction.findMany({ where: { workspaceId: workspace.id } }),
      prisma.task.findMany({ where: { workspaceId: workspace.id } }),
      prisma.taskDependency.findMany({
        where: {
          blockerTask: { workspaceId: workspace.id },
          blockedTask: { workspaceId: workspace.id },
        },
      }),
      prisma.workspaceDocument.findMany({
        where: { workspaceId: workspace.id },
        select: {
          id: true,
          workspaceId: true,
          title: true,
          kind: true,
          source: true,
          fileName: true,
          mimeType: true,
          fileSize: true,
          contentHash: true,
          createdAt: true,
          chunks: { orderBy: { ordinal: "asc" } },
        },
      }),
      prisma.agentProposal.findMany({ where: { workspaceId: workspace.id } }),
      prisma.auditEvent.findMany({
        where: { workspaceId: workspace.id },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    await prisma.auditEvent.create({
      data: {
        workspaceId: workspace.id,
        actorType: "USER",
        actorId: user.id,
        requestId,
        action: "WORKSPACE_EXPORTED",
        userAgent: meta.userAgent,
        ipHash: meta.ipHash,
        afterJson: {
          channels: channels.length,
          messages: messages.length,
          tasks: tasks.length,
          documents: documents.length,
        },
      },
    });

    const payload = {
      exportedAt: new Date().toISOString(),
      workspace: {
        id: workspace.id,
        name: workspace.name,
        slug: workspace.slug,
      },
      members: members.map((m) => ({
        userId: m.user.id,
        email: m.user.email,
        displayName: m.user.displayName,
        role: m.role,
      })),
      channels,
      channelMembers,
      messages,
      reactions,
      tasks,
      dependencies,
      documents,
      proposals,
      auditEvents,
    };

    return new Response(JSON.stringify(payload, null, 2), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="meridian-${workspace.slug}-export.json"`,
      },
    });
  });
}
