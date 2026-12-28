"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/app/components/toast-provider";
import { formatDate, formatNumber } from "@/lib/format-date";

type ProviderValue = "GEMINI" | "OPENAI" | "ANTHROPIC" | "OLLAMA" | "POLLINATIONS";

type MaskedConfig = {
  configured: boolean;
  provider: ProviderValue;
  model: string;
  baseUrl: string | null;
  isActive: boolean;
  maskedKey: string | null;
  updatedAt: string | null;
};

type UsageRow = {
  id: string;
  provider: ProviderValue;
  model: string;
  action: string;
  tokensEstimate: number;
  isEstimated: boolean;
  createdAt: string;
};

const PROVIDER_META: Record<
  ProviderValue,
  { label: string; defaultModel: string; keyHint: string; needsKey: boolean }
> = {
  GEMINI: {
    label: "Google Gemini",
    defaultModel: "gemini-2.5-flash",
    keyHint: "AIza…",
    needsKey: true,
  },
  OPENAI: {
    label: "OpenAI",
    defaultModel: "gpt-4o-mini",
    keyHint: "sk-…",
    needsKey: true,
  },
  ANTHROPIC: {
    label: "Anthropic",
    defaultModel: "claude-3-5-sonnet-latest",
    keyHint: "sk-ant-…",
    needsKey: true,
  },
  OLLAMA: {
    label: "Ollama (Self-hosted)",
    defaultModel: "llama3.2",
    keyHint: "No API key required",
    needsKey: false,
  },
  POLLINATIONS: {
    label: "Pollinations.ai (Keyless demo only)",
    defaultModel: "openai",
    keyHint: "No API key required (public gateway)",
    needsKey: false,
  },
};

