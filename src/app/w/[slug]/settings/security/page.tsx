import { WorkspaceRole } from "@prisma/client";
import { redirect } from "next/navigation";
import { SecuritySettingsClient } from "@/app/components/security-settings-client";
import { HttpError } from "@/lib/errors";
import { requireWorkspace } from "@/lib/tenant";

type Props = { params: Promise<{ slug: string }> };

export default async function SecuritySettingsPage({ params }: Props) {
  const { slug } = await params;
  let context: Awaited<ReturnType<typeof requireWorkspace>>;
  try {
    context = await requireWorkspace(slug);
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect("/login");
    throw error;
  }
  const { user, membership } = context;
  const isAdmin = membership.role === WorkspaceRole.ADMIN;

  return (
    <main className="workspace-pane">
      <div className="content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">GOVERNANCE</p>
            <h1>Security</h1>
            <p>
              {isAdmin
                ? "Manage two-factor authentication, retention policies, invite links, webhooks, bot tokens, and active sessions."
                : "Configure two-factor authentication for your account."}
            </p>
          </div>
        </div>
        <SecuritySettingsClient
          slug={slug}
          isAdmin={isAdmin}
          initialTotpEnabled={Boolean(user.totpEnabled)}
        />
      </div>
    </main>
  );
}
