"use client";

import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";

type Duplicate = { id: string; title: string; overlap: number };

export function TaskCreateForm({ slug }: { slug: string }) {
  const router = useRouter();
  const [duplicates, setDuplicates] = useState<Duplicate[]>([]);
  const [notice, setNotice] = useState("");
  const [pendingTitle, setPendingTitle] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  async function create(form: HTMLFormElement, confirmed = false) {
    const formData = new FormData(form);
    const title = String(formData.get("title") ?? "").trim();
    if (!confirmed) {
      const response = await fetch(
        `/api/w/${slug}/tasks/duplicates?title=${encodeURIComponent(title)}`,
      );
      if (!response.ok) {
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
    if (!response.ok) {
      setNotice("Could not create task.");
      return;
    }
    setDuplicates([]);
    setNotice("Task created.");
    form.reset();
    router.refresh();
  }

  return (
    <form
      className="panel glass-card-strong stack"
      style={{ padding: 19 }}
      ref={formRef}
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void create(event.currentTarget);
      }}
    >
      <h2 className="section-title">Add a task</h2>
      <label className="field" style={{ margin: 0 }}>
        TASK TITLE
        <input name="title" required maxLength={180} placeholder="What needs to move forward?" />
      </label>
      <label className="field" style={{ margin: 0 }}>
        DESCRIPTION
        <textarea name="description" rows={3} maxLength={4000} placeholder="Add a little context…" />
      </label>
      <button className="button button-primary" type="submit">Check and create <span aria-hidden="true">→</span></button>
      {duplicates.length > 0 && (
        <div className="callout" role="alert">
          Similar open work found for <strong>{pendingTitle}</strong>:
          {duplicates.map((duplicate) => <p key={duplicate.id}>{duplicate.title} · {Math.round(duplicate.overlap * 100)}% overlap</p>)}
          <button className="small-button" type="button" onClick={() => {
            if (formRef.current) void create(formRef.current, true);
          }}>Create anyway</button>
        </div>
      )}
      {notice && <p className="success-message" role="status">{notice}</p>}
    </form>
  );
}
