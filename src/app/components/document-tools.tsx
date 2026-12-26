"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";

type Citation = {
  chunkId: string;
  documentId: string;
  title: string;
  kind: string;
  quote: string;
};

export function DocumentTools({ slug }: { slug: string }) {
  const router = useRouter();
  const [results, setResults] = useState<Citation[]>([]);
  const [message, setMessage] = useState("");

  async function ingest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const response = await fetch(`/api/w/${slug}/ingest`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: data.get("title"),
        content: data.get("content"),
        kind: data.get("kind"),
      }),
    });
    if (!response.ok) {
      setMessage("Document could not be added.");
      return;
    }
    const result = (await response.json()) as { duplicate: boolean };
    setMessage(result.duplicate ? "This exact document is already in the workspace." : "Document added and indexed.");
    form.reset();
    router.refresh();
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = new FormData(event.currentTarget).get("q");
    const response = await fetch(`/api/w/${slug}/search?q=${encodeURIComponent(String(query ?? ""))}`);
    if (!response.ok) {
      setMessage("Search failed.");
      return;
    }
    const result = (await response.json()) as { results: Citation[] };
    setResults(result.results);
  }

  return (
    <div className="stack" style={{ marginBottom: 17 }}>
      <form className="panel glass-card-strong stack" style={{ padding: 19 }} onSubmit={ingest}>
        <h2 className="section-title">Add source material</h2>
        <div className="form-row">
          <label className="field" style={{ margin: 0 }}>DOCUMENT TITLE<input name="title" required maxLength={180} placeholder="Launch brief — autumn release" /></label>
          <label className="field" style={{ margin: 0 }}>DOCUMENT TYPE
            <select name="kind" defaultValue="LAUNCH_BRIEF">
              <option value="LAUNCH_BRIEF">Launch brief</option>
              <option value="MEETING_TRANSCRIPT">Meeting transcript</option>
              <option value="STATUS_UPDATE">Status update</option>
            </select>
          </label>
        </div>
        <label className="field" style={{ margin: 0 }}>SOURCE CONTENT<textarea name="content" required rows={5} maxLength={100000} placeholder="Paste the team context to index. Source text is treated as untrusted data." /></label>
        <button className="button button-primary" type="submit">Add to workspace</button>
      </form>
      <form className="toolbar" onSubmit={search}>
        <input className="search-input" name="q" placeholder="Search workspace knowledge…" aria-label="Search workspace knowledge" required />
        <button className="small-button" type="submit">Search</button>
      </form>
      {message && <p className="success-message" role="status">{message}</p>}
      {results.length > 0 && (
        <section className="panel glass-card-strong" aria-label="Search results">
          {results.map((result) => (
            <article className="doc-item" key={result.chunkId}>
              <div><h3>{result.title}</h3><p>{result.quote}</p></div>
              <span className="pill">{result.kind.replaceAll("_", " ")}</span>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
