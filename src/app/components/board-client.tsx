"use client";

import { useRef, useState } from "react";
import type { DragEvent, FormEvent } from "react";
import { useRouter } from "next/navigation";
import { TaskCreateForm } from "@/app/components/task-create-form";
import { useToast } from "@/app/components/toast-provider";
import { formatDate } from "@/lib/format-date";
import { useFocusTrap } from "@/app/components/use-focus-trap";

export type BoardTaskStatus = "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE";

export type BoardTask = {
  id: string;
  title: string;
  description: string;
  status: BoardTaskStatus;
  riskState: string;
  ownerId: string | null;
  dueAt: string | null;
  version: number;
  blockerIds: string[];
};

export type BoardMember = {
  userId: string;
  displayName: string;
};

const COLUMNS: Array<{ status: BoardTaskStatus; label: string }> = [
  { status: "TODO", label: "Planned" },
  { status: "IN_PROGRESS", label: "In progress" },
  { status: "BLOCKED", label: "Blocked" },
  { status: "DONE", label: "Complete" },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function BoardClient({
  slug,
  initialTasks,
  members,
  canEdit,
  serverNowMs,
}: {
  slug: string;
  initialTasks: BoardTask[];
  members: BoardMember[];
  canEdit: boolean;
  serverNowMs?: number;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [tasks, setTasks] = useState<BoardTask[]>(initialTasks);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [boardError, setBoardError] = useState("");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<BoardTaskStatus | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editStatus, setEditStatus] = useState<BoardTaskStatus>("TODO");
  const [editOwnerId, setEditOwnerId] = useState("");
  const [editDueAt, setEditDueAt] = useState("");
  const [newBlockerId, setNewBlockerId] = useState("");
  const [modalError, setModalError] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingEdit, setDeletingEdit] = useState(false);

  const editModalRef = useRef<HTMLFormElement | null>(null);
  const createModalRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(editModalRef, Boolean(editingTaskId), () => setEditingTaskId(null));
  useFocusTrap(createModalRef, showCreateModal, () => setShowCreateModal(false));

  const memberById = new Map(members.map((m) => [m.userId, m.displayName]));
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const editingTask = editingTaskId ? (taskById.get(editingTaskId) ?? null) : null;
  const nowCutoff = serverNowMs ?? 0;

  function openTaskModal(task: BoardTask) {
    setEditingTaskId(task.id);
    setEditTitle(task.title);
    setEditDescription(task.description);
    setEditStatus(task.status);
    setEditOwnerId(task.ownerId ?? "");
    setEditDueAt(task.dueAt ? task.dueAt.slice(0, 10) : "");
    setNewBlockerId("");
    setModalError("");
  }

  async function handleQuickStatus(task: BoardTask, nextStatus: BoardTaskStatus) {
    if (!canEdit || task.status === nextStatus) return;
    const previousTasks = tasks;
    setBusyId(task.id);
    setBoardError("");
    setTasks((current) =>
      current.map((item) =>
        item.id === task.id ? { ...item, status: nextStatus } : item,
      ),
    );
    try {
      const response = await fetch(`/api/w/${slug}/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: nextStatus, version: task.version }),
      });
      const data = (await response.json()) as {
        task?: { status: BoardTaskStatus; version: number; riskState: string };
        error?: string;
      };
      if (response.status === 409) {
        setTasks(previousTasks);
        const msg = "Task was updated by someone else. Refreshing board…";
        setBoardError(msg);
        pushToast(msg, "error");
        router.refresh();
        return;
      }
      if (!response.ok || !data.task) {
        setTasks(previousTasks);
        const msg = data.error ?? "Could not update task status.";
        setBoardError(msg);
        pushToast(msg, "error");
        return;
      }
      setTasks((current) =>
        current.map((item) =>
          item.id === task.id
            ? {
                ...item,
                status: data.task!.status,
                version: data.task!.version,
                riskState: data.task!.riskState,
              }
            : item,
        ),
      );
      const colLabel = COLUMNS.find((c) => c.status === nextStatus)?.label ?? nextStatus;
      pushToast(`Moved "${task.title}" to ${colLabel}.`, "success");
      router.refresh();
    } catch {
      setTasks(previousTasks);
      const msg = "Network error while updating task status.";
      setBoardError(msg);
      pushToast(msg, "error");
    } finally {
      setBusyId(null);
    }
  }

  function handleDragStart(event: DragEvent<HTMLElement>, task: BoardTask) {
    if (!canEdit) return;
    setDraggingId(task.id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", task.id);
  }

  function handleDragEnd() {
    setDraggingId(null);
    setDragOverStatus(null);
  }

  function handleColumnDragOver(event: DragEvent<HTMLDivElement>, status: BoardTaskStatus) {
    if (!canEdit || !draggingId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dragOverStatus !== status) setDragOverStatus(status);
  }

  function handleColumnDrop(event: DragEvent<HTMLDivElement>, status: BoardTaskStatus) {
    event.preventDefault();
    const taskId = event.dataTransfer.getData("text/plain") || draggingId;
    setDraggingId(null);
    setDragOverStatus(null);
    if (!canEdit || !taskId) return;
    const task = taskById.get(taskId);
    if (!task || task.status === status) return;
    void handleQuickStatus(task, status);
  }

  async function handleSaveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingTask || !canEdit) return;
    setSavingEdit(true);
    setModalError("");
    try {
      const response = await fetch(`/api/w/${slug}/tasks/${editingTask.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: editTitle.trim(),
          description: editDescription.trim(),
          status: editStatus,
          ownerId: editOwnerId || null,
          dueAt: editDueAt ? new Date(`${editDueAt}T12:00:00Z`).toISOString() : null,
          version: editingTask.version,
        }),
      });
      const data = (await response.json()) as {
        task?: {
          title: string;
          description: string;
          status: BoardTaskStatus;
          ownerId: string | null;
          dueAt: string | null;
          version: number;
          riskState: string;
        };
        error?: string;
      };
      if (response.status === 409) {
        setModalError("This task changed since you opened it. Close and refresh to try again.");
        router.refresh();
        return;
      }
      if (!response.ok || !data.task) {
        setModalError(data.error ?? "Could not save task changes.");
        return;
      }
      setTasks((current) =>
        current.map((item) =>
          item.id === editingTask.id
            ? {
                ...item,
                title: data.task!.title,
                description: data.task!.description,
                status: data.task!.status,
                ownerId: data.task!.ownerId,
                dueAt: data.task!.dueAt,
                version: data.task!.version,
                riskState: data.task!.riskState,
              }
            : item,
        ),
      );
      setEditingTaskId(null);
      pushToast("Task updated.", "success");
      router.refresh();
    } catch {
      setModalError("Network error while saving task.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleAddBlocker() {
    if (!editingTask || !newBlockerId || !canEdit) return;
    setModalError("");
    try {
      const response = await fetch(`/api/w/${slug}/dependencies`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          blockerTaskId: newBlockerId,
          blockedTaskId: editingTask.id,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setModalError(data.error ?? "Could not link blocker.");
        return;
      }
      setTasks((current) =>
        current.map((item) =>
          item.id === editingTask.id
            ? {
                ...item,
                blockerIds: [...new Set([...item.blockerIds, newBlockerId])],
              }
            : item,
        ),
      );
      setNewBlockerId("");
      pushToast("Blocker linked.", "success");
      router.refresh();
    } catch {
      setModalError("Network error while linking blocker.");
    }
  }

  async function handleRemoveBlocker(blockerTaskId: string) {
    if (!editingTask || !canEdit) return;
    setModalError("");
    try {
      const response = await fetch(`/api/w/${slug}/dependencies`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          blockerTaskId,
          blockedTaskId: editingTask.id,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setModalError(data.error ?? "Could not remove blocker.");
        return;
      }
      setTasks((current) =>
        current.map((item) =>
          item.id === editingTask.id
            ? {
                ...item,
                blockerIds: item.blockerIds.filter((id) => id !== blockerTaskId),
              }
            : item,
        ),
      );
      pushToast("Blocker removed.", "info");
      router.refresh();
    } catch {
      setModalError("Network error while removing blocker.");
    }
  }

  async function handleDeleteTask() {
    if (!editingTask || !canEdit) return;
    setDeletingEdit(true);
    setModalError("");
    try {
      const response = await fetch(`/api/w/${slug}/tasks/${editingTask.id}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setModalError(data.error ?? "Could not delete task.");
        return;
      }
      const deletedTitle = editingTask.title;
      setTasks((current) =>
        current
          .filter((item) => item.id !== editingTask.id)
          .map((item) => ({
            ...item,
            blockerIds: item.blockerIds.filter((id) => id !== editingTask.id),
          })),
      );
      setEditingTaskId(null);
      pushToast(`Deleted "${deletedTitle}".`, "info");
      router.refresh();
    } catch {
      setModalError("Network error while deleting task.");
    } finally {
      setDeletingEdit(false);
    }
  }

  const candidateBlockers = editingTask
    ? tasks.filter(
        (t) => t.id !== editingTask.id && !editingTask.blockerIds.includes(t.id),
      )
    : [];

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">TASKS</p>
          <h1>Board</h1>
          <p>Drag tasks between stages, edit details, and manage blockers.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <a className="small-button" href={`/api/w/${slug}/export?scope=board&format=csv`}>
            Export CSV
          </a>
          <a className="small-button" href={`/api/w/${slug}/export?scope=board&format=md`}>
            Export Markdown
          </a>
          {canEdit && (
            <button
              type="button"
              className="button button-primary"
              onClick={() => setShowCreateModal(true)}
            >
              + New task
            </button>
          )}
        </div>
      </div>

      {boardError && (
        <p className="form-error" role="alert" style={{ margin: "0 0 8px" }}>
          {boardError}
        </p>
      )}

      <section className="board" aria-label="Task board">
        {COLUMNS.map((column) => {
          const items = tasks.filter((task) => task.status === column.status);
          const isDropTarget = dragOverStatus === column.status;
          return (
            <div
              className={`board-column${isDropTarget ? " drag-over" : ""}`}
              key={column.status}
              onDragOver={(event) => handleColumnDragOver(event, column.status)}
              onDragLeave={() => {
                if (dragOverStatus === column.status) setDragOverStatus(null);
              }}
              onDrop={(event) => handleColumnDrop(event, column.status)}
            >
              <div className="board-column-head">
                {column.label}
                <span className="tabular">{items.length}</span>
              </div>
              {items.map((task) => {
                const ownerName = task.ownerId ? memberById.get(task.ownerId) : null;
                const dueDate = task.dueAt ? new Date(task.dueAt) : null;
                const isOverdue =
                  Boolean(dueDate) &&
                  nowCutoff > 0 &&
                  task.status !== "DONE" &&
                  dueDate!.getTime() < nowCutoff;
                const pillTone =
                  task.status === "BLOCKED"
                    ? "pill pill-blocked"
                    : task.riskState === "AT_RISK"
                      ? "pill pill-risk"
                      : task.status === "DONE"
                        ? "pill pill-done"
                        : null;

                return (
                  <article
                    className={`board-task glass-card-strong${draggingId === task.id ? " dragging" : ""}`}
                    key={task.id}
                    draggable={canEdit && busyId !== task.id}
                    onDragStart={(event) => handleDragStart(event, task)}
                    onDragEnd={handleDragEnd}
                  >
                    <button
                      type="button"
                      onClick={() => openTaskModal(task)}
                      aria-label={`Open task ${task.title}`}
                      style={{
                        display: "block",
                        width: "100%",
                        textAlign: "left",
                        background: "transparent",
                        border: 0,
                        padding: 0,
                        cursor: "pointer",
                        color: "inherit",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                        <strong>{task.title}</strong>
                        {pillTone && (
                          <span className={pillTone} style={{ flexShrink: 0, fontSize: 10 }}>
                            <span className="pill-dot" aria-hidden="true" />
                            {task.status === "BLOCKED"
                              ? "Blocked"
                              : task.riskState === "AT_RISK"
                                ? "At risk"
                                : "Done"}
                          </span>
                        )}
                      </div>
                      {task.blockerIds.length > 0 && (
                        <small style={{ display: "block", marginTop: 4, color: "var(--risk)" }}>
                          {task.blockerIds.length} blocker{task.blockerIds.length === 1 ? "" : "s"} linked
                        </small>
                      )}
                      {(ownerName || dueDate) && (
                        <div className="board-task-meta">
                          {ownerName ? (
                            <span className="assignee-chip" title={ownerName}>
                              <span className="assignee-initials" aria-hidden="true">
                                {getInitials(ownerName)}
                              </span>
                              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {ownerName}
                              </span>
                            </span>
                          ) : (
                            <span />
                          )}
                          {dueDate &&
                            (isOverdue ? (
                              <span className="overdue-date">
                                Overdue · {formatDate(dueDate)}
                              </span>
                            ) : (
                              <span className="tabular" style={{ fontSize: 11, color: "var(--muted)", whiteSpace: "nowrap" }}>
                                {formatDate(dueDate)}
                              </span>
                            ))}
                        </div>
                      )}
                    </button>
                  </article>
                );
              })}
              {items.length === 0 && (
                <div className="empty-state" style={{ padding: "18px 10px", display: "grid", gap: 8, justifyItems: "center" }}>
                  <span>{isDropTarget ? "Drop to move here" : "No tasks here."}</span>
                  {canEdit && column.status === "TODO" && tasks.length === 0 && (
                    <button
                      type="button"
                      className="small-button"
                      onClick={() => setShowCreateModal(true)}
                    >
                      + New task
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </section>

      {showCreateModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Create new task"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowCreateModal(false);
          }}
        >
          <div ref={createModalRef} className="modal-card glass-modal stack">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
              <div>
                <h2 style={{ margin: 0 }}>New task</h2>
                <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: 13 }}>
                  Checks for similar open work before adding to Planned.
                </p>
              </div>
              <button
                type="button"
                className="small-button"
                aria-label="Close new task modal"
                onClick={() => setShowCreateModal(false)}
              >
                Close
              </button>
            </div>
            <TaskCreateForm
              slug={slug}
              embedded
              onCreated={() => setShowCreateModal(false)}
            />
          </div>
        </div>
      )}

      {editingTask && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Task details"
          onClick={(event) => {
            if (event.target === event.currentTarget) setEditingTaskId(null);
          }}
        >
          <form ref={editModalRef} className="modal-card glass-modal stack" onSubmit={handleSaveTask}>
            <div>
              <h2>{canEdit ? "Edit task" : "Task details"}</h2>
              <p>Update status, assignee, due date, and blocker dependencies.</p>
            </div>
            <label className="field" style={{ margin: 0 }}>
              TITLE
              <input
                value={editTitle}
                onChange={(event) => setEditTitle(event.currentTarget.value)}
                required
                maxLength={180}
                disabled={!canEdit}
              />
            </label>
            <label className="field" style={{ margin: 0 }}>
              DESCRIPTION
              <textarea
                value={editDescription}
                onChange={(event) => setEditDescription(event.currentTarget.value)}
                rows={3}
                maxLength={4000}
                disabled={!canEdit}
              />
            </label>
            <div className="form-row">
              <label className="field" style={{ margin: 0 }}>
                STATUS
                <select
                  value={editStatus}
                  onChange={(event) => setEditStatus(event.currentTarget.value as BoardTaskStatus)}
                  disabled={!canEdit}
                >
                  {COLUMNS.map((opt) => (
                    <option key={opt.status} value={opt.status}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field" style={{ margin: 0 }}>
                ASSIGNEE
                <select
                  value={editOwnerId}
                  onChange={(event) => setEditOwnerId(event.currentTarget.value)}
                  disabled={!canEdit}
                >
                  <option value="">Unassigned</option>
                  {members.map((member) => (
                    <option key={member.userId} value={member.userId}>
                      {member.displayName}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field" style={{ margin: 0 }}>
              DUE DATE
              <input
                type="date"
                value={editDueAt}
                onChange={(event) => setEditDueAt(event.currentTarget.value)}
                disabled={!canEdit}
              />
            </label>

            <div className="stack" style={{ gap: 8, paddingTop: 8, borderTop: "1px solid var(--glass-border-subtle)" }}>
              <span style={{ fontSize: 11, fontWeight: 600, color: "var(--muted)", letterSpacing: ".06em" }}>
                BLOCKED BY
              </span>
              {editingTask.blockerIds.length === 0 ? (
                <p style={{ margin: 0, fontSize: 12.5, color: "var(--muted)" }}>
                  No blockers linked.
                </p>
              ) : (
                editingTask.blockerIds.map((blockerId) => {
                  const blocker = taskById.get(blockerId);
                  return (
                    <div
                      key={blockerId}
                      style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}
                    >
                      <span style={{ fontSize: 13 }}>
                        {blocker ? blocker.title : blockerId}
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          className="small-button reject"
                          style={{ padding: "3px 8px", fontSize: 11 }}
                          onClick={() => void handleRemoveBlocker(blockerId)}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  );
                })
              )}
              {canEdit && candidateBlockers.length > 0 && (
                <div style={{ display: "flex", gap: 8 }}>
                  <select
                    aria-label="Select blocker task"
                    value={newBlockerId}
                    onChange={(event) => setNewBlockerId(event.currentTarget.value)}
                    style={{
                      flex: 1,
                      padding: "6px 10px",
                      borderRadius: 10,
                      border: "1px solid var(--glass-tier3-border)",
                      background: "var(--glass-tier3-bg)",
                      color: "var(--ink)",
                      fontSize: 12.5,
                    }}
                  >
                    <option value="">Choose a blocker task…</option>
                    {candidateBlockers.map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="small-button"
                    disabled={!newBlockerId}
                    onClick={() => void handleAddBlocker()}
                  >
                    Link
                  </button>
                </div>
              )}
            </div>

            {modalError && (
              <p className="form-error" role="alert" style={{ margin: 0 }}>
                {modalError}
              </p>
            )}
            <div className="inbox-actions" style={{ justifyContent: "space-between" }}>
              <div>
                {canEdit && (
                  <button
                    type="button"
                    className="small-button reject"
                    disabled={deletingEdit || savingEdit}
                    onClick={() => void handleDeleteTask()}
                  >
                    {deletingEdit ? "Deleting…" : "Delete task"}
                  </button>
                )}
              </div>
              <div className="inbox-actions">
                <button
                  type="button"
                  className="small-button"
                  onClick={() => setEditingTaskId(null)}
                >
                  Close
                </button>
                {canEdit && (
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={savingEdit || deletingEdit || !editTitle.trim()}
                  >
                    {savingEdit ? "Saving…" : "Save changes"}
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
