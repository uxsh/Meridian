import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ActivityHubClient } from "@/app/components/activity-hub-client";
import { HttpError } from "@/lib/errors";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

export default async function ActivityPage({ params }: Props) {
  const { slug } = await params;
  try {
    await requireWorkspace(slug);
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect("/login");
    throw error;
  }

  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">FOCUS</p>
            <h1>Mentions &amp; Saved</h1>
            <p>Catch up on @mentions, unread thread replies, bookmarks, and personal reminders.</p>
          </div>
        </div>
        <Suspense fallback={<div className="panel glass-card-strong empty-state">Loading…</div>}>
          <ActivityHubClient slug={slug} />
        </Suspense>
      </div>
    </main>
  );
}
