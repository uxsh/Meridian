/**
 * RFC-4180 CSV encoder with formula-injection neutralization (=, +, -, @).
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function rowsToCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return lines.join("\r\n");
}

export function formatChannelMarkdown(input: {
  workspaceName: string;
  channelName: string;
  topic?: string;
  messages: Array<{
    authorName: string;
    body: string;
    createdAt: string;
    parentId: string | null;
  }>;
}): string {
  const lines = [
    `# ${input.workspaceName} — #${input.channelName}`,
    "",
  ];
  if (input.topic) {
    lines.push(`> ${input.topic}`, "");
  }
  for (const msg of input.messages) {
    const prefix = msg.parentId ? "  - " : "- ";
    const ts = new Date(msg.createdAt).toISOString();
    lines.push(`${prefix}**${msg.authorName}** (${ts}): ${msg.body.replace(/\n/g, "\n  ")}`);
  }
  return lines.join("\n");
}

export function formatBoardMarkdown(input: {
  workspaceName: string;
  tasks: Array<{
    title: string;
    status: string;
    riskState: string;
    ownerName: string;
    dueAt: string | null;
    description: string;
  }>;
}): string {
  const lines = [`# ${input.workspaceName} — Task Board`, ""];
  for (const status of ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"]) {
    const group = input.tasks.filter((t) => t.status === status);
    lines.push(`## ${status.replaceAll("_", " ")} (${group.length})`, "");
    if (group.length === 0) {
      lines.push("_No tasks_", "");
      continue;
    }
    for (const task of group) {
      const due = task.dueAt ? ` · Due ${task.dueAt.slice(0, 10)}` : "";
      lines.push(`- **${task.title}** (${task.riskState}) — ${task.ownerName || "Unassigned"}${due}`);
      if (task.description) lines.push(`  ${task.description}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}
