export type GraphEdge = {
  blockerTaskId: string;
  blockedTaskId: string;
};

export type GraphNode = {
  id: string;
  riskState: "NORMAL" | "AT_RISK" | "BLOCKED";
  status: "TODO" | "IN_PROGRESS" | "DONE" | "BLOCKED";
  dueAt: Date | null | undefined;
};

export function introducesCycle(
  edges: readonly GraphEdge[],
  blockerTaskId: string,
  blockedTaskId: string,
): boolean {
  if (blockerTaskId === blockedTaskId) return true;
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    const children = adjacency.get(edge.blockerTaskId) ?? [];
    children.push(edge.blockedTaskId);
    adjacency.set(edge.blockerTaskId, children);
  }
  const pending = [blockedTaskId];
  const visited = new Set<string>();
  while (pending.length > 0) {
    const current = pending.pop();
    if (!current || visited.has(current)) continue;
    if (current === blockerTaskId) return true;
    visited.add(current);
    pending.push(...(adjacency.get(current) ?? []));
  }
  return false;
}

export function propagateRisk(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
): Map<string, "NORMAL" | "AT_RISK" | "BLOCKED"> {
  const now = Date.now();
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const orderedEdges = [...edges].sort(
    (left, right) =>
      left.blockerTaskId.localeCompare(right.blockerTaskId) ||
      left.blockedTaskId.localeCompare(right.blockedTaskId),
  );
  const result = new Map<string, "NORMAL" | "AT_RISK" | "BLOCKED">();
  for (const node of [...nodes].sort((a, b) => a.id.localeCompare(b.id))) {
    const overdue = node.dueAt instanceof Date && node.dueAt.getTime() < now;
    result.set(
      node.id,
      node.status === "BLOCKED"
        ? "BLOCKED"
        : node.riskState === "AT_RISK" || overdue
          ? "AT_RISK"
          : "NORMAL",
    );
  }
  for (let pass = 0; pass < nodes.length; pass += 1) {
    let changed = false;
    for (const edge of orderedEdges) {
      const blocker = byId.get(edge.blockerTaskId);
      if (!blocker || blocker.status === "DONE") continue;
      const blockerRisk = result.get(blocker.id) ?? "NORMAL";
      const targetRisk =
        blockerRisk === "BLOCKED" || blocker.status === "BLOCKED"
          ? "BLOCKED"
          : blockerRisk === "AT_RISK" ||
              blocker.riskState === "AT_RISK" ||
              (blocker.dueAt instanceof Date && blocker.dueAt.getTime() < now)
            ? "AT_RISK"
            : "NORMAL";
      const current = result.get(edge.blockedTaskId) ?? "NORMAL";
      const next =
        current === "BLOCKED" || targetRisk === "BLOCKED"
          ? "BLOCKED"
          : current === "AT_RISK" || targetRisk === "AT_RISK"
            ? "AT_RISK"
            : "NORMAL";
      if (current !== next) {
        result.set(edge.blockedTaskId, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return result;
}