export function AiSettingsForm({
  slug,
  demoMode = false,
  pollinationsActive = false,
  initialConfig,
  totalRequests,
  totalTokensEstimate,
  recentUsage,
}: {
  slug: string;
  demoMode?: boolean;
  pollinationsActive?: boolean;
  initialConfig: MaskedConfig;
  totalRequests: number;
  totalTokensEstimate: number;
  recentUsage: UsageRow[];
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [config, setConfig] = useState<MaskedConfig>(initialConfig);
  const [provider, setProvider] = useState<ProviderValue>(initialConfig.provider);
  const [model, setModel] = useState(
    initialConfig.model || PROVIDER_META[initialConfig.provider].defaultModel,
  );
  const [baseUrl, setBaseUrl] = useState(
    initialConfig.baseUrl ?? "http://localhost:11434",
  );
  const [apiKey, setApiKey] = useState("");
  const [isActive, setIsActive] = useState(
    initialConfig.configured ? initialConfig.isActive : true,
  );
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    latencyMs: number;
    error?: string;
  } | null>(null);

  const meta = PROVIDER_META[provider];
  const hasSavedKeyForSelectedProvider =
    config.configured &&
    config.provider === provider &&
    config.maskedKey !== null &&
    meta.needsKey;

  function handleProviderChange(next: ProviderValue) {
    setProvider(next);
    setApiKey("");
    setTestResult(null);
    setErrorMessage("");
    setStatusMessage("");
    if (config.configured && config.provider === next) {
      setModel(config.model);
      setBaseUrl(config.baseUrl ?? "http://localhost:11434");
    } else {
      setModel(PROVIDER_META[next].defaultModel);
      if (next === "OLLAMA") {
        setBaseUrl("http://localhost:11434");
      }
    }
  }

  async function handleTestConnection() {
    setTesting(true);
    setTestResult(null);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch(`/api/w/${slug}/settings/ai/test`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider,
          model: model.trim() || meta.defaultModel,
          baseUrl: provider === "OLLAMA" ? baseUrl.trim() : null,
          apiKey: apiKey.trim() || undefined,
        }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        latencyMs?: number;
        error?: string;
      };
      if (!response.ok) {
        const msg = data.error ?? "Connection test failed.";
        setErrorMessage(msg);
        pushToast(msg, "error");
        return;
      }
      const ok = Boolean(data.ok);
      setTestResult({
        ok,
        latencyMs: data.latencyMs ?? 0,
        error: data.error,
      });
      pushToast(
        ok
          ? `Connection succeeded (${data.latencyMs ?? 0} ms).`
          : `Connection failed: ${data.error ?? "Unknown error"}`,
        ok ? "success" : "error",
      );
    } catch {
      setErrorMessage("Could not reach the connection test endpoint.");
      pushToast("Could not reach the connection test endpoint.", "error");
    } finally {
      setTesting(false);
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await fetch(`/api/w/${slug}/settings/ai`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider,
          model: model.trim() || meta.defaultModel,
          baseUrl: provider === "OLLAMA" ? baseUrl.trim() : null,
          apiKey: apiKey.trim() || undefined,
          isActive,
        }),
      });
      const data = (await response.json()) as {
        config?: MaskedConfig;
        error?: string;
      };
      if (!response.ok || !data.config) {
        const msg = data.error ?? "Could not save AI settings.";
        setErrorMessage(msg);
        pushToast(msg, "error");
        return;
      }
      setConfig(data.config);
      setApiKey("");
      setStatusMessage("Saved and encrypted at rest with AES-256-GCM.");
      pushToast("AI settings saved and encrypted.", "success");
      router.refresh();
    } catch {
      setErrorMessage("Network error while saving AI settings.");
      pushToast("Network error while saving AI settings.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    setErrorMessage("");
    setStatusMessage("");
    setTestResult(null);
    try {
      const response = await fetch(`/api/w/${slug}/settings/ai`, {
        method: "DELETE",
      });
      const data = (await response.json()) as {
        config?: MaskedConfig;
        error?: string;
      };
      if (!response.ok || !data.config) {
        const msg = data.error ?? "Could not delete AI configuration.";
        setErrorMessage(msg);
        pushToast(msg, "error");
        return;
      }
      setConfig(data.config);
      setApiKey("");
      setStatusMessage(
        "Workspace AI key deleted. Meridian now uses deterministic fallback mode.",
      );
      pushToast("Provider key deleted. Fallback mode active.", "info");
      router.refresh();
    } catch {
      setErrorMessage("Network error while deleting AI configuration.");
      pushToast("Network error while deleting AI configuration.", "error");
    } finally {
      setDeleting(false);
    }
  }

  const bannerTone =
    config.configured && config.isActive
      ? "active"
      : config.configured && !config.isActive
        ? "paused"
        : "";
  const bannerLabel = config.configured
    ? `${PROVIDER_META[config.provider].label} · ${config.model}`
    : pollinationsActive
      ? "Demo gateway active (Pollinations.ai)"
      : "Deterministic fallback mode";
  const bannerDetail = config.configured
    ? config.isActive
      ? config.maskedKey
        ? `Encrypted key ${config.maskedKey}`
        : "No key required"
      : "Provider paused — proposals use fallback mode"
    : "No BYOK key stored for this workspace";

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div
        className={`provider-status-banner${bannerTone ? ` ${bannerTone}` : ""}`}
        role="status"
        aria-label="Current AI provider status"
      >
        <div style={{ display: "grid", gap: 2 }}>
          <strong style={{ fontSize: 14, color: "var(--ink)" }}>{bannerLabel}</strong>
          <span className="tabular" style={{ fontSize: 12.5, color: "var(--muted)" }}>
            {bannerDetail}
          </span>
        </div>
        <span
          className={`pill ${
            bannerTone === "active"
              ? "pill-done"
              : bannerTone === "paused"
                ? "pill-risk"
                : ""
          }`}
        >
          <span className="pill-dot" aria-hidden="true" />
          {bannerTone === "active"
            ? "Active"
            : bannerTone === "paused"
              ? "Paused"
              : "Fallback"}
        </span>
      </div>

      <div className="overview-grid">
      <form className="panel glass-card-strong stack" style={{ padding: 22 }} onSubmit={handleSave}>
        {demoMode && (
          <div className="callout" role="status">
            {pollinationsActive
              ? "Demo mode runs live AI via Pollinations.ai (public keyless gateway) for synthetic workspace data only, with automatic fallback. Do not enter private data or API keys."
              : "Demo mode does not save or test API keys. Self-host with Docker to connect a provider."}
          </div>
        )}
        <div>
          <h2 className="section-title">Provider</h2>
          <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: 13 }}>
            {provider === "POLLINATIONS"
              ? "Public keyless endpoint for demos and non-sensitive data only. Automatically falls back if unavailable."
              : "Keys are encrypted at rest with AES-256-GCM and never shown again after saving."}
          </p>
        </div>

        <div className="form-row">
          <label className="field" style={{ margin: 0 }}>
            PROVIDER
            <select
              value={provider}
              onChange={(event) =>
                handleProviderChange(event.currentTarget.value as ProviderValue)
              }
            >
              {Object.entries(PROVIDER_META).map(([value, info]) => (
                <option key={value} value={value}>
                  {info.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field" style={{ margin: 0 }}>
            MODEL
            <input
              value={model}
              onChange={(event) => setModel(event.currentTarget.value)}
              required
              maxLength={120}
              placeholder={meta.defaultModel}
            />
          </label>
        </div>

        {provider === "OLLAMA" ? (
          <label className="field" style={{ margin: 0 }}>
            OLLAMA BASE URL
            <input
              type="url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.currentTarget.value)}
              required
              maxLength={500}
              placeholder="http://localhost:11434"
            />
          </label>
        ) : provider === "POLLINATIONS" ? (
          <div className="callout" style={{ fontSize: 13 }}>
            No API key required. Uses <strong>https://text.pollinations.ai</strong> — ideal for public demo workspaces. Never send confidential or private company data through this gateway.
          </div>
        ) : (
          <label className="field" style={{ margin: 0 }}>
            {hasSavedKeyForSelectedProvider ? "ROTATE API KEY (LEAVE BLANK TO KEEP CURRENT)" : "API KEY"}
            <input
              type="password"
              autoComplete="new-password"
              value={apiKey}
              onChange={(event) => setApiKey(event.currentTarget.value)}
              required={!hasSavedKeyForSelectedProvider}
              maxLength={500}
              placeholder={
                hasSavedKeyForSelectedProvider ? "Configured ••••" : meta.keyHint
              }
            />
          </label>
        )}

        <label style={{ display: "inline-flex", alignItems: "center", gap: 9, fontSize: 13, color: "var(--ink)" }}>
          <input
            type="checkbox"
            checked={isActive}
            onChange={(event) => setIsActive(event.currentTarget.checked)}
          />
          Enable this provider for workspace proposals and thread summaries
        </label>

        {testResult && (
          <div className={testResult.ok ? "callout" : "form-error"} role="status">
            {testResult.ok
              ? `Connection succeeded (${testResult.latencyMs} ms).`
              : `Connection failed (${testResult.latencyMs} ms): ${testResult.error ?? "Unknown error"}`}
          </div>
        )}
        {errorMessage && <p className="form-error" role="alert" style={{ margin: 0 }}>{errorMessage}</p>}
        {statusMessage && <p className="success-message" role="status" style={{ margin: 0 }}>{statusMessage}</p>}

        <div className="inbox-actions" style={{ justifyContent: "space-between" }}>
          <div className="inbox-actions">
            <button
              className="button button-primary"
              type="submit"
              disabled={demoMode || saving || testing || deleting}
            >
              {saving ? "Saving…" : config.configured ? "Save changes" : "Save key"}
            </button>
            <button
              className="button button-outline"
              type="button"
              disabled={demoMode || testing || saving || deleting}
              onClick={() => void handleTestConnection()}
            >
              {testing ? "Testing…" : "Test connection"}
            </button>
          </div>
          {config.configured && (
            <button
              className="small-button"
              type="button"
              disabled={demoMode || deleting || saving || testing}
              style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
              onClick={() => void handleDelete()}
            >
              {deleting ? "Deleting…" : "Delete key"}
            </button>
          )}
        </div>
      </form>

      <div className="stack">
        <section className="panel glass-card-strong">
          <div className="panel-head">
            <h2>Usage summary</h2>
            <span className="tabular">{totalRequests} call{totalRequests === 1 ? "" : "s"}</span>
          </div>
          <div style={{ padding: 20 }}>
            <div className="metric-label">Tokens (exact + estimated)</div>
            <div className="metric-value tabular" style={{ marginTop: 8, fontSize: 34 }}>
              {formatNumber(totalTokensEstimate)}
            </div>
            <p style={{ margin: "8px 0 0", color: "var(--muted)", fontSize: 12 }}>
              Uses exact provider token counts when returned and estimates otherwise. Never stores raw prompts, message bodies, or API keys.
            </p>
          </div>
        </section>

        <section className="panel glass-card-strong">
          <div className="panel-head">
            <h2>Recent AI activity</h2>
            <span className="tabular">Last {recentUsage.length}</span>
          </div>
          {recentUsage.length === 0 ? (
            <div className="empty-state" style={{ padding: 28 }}>
              No provider usage recorded yet.
            </div>
          ) : (
            <div>
              {recentUsage.map((row) => (
                <article className="task-row" key={row.id} style={{ padding: "12px 18px" }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>{row.action.replaceAll("_", " ").toLowerCase()}</strong>
                    <span>{row.provider} · {row.model}</span>
                  </div>
                  <span className="pill tabular">
                    {row.tokensEstimate} tok{row.isEstimated ? " (est.)" : ""}
                  </span>
                  <span className="tabular" style={{ fontSize: 11, color: "var(--muted)" }}>
                    {formatDate(row.createdAt)}
                  </span>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
    </div>
  );
}
