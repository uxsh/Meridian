import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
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
