import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { searchWorkspace } from "@/lib/ingestion";
import { requireWorkspace } from "@/lib/tenant";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(request: Request, context: RouteContext) {
  return apiHandler(request, async () => {
    const { slug } = await context.params;
    const { workspace } = await requireWorkspace(slug);
    const query = z.string().min(1).max(300).parse(
      new URL(request.url).searchParams.get("q"),
    );
    const results = await searchWorkspace(workspace.id, query);
    return Response.json({ results });
  });
}
