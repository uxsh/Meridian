import { compare } from "bcryptjs";
import { apiHandler } from "@/lib/api";
import { setSessionCookie } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { loginSchema } from "@/lib/validation";

export async function POST(request: Request) {
  return apiHandler(request, async () => {
    const body: unknown = await request.json();
    const input = loginSchema.parse(body);
    const user = await prisma.user.findUnique({
      where: { email: input.email.toLowerCase() },
    });
    if (!user || !(await compare(input.password, user.passwordHash))) {
      throw new HttpError(401, "Email or password is incorrect");
    }
    await setSessionCookie(user.id, request);
    const membership = await prisma.membership.findFirst({
      where: { userId: user.id },
      include: { workspace: { select: { slug: true } } },
      orderBy: { workspace: { name: "asc" } },
    });
    return Response.json({
      user: { id: user.id, email: user.email, displayName: user.displayName },
      workspaceSlug: membership?.workspace.slug ?? null,
    });
  });
}

