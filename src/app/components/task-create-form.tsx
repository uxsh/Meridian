"use client";

import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";

import { useToast } from "@/app/components/toast-provider";

type Duplicate = { id: string; title: string; overlap: number };

export function TaskCreateForm({
  slug,
  onCreated,
  embedded = false,
}: {
  slug: string;
  onCreated?: () => void;
  embedded?: boolean;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [duplicates, setDuplicates] = useState<Duplicate[]>([]);
  const [notice, setNotice] = useState("");
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingTitle, setPendingTitle] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  async function create(form: HTMLFormElement, confirmed = false) {
    if (busy) return;
    const formData = new FormData(form);
    const title = String(formData.get("title") ?? "").trim();
    if (!title) return;
    setBusy(true);
    setNotice("");
    setIsError(false);
    try {
      if (!confirmed) {
        const response = await fetch(
          `/api/w/${slug}/tasks/duplicates?title=${encodeURIComponent(title)}`,
        );
        if (!response.ok) {
          setIsError(true);
          setNotice("Could not check for similar work.");
          return;
        }
        const result = (await response.json()) as { duplicates: Duplicate[] };
        if (result.duplicates.length > 0) {
          setDuplicates(result.duplicates);
          setPendingTitle(title);
          return;
        }
      }
      const response = await fetch(`/api/w/${slug}/tasks`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          description: String(formData.get("description") ?? ""),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setIsError(true);
        const msg = body.error ?? "Could not create task.";
        setNotice(msg);
        pushToast(msg, "error");
        return;
      }
      setDuplicates([]);
      setNotice("Task created.");
      pushToast("Task created.", "success");
      form.reset();
      router.refresh();
      onCreated?.();
    } catch {
      setIsError(true);
      setNotice("Network error while creating task.");
      pushToast("Network error while creating task.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className={embedded ? "stack" : "panel glass-card-strong stack"}
      style={embedded ? undefined : { padding: 19 }}
      ref={formRef}
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void create(event.currentTarget);
      }}
    >
      {!embedded && <h2 className="section-title">Add a task</h2>}
      <label className="field" style={{ margin: 0 }}>
        TASK TITLE
        <input name="title" required maxLength={180} disabled={busy} placeholder="What needs to move forward?" />
      </label>
      <label className="field" style={{ margin: 0 }}>
        DESCRIPTION
        <textarea name="description" rows={3} maxLength={4000} disabled={busy} placeholder="Add a little context…" />
      </label>
      <button className="button button-primary" type="submit" disabled={busy}>
        {busy ? "Checking…" : <>Check and create <span aria-hidden="true">→</span></>}
      </button>
      {duplicates.length > 0 && (
        <div className="callout" role="alert">
          Similar open work found for <strong>{pendingTitle}</strong>:
          {duplicates.map((duplicate) => <p key={duplicate.id}>{duplicate.title} · {Math.round(duplicate.overlap * 100)}% overlap</p>)}
          <button
            className="small-button"
            type="button"
            disabled={busy}
            onClick={() => {
              if (formRef.current) void create(formRef.current, true);
            }}
          >
            Create anyway
          </button>
        </div>
      )}
      {notice && <p className={isError ? "form-error" : "success-message"} role="status">{notice}</p>}
    </form>
  );
}
