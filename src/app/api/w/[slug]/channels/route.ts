import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { slugifyChannelName } from "@/lib/channels";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireRole, requireWorkspace } from "@/lib/tenant";
import { channelCreateSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireWorkspace(slug);
    const channels = await prisma.channel.findMany({
      where: { workspaceId: workspace.id },
      orderBy: [{ createdAt: "asc" }],
      include: {
        _count: {
          select: { messages: { where: { parentId: null } } },
        },
      },
    });
    return Response.json({
      channels: channels.map((channel) => ({
        id: channel.id,
        name: channel.name,
        slug: channel.slug,
        description: channel.description,
        isPrivate: channel.isPrivate,
        createdAt: channel.createdAt.toISOString(),
        messageCount: channel._count.messages,
      })),
    });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user, workspace } = await requireRole(slug, [
      WorkspaceRole.ADMIN,
      WorkspaceRole.MEMBER,
    ]);
    const body: unknown = await request.json();
    const input = channelCreateSchema.parse(body);
    const channelSlug = slugifyChannelName(input.name);
    if (!channelSlug) {
      throw new HttpError(400, "Channel name must contain letters or numbers");
    }

    try {
      const channel = await prisma.$transaction(async (tx) => {
        const created = await tx.channel.create({
          data: {
            workspaceId: workspace.id,
            name: input.name,
            slug: channelSlug,
            description: input.description ?? "",
            isPrivate: Boolean(input.isPrivate),
            createdById: user.id,
          },
        });
        await tx.auditEvent.create({
          data: {
            workspaceId: workspace.id,
            actorType: "USER",
            actorId: user.id,
            requestId,
            action: "CHANNEL_CREATED",
            afterJson: {
              channelId: created.id,
              slug: created.slug,
              isPrivate: created.isPrivate,
            },
          },
        });
        return created;
      });
      return Response.json(
        {
          channel: {
            id: channel.id,
            name: channel.name,
            slug: channel.slug,
            description: channel.description,
            isPrivate: channel.isPrivate,
            createdAt: channel.createdAt.toISOString(),
            messageCount: 0,
          },
        },
        { status: 201 },
      );
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2002"
      ) {
        throw new HttpError(409, "A channel with that name already exists");
      }
      throw error;
    }
  });
}
