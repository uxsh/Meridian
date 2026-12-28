import { hash } from "bcryptjs";
import { WorkspaceRole } from "@prisma/client";
import { apiHandler } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { listOnlineUserIds } from "@/lib/presence";
import { requireRole, requireWorkspace } from "@/lib/tenant";
import { memberCreateSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireWorkspace(slug);
    const [memberships, onlineIds] = await Promise.all([
      prisma.membership.findMany({
        where: { workspaceId: workspace.id },
        include: {
          user: {
            select: { id: true, email: true, displayName: true, createdAt: true },
          },
        },
        orderBy: { user: { displayName: "asc" } },
      }),
      listOnlineUserIds(workspace.id),
    ]);
    const onlineSet = new Set(onlineIds);

    return Response.json({
      members: memberships.map((m) => ({
        id: m.id,
        userId: m.user.id,
        email: m.user.email,
        displayName: m.user.displayName,
        role: m.role,
        online: onlineSet.has(m.user.id),
        joinedAt: m.user.createdAt.toISOString(),
      })),
    });
  });
}

export async function POST(request: Request, context: RouteContext) {
  return apiHandler(request, async (requestId) => {
    const { slug } = await context.params;
    const { user: actor, workspace } = await requireRole(slug, [WorkspaceRole.ADMIN]);
    const body: unknown = await request.json();
    const input = memberCreateSchema.parse(body);
    const normalizedEmail = input.email.toLowerCase();

    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, email: true, displayName: true, createdAt: true },
    });

    if (existingUser) {
      const existingMembership = await prisma.membership.findUnique({
        where: {
          workspaceId_userId: { workspaceId: workspace.id, userId: existingUser.id },
        },
      });
      if (existingMembership) {
        throw new HttpError(409, "This user is already a workspace member");
      }
      const createdMembership = await prisma.$transaction(async (tx) => {
        const membership = await tx.membership.create({
          data: {
            workspaceId: workspace.id,
            userId: existingUser.id,
            role: input.role,
          },
        });
        await tx.auditEvent.create({
          data: {
            workspaceId: workspace.id,
            actorType: "USER",
            actorId: actor.id,
            requestId,
            action: "MEMBER_ADDED",
            afterJson: { userId: existingUser.id, role: input.role },
          },
        });
        return membership;
      });
      return Response.json(
        {
          member: {
            id: createdMembership.id,
            userId: existingUser.id,
            email: existingUser.email,
            displayName: existingUser.displayName,
            role: createdMembership.role,
            online: false,
            joinedAt: existingUser.createdAt.toISOString(),
          },
        },
        { status: 201 },
      );
    }

    const passwordHash = await hash(input.password, 10);
    const result = await prisma.$transaction(async (tx) => {
      const newUser = await tx.user.create({
        data: {
          email: normalizedEmail,
          displayName: input.displayName,
          passwordHash,
        },
        select: { id: true, email: true, displayName: true, createdAt: true },
      });
      const membership = await tx.membership.create({
        data: {
          workspaceId: workspace.id,
          userId: newUser.id,
          role: input.role,
        },
      });
      await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorType: "USER",
          actorId: actor.id,
          requestId,
          action: "MEMBER_ADDED",
          afterJson: { userId: newUser.id, role: input.role },
        },
      });
      return { newUser, membership };
    });

    return Response.json(
      {
        member: {
          id: result.membership.id,
          userId: result.newUser.id,
          email: result.newUser.email,
          displayName: result.newUser.displayName,
          role: result.membership.role,
          online: false,
          joinedAt: result.newUser.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  });
}
