import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { duplicateTaskWarnings } from "@/lib/tasks";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireWorkspace(slug);
    const title = z.string().trim().min(1).max(180).parse(
      new URL(request.url).searchParams.get("title"),
    );
    const duplicates = await duplicateTaskWarnings(workspace.id, title);
    return Response.json({ duplicates });
  });
}
