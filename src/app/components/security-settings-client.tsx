"use client";

import { useEffect, useState } from "react";
import { formatDateTime } from "@/lib/format-date";
import type { FormEvent } from "react";

type AuthTokenRow = {
  id: string;
  email: string;
  purpose: string;
  role: string | null;
  expiresAt: string;
  usedAt: string | null;
};

type WebhookRow = {
  id: string;
  name: string;
  url: string;
  events: string[];
  isActive: boolean;
  lastStatus: number | null;
  lastTriggeredAt: string | null;
  secretRotatedAt?: string | null;
};

type WebhookDeliveryRow = {
  id: string;
  webhookId: string;
  webhookName: string;
  eventName: string;
  attempt: number;
  maxAttempts: number;
  status: string;
  httpStatus: number | null;
  errorMessage: string | null;
  createdAt: string;
};

type BotTokenRow = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
};

type SessionRow = {
  id: string;
  userId: string;
  displayName: string;
  email: string;
  userAgent: string;
  ipHash: string;
  isCurrent: boolean;
  lastSeenAt: string;
};

const WEBHOOK_EVENT_OPTIONS = [
  "MESSAGE_CREATED",
  "PROPOSAL_CREATED",
  "PROPOSAL_DECIDED",
  "TASK_CREATED",
  "CHANNEL_UPDATED",
];

const BOT_SCOPE_OPTIONS = ["tasks:read", "tasks:write"];

