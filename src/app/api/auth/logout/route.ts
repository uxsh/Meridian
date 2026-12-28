import { apiHandler } from "@/lib/api";
import { clearSessionCookie } from "@/lib/auth";

export async function POST(request: Request) {
  return apiHandler(request, async () => {
    await clearSessionCookie(request);
    return Response.json({ ok: true });
  });
}
