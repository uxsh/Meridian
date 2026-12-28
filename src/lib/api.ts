import { errorResponse } from "@/lib/errors";
import { requestIdFrom, withRequestId } from "@/lib/request";

export async function apiHandler(
  request: Request,
  action: (requestId: string) => Promise<Response>,
): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    return withRequestId(await action(requestId), requestId);
  } catch (error) {
    return withRequestId(errorResponse(error, requestId), requestId);
  }
}