export function SecuritySettingsClient({
  slug,
  isAdmin,
  initialTotpEnabled,
}: {
  slug: string;
  isAdmin: boolean;
  initialTotpEnabled: boolean;
}) {
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // 2FA state
  const [totpEnabled, setTotpEnabled] = useState(initialTotpEnabled);
  const [totpSecret, setTotpSecret] = useState("");
  const [otpauthUri, setOtpauthUri] = useState("");
  const [totpCode, setTotpCode] = useState("");

  // Admin state
  const [retentionDays, setRetentionDays] = useState("");
  const [defaultViewerReadOnly, setDefaultViewerReadOnly] = useState(true);
  const [authTokens, setAuthTokens] = useState<AuthTokenRow[]>([]);
  const [newTokenEmail, setNewTokenEmail] = useState("");
  const [newTokenPurpose, setNewTokenPurpose] = useState<"INVITE" | "PASSWORD_RESET">("INVITE");
  const [newTokenRole, setNewTokenRole] = useState("MEMBER");
  const [revealedLink, setRevealedLink] = useState("");

  const [webhooks, setWebhooks] = useState<WebhookRow[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDeliveryRow[]>([]);
  const [hookName, setHookName] = useState("");
  const [hookUrl, setHookUrl] = useState("");
  const [hookEvents, setHookEvents] = useState<string[]>(["MESSAGE_CREATED", "TASK_CREATED"]);
  const [revealedHookSecret, setRevealedHookSecret] = useState("");

  const [botTokens, setBotTokens] = useState<BotTokenRow[]>([]);
  const [botName, setBotName] = useState("");
  const [botScopes, setBotScopes] = useState<string[]>(["tasks:read", "tasks:write"]);
  const [revealedBotToken, setRevealedBotToken] = useState("");

  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [nowMs, setNowMs] = useState<number>(0);

  async function loadAdmin() {
    if (!isAdmin) return;
    const [govRes, tokRes, whRes, delRes, botRes, sesRes] = await Promise.all([
      fetch(`/api/w/${slug}/governance`),
      fetch(`/api/w/${slug}/auth-tokens`),
      fetch(`/api/w/${slug}/webhooks`),
      fetch(`/api/w/${slug}/webhooks/deliveries`),
      fetch(`/api/w/${slug}/bot-tokens`),
      fetch(`/api/w/${slug}/sessions`),
    ]);
    if (govRes.ok) {
      const d = (await govRes.json()) as { retentionDays: number | null; defaultReadOnlyForViewers: boolean };
      setRetentionDays(d.retentionDays ? String(d.retentionDays) : "");
      setDefaultViewerReadOnly(Boolean(d.defaultReadOnlyForViewers));
    }
    if (tokRes.ok) {
      const d = (await tokRes.json()) as { serverNow?: string; tokens: AuthTokenRow[] };
      setAuthTokens(d.tokens ?? []);
      if (d.serverNow) setNowMs(new Date(d.serverNow).getTime());
    }
    if (whRes.ok) {
      const d = (await whRes.json()) as { webhooks: WebhookRow[] };
      setWebhooks(d.webhooks ?? []);
    }
    if (delRes.ok) {
      const d = (await delRes.json()) as { deliveries: WebhookDeliveryRow[] };
      setDeliveries(d.deliveries ?? []);
    }
    if (botRes.ok) {
      const d = (await botRes.json()) as { tokens: BotTokenRow[] };
      setBotTokens(d.tokens ?? []);
    }
    if (sesRes.ok) {
      const d = (await sesRes.json()) as { sessions: SessionRow[] };
      setSessions(d.sessions ?? []);
    }
  }

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    async function run() {
      const [govRes, tokRes, whRes, delRes, botRes, sesRes] = await Promise.all([
        fetch(`/api/w/${slug}/governance`),
        fetch(`/api/w/${slug}/auth-tokens`),
        fetch(`/api/w/${slug}/webhooks`),
        fetch(`/api/w/${slug}/webhooks/deliveries`),
        fetch(`/api/w/${slug}/bot-tokens`),
        fetch(`/api/w/${slug}/sessions`),
      ]);
      if (cancelled) return;
      if (govRes.ok) {
        const d = (await govRes.json()) as { retentionDays: number | null; defaultReadOnlyForViewers: boolean };
        setRetentionDays(d.retentionDays ? String(d.retentionDays) : "");
        setDefaultViewerReadOnly(Boolean(d.defaultReadOnlyForViewers));
      }
      if (tokRes.ok) {
        const d = (await tokRes.json()) as { serverNow?: string; tokens: AuthTokenRow[] };
        setAuthTokens(d.tokens ?? []);
        if (d.serverNow) setNowMs(new Date(d.serverNow).getTime());
      }
      if (whRes.ok) {
        const d = (await whRes.json()) as { webhooks: WebhookRow[] };
        setWebhooks(d.webhooks ?? []);
      }
      if (delRes.ok) {
        const d = (await delRes.json()) as { deliveries: WebhookDeliveryRow[] };
        setDeliveries(d.deliveries ?? []);
      }
      if (botRes.ok) {
        const d = (await botRes.json()) as { tokens: BotTokenRow[] };
        setBotTokens(d.tokens ?? []);
      }
      if (sesRes.ok) {
        const d = (await sesRes.json()) as { sessions: SessionRow[] };
        setSessions(d.sessions ?? []);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [slug, isAdmin]);

  async function start2fa() {
    setError("");
    setNotice("");
    const res = await fetch("/api/auth/2fa", { method: "POST" });
    const data = (await res.json()) as { secret?: string; otpauthUri?: string; error?: string };
    if (!res.ok) {
      setError(data.error ?? "Could not start authenticator setup.");
      return;
    }
    setTotpSecret(data.secret ?? "");
    setOtpauthUri(data.otpauthUri ?? "");
  }

  async function verify2fa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const method = totpEnabled ? "DELETE" : "PUT";
    const res = await fetch("/api/auth/2fa", {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: totpCode.trim() }),
    });
    const data = (await res.json()) as { enabled?: boolean; error?: string };
    if (!res.ok) {
      setError(data.error ?? "Invalid verification code.");
      return;
    }
    setTotpEnabled(Boolean(data.enabled));
    setTotpSecret("");
    setOtpauthUri("");
    setTotpCode("");
    setNotice(data.enabled ? "Authenticator 2FA is now enabled." : "Two-factor authentication has been turned off.");
  }

  async function saveGovernance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const parsedDays = retentionDays.trim() === "" ? null : Number(retentionDays);
    const res = await fetch(`/api/w/${slug}/governance`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        retentionDays: parsedDays,
        defaultReadOnlyForViewers: defaultViewerReadOnly,
      }),
    });
    if (!res.ok) {
      const d = (await res.json()) as { error?: string };
      setError(d.error ?? "Could not save governance policy.");
      return;
    }
    setNotice("Workspace governance settings saved.");
  }

  async function runSweep() {
    setError("");
    setNotice("");
    const res = await fetch(`/api/w/${slug}/governance`, { method: "POST" });
    const d = (await res.json()) as { archivedMessages?: number; error?: string };
    if (!res.ok) {
      setError(d.error ?? "Sweep failed.");
      return;
    }
    setNotice(`Retention sweep finished (${d.archivedMessages ?? 0} messages archived).`);
  }

  async function createAuthToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setRevealedLink("");
    const res = await fetch(`/api/w/${slug}/auth-tokens`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: newTokenEmail.trim(),
        purpose: newTokenPurpose,
        role: newTokenRole,
      }),
    });
    const d = (await res.json()) as { redeemPath?: string; error?: string };
    if (!res.ok || !d.redeemPath) {
      setError(d.error ?? "Could not create link.");
      return;
    }
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    setRevealedLink(`${origin}${d.redeemPath}`);
    setNewTokenEmail("");
    void loadAdmin();
  }

  async function createWebhook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setRevealedHookSecret("");
    const res = await fetch(`/api/w/${slug}/webhooks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: hookName.trim(), url: hookUrl.trim(), events: hookEvents }),
    });
    const d = (await res.json()) as { signingSecret?: string; error?: string };
    if (!res.ok) {
      setError(d.error ?? "Could not add webhook.");
      return;
    }
    setRevealedHookSecret(d.signingSecret ?? "");
    setHookName("");
    setHookUrl("");
    void loadAdmin();
  }

  async function rotateSecret(webhookId: string) {
    setError("");
    setNotice("");
    const res = await fetch(`/api/w/${slug}/webhooks`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: webhookId, action: "rotate" }),
    });
    const d = (await res.json()) as { signingSecret?: string; error?: string };
    if (!res.ok) {
      setError(d.error ?? "Could not rotate webhook secret.");
      return;
    }
    setRevealedHookSecret(d.signingSecret ?? "");
    setNotice("Webhook signing secret rotated. Previous secret stays valid for 24 hours.");
    void loadAdmin();
  }

  async function replayDelivery(deliveryId: string) {
    setError("");
    setNotice("");
    const res = await fetch(`/api/w/${slug}/webhooks/deliveries`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deliveryId }),
    });
    const d = (await res.json()) as { status?: string; errorMessage?: string; error?: string };
    if (!res.ok) {
      setError(d.error ?? "Could not replay delivery.");
      return;
    }
    setNotice(
      d.status === "DELIVERED"
        ? "Webhook delivery replayed successfully."
        : `Replay finished with status ${d.status ?? "FAILED"}${d.errorMessage ? `: ${d.errorMessage}` : ""}.`,
    );
    void loadAdmin();
  }

  async function createBotToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setRevealedBotToken("");
    const res = await fetch(`/api/w/${slug}/bot-tokens`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: botName.trim(), scopes: botScopes }),
    });
    const d = (await res.json()) as { rawToken?: string; error?: string };
    if (!res.ok) {
      setError(d.error ?? "Could not create bot token.");
      return;
    }
    setRevealedBotToken(d.rawToken ?? "");
    setBotName("");
    void loadAdmin();
  }

  async function revokeSession(sessionId?: string, userId?: string) {
    await fetch(`/api/w/${slug}/sessions`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(sessionId ? { sessionId } : { userId, revokeAll: true }),
    });
    void loadAdmin();
  }

  function copy(value: string, label: string) {
    void navigator.clipboard?.writeText(value);
    setNotice(`${label} copied to clipboard.`);
  }

  return (
    <div className="stack">
      {notice && <p className="success-message" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      {/* 2FA card for all users */}
      <section className="panel glass-card-strong stack" style={{ padding: 19 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div>
            <h2 className="section-title" style={{ margin: 0 }}>Two-factor authentication (TOTP)</h2>
            <p style={{ margin: "3px 0 0", color: "var(--muted)", fontSize: 13 }}>
              Protect your sign-in with any standard authenticator app.
            </p>
          </div>
          <span className={`pill ${totpEnabled ? "pill-approved" : ""}`}>
            {totpEnabled ? "Enabled" : "Not enabled"}
          </span>
        </div>

        {!totpEnabled && !totpSecret && (
          <div>
            <button type="button" className="button button-primary" onClick={() => void start2fa()}>
              Set up authenticator app
            </button>
          </div>
        )}

        {totpSecret && (
          <div className="callout stack" style={{ gap: 8 }}>
            <div>
              <strong>Setup key:</strong>{" "}
              <code className="inline-kbd">{totpSecret}</code>{" "}
              <button type="button" className="small-button" onClick={() => copy(totpSecret, "Setup key")}>
                Copy key
              </button>
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)", wordBreak: "break-all" }}>
              URI: <code>{otpauthUri}</code>
            </div>
          </div>
        )}

        {(totpSecret || totpEnabled) && (
          <form className="form-row" style={{ alignItems: "flex-end" }} onSubmit={verify2fa}>
            <label className="field" style={{ margin: 0 }}>
              {totpEnabled ? "ENTER 6-DIGIT CODE TO DISABLE 2FA" : "ENTER 6-DIGIT CODE TO ENABLE"}
              <input
                value={totpCode}
                onChange={(e) => setTotpCode(e.currentTarget.value.replace(/\D/g, ""))}
                pattern="\d{6}"
                maxLength={6}
                required
                placeholder="123456"
              />
            </label>
            <button
              type="submit"
              className={totpEnabled ? "small-button reject" : "button button-primary"}
              style={{ minHeight: 38 }}
            >
              {totpEnabled ? "Disable 2FA" : "Verify & enable"}
            </button>
          </form>
        )}
      </section>

      {isAdmin && (
        <>
          {/* Governance & retention */}
          <section className="panel glass-card-strong stack" style={{ padding: 19 }}>
            <div>
              <h2 className="section-title" style={{ margin: 0 }}>Retention &amp; channel defaults</h2>
              <p style={{ margin: "3px 0 0", color: "var(--muted)", fontSize: 13 }}>
                Auto-archive is off by default for unlimited history. Leave days blank to keep everything.
              </p>
            </div>
            <form className="stack" onSubmit={saveGovernance}>
              <div className="form-row">
                <label className="field" style={{ margin: 0 }}>
                  WORKSPACE RETENTION DAYS (BLANK = UNLIMITED)
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={retentionDays}
                    onChange={(e) => setRetentionDays(e.currentTarget.value)}
                    placeholder="Unlimited"
                  />
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, marginTop: 18 }}>
                  <input
                    type="checkbox"
                    checked={defaultViewerReadOnly}
                    onChange={(e) => setDefaultViewerReadOnly(e.currentTarget.checked)}
                  />
                  <span>Keep channels read-only for Viewers by default</span>
                </label>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="button button-primary" type="submit">Save policy</button>
                <button className="small-button" type="button" onClick={() => void runSweep()}>
                  Run retention sweep now
                </button>
              </div>
            </form>
          </section>

          {/* Invite & password reset tokens */}
          <section className="panel glass-card-strong stack" style={{ padding: 19 }}>
            <div>
              <h2 className="section-title" style={{ margin: 0 }}>Invite &amp; password reset links</h2>
              <p style={{ margin: "3px 0 0", color: "var(--muted)", fontSize: 13 }}>
                Generates a single-use link you can share offline or over LAN (works without SMTP).
              </p>
            </div>
            <form className="form-row" style={{ alignItems: "flex-end" }} onSubmit={createAuthToken}>
              <label className="field" style={{ margin: 0 }}>
                EMAIL
                <input type="email" required value={newTokenEmail} onChange={(e) => setNewTokenEmail(e.currentTarget.value)} placeholder="teammate@meridian.team" />
              </label>
              <label className="field" style={{ margin: 0 }}>
                PURPOSE
                <select value={newTokenPurpose} onChange={(e) => setNewTokenPurpose(e.currentTarget.value as "INVITE" | "PASSWORD_RESET")}>
                  <option value="INVITE">Workspace invite</option>
                  <option value="PASSWORD_RESET">Password reset</option>
                </select>
              </label>
              {newTokenPurpose === "INVITE" && (
                <label className="field" style={{ margin: 0 }}>
                  ROLE
                  <select value={newTokenRole} onChange={(e) => setNewTokenRole(e.currentTarget.value)}>
                    <option value="MEMBER">Member</option>
                    <option value="VIEWER">Viewer</option>
                    <option value="ADMIN">Admin</option>
                  </select>
                </label>
              )}
              <button type="submit" className="button button-primary" style={{ minHeight: 38 }}>
                Generate link
              </button>
            </form>
            {revealedLink && (
              <div className="callout" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <code style={{ flex: 1, wordBreak: "break-all", fontSize: 12 }}>{revealedLink}</code>
                <button type="button" className="small-button" onClick={() => copy(revealedLink, "Link")}>Copy link</button>
              </div>
            )}
            {authTokens.length > 0 && (
              <div className="table-scroll">
                <table className="audit-table">
                  <thead><tr><th>Email</th><th>Type</th><th>Status</th><th>Expires</th></tr></thead>
                  <tbody>
                    {authTokens.map((t) => (
                      <tr key={t.id}>
                        <td>{t.email}</td>
                        <td>{t.purpose.replace("_", " ")}</td>
                        <td>{t.usedAt ? "Used" : nowMs > 0 && new Date(t.expiresAt).getTime() <= nowMs ? "Expired" : "Active"}</td>
                        <td className="tabular">{formatDateTime(t.expiresAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Signed outgoing webhooks */}
          <section className="panel glass-card-strong stack" style={{ padding: 19 }}>
            <div>
              <h2 className="section-title" style={{ margin: 0 }}>Signed outgoing webhooks</h2>
              <p style={{ margin: "3px 0 0", color: "var(--muted)", fontSize: 13 }}>
                Sends HMAC-SHA256 signed POST events (<code className="inline-kbd">x-meridian-signature</code>) to external endpoints.
              </p>
            </div>
            <form className="stack" onSubmit={createWebhook}>
              <div className="form-row">
                <label className="field" style={{ margin: 0 }}>
                  NAME
                  <input required value={hookName} onChange={(e) => setHookName(e.currentTarget.value)} placeholder="CI Notifier" />
                </label>
                <label className="field" style={{ margin: 0 }}>
                  ENDPOINT URL (HTTPS/HTTP)
                  <input type="url" required value={hookUrl} onChange={(e) => setHookUrl(e.currentTarget.value)} placeholder="https://example.com/webhooks/meridian" />
                </label>
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {WEBHOOK_EVENT_OPTIONS.map((ev) => (
                  <label key={ev} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={hookEvents.includes(ev)}
                      onChange={(e) => {
                        const checked = e.currentTarget.checked;
                        setHookEvents((prev) => checked ? [...prev, ev] : prev.filter((x) => x !== ev));
                      }}
                    />
                    {ev}
                  </label>
                ))}
              </div>
              <div>
                <button className="button button-primary" type="submit" disabled={hookEvents.length === 0}>
                  Add webhook
                </button>
              </div>
            </form>
            {revealedHookSecret && (
              <div className="callout" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ fontSize: 12 }}>Signing secret (shown once):</span>
                <code style={{ flex: 1, wordBreak: "break-all", fontSize: 12 }}>{revealedHookSecret}</code>
                <button type="button" className="small-button" onClick={() => copy(revealedHookSecret, "Webhook secret")}>Copy</button>
              </div>
            )}
            {webhooks.length > 0 && (
              <div className="table-scroll">
                <table className="audit-table">
                  <thead><tr><th>Name</th><th>URL</th><th>Events</th><th>Last status</th><th /></tr></thead>
                  <tbody>
                    {webhooks.map((w) => (
                      <tr key={w.id}>
                        <td>{w.name}</td>
                        <td style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis" }}>{w.url}</td>
                        <td style={{ fontSize: 11.5 }}>{w.events.join(", ")}</td>
                        <td className="tabular">{w.lastStatus ?? "—"}</td>
                        <td>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="small-button"
                              onClick={() => void rotateSecret(w.id)}
                            >
                              Rotate secret
                            </button>
                            <button
                              type="button"
                              className="small-button reject"
                              onClick={() => void fetch(`/api/w/${slug}/webhooks`, {
                                method: "DELETE",
                                headers: { "content-type": "application/json" },
                                body: JSON.stringify({ id: w.id }),
                              }).then(() => loadAdmin())}
                            >
                              Remove
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {deliveries.length > 0 && (
              <div className="stack" style={{ gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 13.5 }}>Recent webhook deliveries &amp; dead-letter log</h3>
                <div className="table-scroll">
                  <table className="audit-table">
                    <thead><tr><th>Webhook</th><th>Event</th><th>Status</th><th>Attempts</th><th>Time</th><th /></tr></thead>
                    <tbody>
                      {deliveries.slice(0, 15).map((d) => (
                        <tr key={d.id}>
                          <td>{d.webhookName}</td>
                          <td style={{ fontSize: 11.5 }}>{d.eventName}</td>
                          <td style={{ fontSize: 11.5 }}>
                            {d.status}
                            {d.httpStatus ? ` (${d.httpStatus})` : ""}
                            {d.errorMessage ? ` — ${d.errorMessage.slice(0, 60)}` : ""}
                          </td>
                          <td className="tabular">{d.attempt}/{d.maxAttempts}</td>
                          <td className="tabular" style={{ fontSize: 11.5 }}>{formatDateTime(d.createdAt)}</td>
                          <td>
                            {(d.status === "FAILED" || d.status === "DEAD") && (
                              <button
                                type="button"
                                className="small-button"
                                onClick={() => void replayDelivery(d.id)}
                              >
                                Replay
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          {/* Scoped bot tokens */}
          <section className="panel glass-card-strong stack" style={{ padding: 19 }}>
            <div>
              <h2 className="section-title" style={{ margin: 0 }}>Scoped bot tokens</h2>
              <p style={{ margin: "3px 0 0", color: "var(--muted)", fontSize: 13 }}>
                Bearer tokens (<code className="inline-kbd">mrd_bot_…</code>) for internal scripts hitting the workspace API.
              </p>
            </div>
            <form className="form-row" style={{ alignItems: "flex-end" }} onSubmit={createBotToken}>
              <label className="field" style={{ margin: 0 }}>
                TOKEN NAME
                <input required value={botName} onChange={(e) => setBotName(e.currentTarget.value)} placeholder="Release Sync Script" />
              </label>
              <div style={{ display: "flex", gap: 10, paddingBottom: 8 }}>
                {BOT_SCOPE_OPTIONS.map((scope) => (
                  <label key={scope} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={botScopes.includes(scope)}
                      onChange={(e) => {
                        const checked = e.currentTarget.checked;
                        setBotScopes((prev) => checked ? [...prev, scope] : prev.filter((x) => x !== scope));
                      }}
                    />
                    {scope}
                  </label>
                ))}
              </div>
              <button type="submit" className="button button-primary" disabled={botScopes.length === 0} style={{ minHeight: 38 }}>
                Issue token
              </button>
            </form>
            {revealedBotToken && (
              <div className="callout" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ fontSize: 12 }}>Bot token (shown once):</span>
                <code style={{ flex: 1, wordBreak: "break-all", fontSize: 12 }}>{revealedBotToken}</code>
                <button type="button" className="small-button" onClick={() => copy(revealedBotToken, "Bot token")}>Copy</button>
              </div>
            )}
            {botTokens.length > 0 && (
              <div className="table-scroll">
                <table className="audit-table">
                  <thead><tr><th>Name</th><th>Prefix</th><th>Scopes</th><th>Status</th><th /></tr></thead>
                  <tbody>
                    {botTokens.map((t) => (
                      <tr key={t.id}>
                        <td>{t.name}</td>
                        <td className="tabular">{t.prefix}…</td>
                        <td style={{ fontSize: 11.5 }}>{t.scopes.join(", ")}</td>
                        <td>{t.revokedAt ? "Revoked" : "Active"}</td>
                        <td>
                          {!t.revokedAt && (
                            <button
                              type="button"
                              className="small-button reject"
                              onClick={() => void fetch(`/api/w/${slug}/bot-tokens`, {
                                method: "DELETE",
                                headers: { "content-type": "application/json" },
                                body: JSON.stringify({ id: t.id }),
                              }).then(() => loadAdmin())}
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Active sessions */}
          <section className="panel glass-card-strong stack" style={{ padding: 19 }}>
            <div>
              <h2 className="section-title" style={{ margin: 0 }}>Active sessions</h2>
              <p style={{ margin: "3px 0 0", color: "var(--muted)", fontSize: 13 }}>
                Review signed-in devices and revoke individual sessions immediately.
              </p>
            </div>
            {sessions.length === 0 ? (
              <p className="empty-state" style={{ margin: 0 }}>No tracked active sessions.</p>
            ) : (
              <div className="table-scroll">
                <table className="audit-table">
                  <thead><tr><th>User</th><th>Device</th><th>IP Hash</th><th>Last seen</th><th /></tr></thead>
                  <tbody>
                    {sessions.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <strong>{s.displayName}</strong>
                          <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{s.email}</div>
                        </td>
                        <td style={{ fontSize: 12, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {s.userAgent} {s.isCurrent ? "(this device)" : ""}
                        </td>
                        <td className="tabular" style={{ fontSize: 11.5, color: "var(--muted)" }}>
                          {s.ipHash ? `#${s.ipHash.slice(0, 8)}` : "—"}
                        </td>
                        <td className="tabular" style={{ fontSize: 12 }}>{formatDateTime(s.lastSeenAt)}</td>
                        <td>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button type="button" className="small-button reject" onClick={() => void revokeSession(s.id)}>
                              Revoke
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
