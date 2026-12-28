import { apiHandler } from "@/lib/api";
import { isDemoMode, resetSandboxData } from "@/lib/demo-mode";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  return apiHandler(request, async () => {
    if (!isDemoMode()) {
      throw new HttpError(404, "Not found");
    }
    const origin = request.headers.get("origin");
    if (origin) {
      let originHost = "";
      try {
        originHost = new URL(origin).host.toLowerCase();
      } catch {
        throw new HttpError(403, "Invalid origin");
      }
      const expectedHost = (
        request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
        request.headers.get("host") ||
        ""
      ).toLowerCase();
      const isLoopback =
        expectedHost === "localhost" ||
        expectedHost.startsWith("localhost:") ||
        expectedHost === "127.0.0.1" ||
        expectedHost.startsWith("127.0.0.1:");
      const allowedRunApp =
        originHost.endsWith(".run.app") &&
        (expectedHost === originHost || isLoopback);
      if (expectedHost && originHost !== expectedHost && !allowedRunApp) {
        throw new HttpError(403, "Cross-origin reset rejected");
      }
    }
    resetSandboxData();
    const workspace = await prisma.workspace.findFirst({
      select: { slug: true },
    });
    return Response.json({
      ok: true,
      workspaceSlug: workspace?.slug ?? "meridian",
    });
  });
}
