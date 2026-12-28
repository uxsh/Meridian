"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/app/components/toast-provider";

export type WorkspaceMemberRow = {
  id: string;
  userId: string;
  email: string;
  displayName: string;
  role: "ADMIN" | "MEMBER" | "VIEWER";
  online: boolean;
  joinedAt: string;
};

export function MembersClient({
  slug,
  currentUserId,
  isAdmin,
  initialMembers,
}: {
  slug: string;
  currentUserId: string;
  isAdmin: boolean;
  initialMembers: WorkspaceMemberRow[];
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [members, setMembers] = useState<WorkspaceMemberRow[]>(initialMembers);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"ADMIN" | "MEMBER" | "VIEWER">("MEMBER");
  const [adding, setAdding] = useState(false);

  async function handleAddMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isAdmin) return;
    setAdding(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/w/${slug}/members`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim(),
          email: email.trim(),
          password,
          role,
        }),
      });
      const data = (await response.json()) as {
        member?: WorkspaceMemberRow;
        error?: string;
      };
      if (!response.ok || !data.member) {
        setError(data.error ?? "Could not add member.");
        return;
      }
      setMembers((current) => [...current, data.member!]);
      setDisplayName("");
      setEmail("");
      setPassword("");
      setRole("MEMBER");
      setMessage(`Added ${data.member.displayName} to the workspace.`);
      pushToast(`Added ${data.member.displayName}.`, "success");
      router.refresh();
    } catch {
      setError("Network error while adding member.");
    } finally {
      setAdding(false);
    }
  }

  async function handleRoleChange(userId: string, nextRole: "ADMIN" | "MEMBER" | "VIEWER") {
    if (!isAdmin) return;
    setBusyId(userId);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/w/${slug}/members/${userId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: nextRole }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error ?? "Could not update member role.");
        return;
      }
      setMembers((current) =>
        current.map((m) => (m.userId === userId ? { ...m, role: nextRole } : m)),
      );
      setMessage("Updated member role.");
      pushToast(`Updated role to ${nextRole.toLowerCase()}.`, "success");
      router.refresh();
    } catch {
      setError("Network error while updating member role.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveMember(member: WorkspaceMemberRow) {
    if (!isAdmin) return;
    setBusyId(member.userId);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/w/${slug}/members/${member.userId}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error ?? "Could not remove member.");
        return;
      }
      setMembers((current) => current.filter((m) => m.userId !== member.userId));
      setMessage(`Removed ${member.displayName}.`);
      pushToast(`Removed ${member.displayName}.`, "info");
      router.refresh();
    } catch {
      setError("Network error while removing member.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack">
      {message && (
        <p className="success-message" role="status" style={{ margin: 0 }}>
          {message}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert" style={{ margin: 0 }}>
          {error}
        </p>
      )}

      <section className="panel glass-card-strong" aria-label="Workspace members">
        <div className="panel-head">
          <h2>Team directory</h2>
          <span className="tabular">{members.length} member{members.length === 1 ? "" : "s"}</span>
        </div>
        <table className="audit-table">
          <thead>
            <tr>
              <th>Member</th>
              <th>Status</th>
              <th>Role</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const isSelf = member.userId === currentUserId;
              return (
                <tr key={member.id}>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span className="avatar" aria-hidden="true">
                        {member.displayName.slice(0, 1).toUpperCase()}
                      </span>
                      <div>
                        <strong>
                          {member.displayName}
                          {isSelf ? " (you)" : ""}
                        </strong>
                        <div style={{ color: "var(--muted)", fontSize: 12 }}>
                          {member.email}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 12.5,
                        color: member.online ? "var(--status-approved)" : "var(--muted)",
                      }}
                    >
                      <span
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: "50%",
                          background: member.online
                            ? "var(--status-approved)"
                            : "var(--muted)",
                          opacity: member.online ? 1 : 0.45,
                        }}
                      />
                      {member.online ? "Online" : "Offline"}
                    </span>
                  </td>
                  <td>
                    {isAdmin ? (
                      <select
                        aria-label={`Role for ${member.displayName}`}
                        value={member.role}
                        disabled={busyId === member.userId}
                        onChange={(event) =>
                          void handleRoleChange(
                            member.userId,
                            event.currentTarget.value as "ADMIN" | "MEMBER" | "VIEWER",
                          )
                        }
                        style={{
                          padding: "5px 8px",
                          borderRadius: 10,
                          border: "1px solid var(--glass-border-subtle)",
                          background: "var(--glass-input-bg)",
                          color: "var(--ink)",
                          fontSize: 12.5,
                        }}
                      >
                        <option value="ADMIN">Admin</option>
                        <option value="MEMBER">Member</option>
                        <option value="VIEWER">Viewer</option>
                      </select>
                    ) : (
                      <span className="pill">{member.role}</span>
                    )}
                  </td>
                  <td>
                    {isAdmin && !isSelf ? (
                      <button
                        type="button"
                        className="small-button reject"
                        disabled={busyId === member.userId}
                        onClick={() => void handleRemoveMember(member)}
                      >
                        Remove
                      </button>
                    ) : (
                      <span style={{ color: "var(--muted)", fontSize: 12 }}>—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {isAdmin && (
        <div className="overview-grid">
          <form className="panel glass-card-strong stack" style={{ padding: 20 }} onSubmit={handleAddMember}>
            <div>
              <h2 className="section-title">Add member</h2>
              <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: 13 }}>
                Create a local account or add an existing user email with no email server required.
              </p>
            </div>
            <div className="form-row">
              <label className="field" style={{ margin: 0 }}>
                DISPLAY NAME
                <input
                  value={displayName}
                  onChange={(event) => setDisplayName(event.currentTarget.value)}
                  required
                  minLength={2}
                  maxLength={80}
                  placeholder="Taylor Rivera"
                />
              </label>
              <label className="field" style={{ margin: 0 }}>
                EMAIL
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.currentTarget.value)}
                  required
                  placeholder="taylor@company.com"
                />
              </label>
            </div>
            <div className="form-row">
              <label className="field" style={{ margin: 0 }}>
                TEMPORARY PASSWORD
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.currentTarget.value)}
                  required
                  minLength={8}
                  placeholder="At least 8 characters"
                />
              </label>
              <label className="field" style={{ margin: 0 }}>
                ROLE
                <select
                  value={role}
                  onChange={(event) =>
                    setRole(event.currentTarget.value as "ADMIN" | "MEMBER" | "VIEWER")
                  }
                >
                  <option value="MEMBER">Member</option>
                  <option value="VIEWER">Viewer</option>
                  <option value="ADMIN">Admin</option>
                </select>
              </label>
            </div>
            <button className="button button-primary" type="submit" disabled={adding}>
              {adding ? "Adding…" : "Add member"}
            </button>
          </form>

          <section className="panel glass-card-strong stack" style={{ padding: 20, alignContent: "start" }}>
            <div>
              <h2 className="section-title">Workspace export</h2>
              <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: 13, lineHeight: 1.55 }}>
                Download a full JSON archive of channels, messages, reactions, tasks, documents, proposals, and activity events. Every export is recorded in the activity feed.
              </p>
            </div>
            <a
              href={`/api/w/${slug}/export`}
              className="button button-primary"
              download
              style={{ justifySelf: "start" }}
            >
              Export JSON archive
            </a>
          </section>
        </div>
      )}
    </div>
  );
}
