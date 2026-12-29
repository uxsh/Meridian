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
  embeddingProvider: ProviderValue | null;
  embeddingModel: string | null;
  embeddingDims: number | null;
  embeddingCompatibility: string;
  embeddingWarning: string | null;
  dailyTokenBudget: number | null;
  monthlyTokenBudget: number | null;
  enforceBudget: boolean;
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
  { label: string; defaultModel: string; keyHint: string; needsKey: boolean; embeddingHint: string }
> = {
  GEMINI: {
    label: "Google Gemini",
    defaultModel: "",
    keyHint: "AIza…",
    needsKey: true,
    embeddingHint: "Optional smart search model",
  },
  OPENAI: {
    label: "OpenAI",
    defaultModel: "gpt-4o-mini",
    keyHint: "sk-…",
    needsKey: true,
    embeddingHint: "text-embedding-3-small",
  },
  ANTHROPIC: {
    label: "Anthropic",
    defaultModel: "claude-3-5-sonnet-latest",
    keyHint: "sk-ant-…",
    needsKey: true,
    embeddingHint: "Not available (uses keyword search)",
  },
  OLLAMA: {
    label: "Ollama (Self-hosted)",
    defaultModel: "llama3.2",
    keyHint: "No API key required",
    needsKey: false,
    embeddingHint: "nomic-embed-text",
  },
  POLLINATIONS: {
    label: "Pollinations.ai (No key required)",
    defaultModel: "openai",
    keyHint: "No API key required",
    needsKey: false,
    embeddingHint: "Not available (uses keyword search)",
  },
};

export function AiSettingsForm({
  slug,
  demoMode = false,
  pollinationsActive = false,
  geminiEnvModel = "",
  initialConfig,
  totalRequests,
  totalTokensEstimate,
  recentUsage,
}: {
  slug: string;
  demoMode?: boolean;
  pollinationsActive?: boolean;
  geminiEnvModel?: string;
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
    initialConfig.model ||
      (initialConfig.provider === "GEMINI"
        ? geminiEnvModel
        : PROVIDER_META[initialConfig.provider].defaultModel),
  );
  const [baseUrl, setBaseUrl] = useState(
    initialConfig.baseUrl ?? "http://localhost:11434",
  );
  const [apiKey, setApiKey] = useState("");
  const [isActive, setIsActive] = useState(
    initialConfig.configured ? initialConfig.isActive : true,
  );
  const [embeddingProvider, setEmbeddingProvider] = useState<ProviderValue | "">(
    initialConfig.embeddingProvider ?? "",
  );
  const [embeddingModel, setEmbeddingModel] = useState(
    initialConfig.embeddingModel ?? "",
  );
  const [dailyTokenBudget, setDailyTokenBudget] = useState(
    initialConfig.dailyTokenBudget ? String(initialConfig.dailyTokenBudget) : "",
  );
  const [monthlyTokenBudget, setMonthlyTokenBudget] = useState(
    initialConfig.monthlyTokenBudget ? String(initialConfig.monthlyTokenBudget) : "",
  );
  const [enforceBudget, setEnforceBudget] = useState(initialConfig.enforceBudget);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    latencyMs: number;
    error?: string;
    embeddingWarning?: string | null;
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
      setModel(
        next === "GEMINI" ? geminiEnvModel : PROVIDER_META[next].defaultModel,
      );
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
          model: model.trim() || undefined,
          baseUrl: provider === "OLLAMA" ? baseUrl.trim() : null,
          apiKey: apiKey.trim() || undefined,
          embeddingProvider: embeddingProvider || null,
          embeddingModel: embeddingModel.trim() || null,
        }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        latencyMs?: number;
        error?: string;
        embeddingCapability?: { warning?: string | null } | null;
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
        embeddingWarning: data.embeddingCapability?.warning ?? null,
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
      const resolvedModel = model.trim() || meta.defaultModel;
      if (!resolvedModel) {
        setErrorMessage("Enter a target model ID before saving.");
        setSaving(false);
        return;
      }

      const response = await fetch(`/api/w/${slug}/settings/ai`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider,
          model: resolvedModel,
          baseUrl: provider === "OLLAMA" ? baseUrl.trim() : null,
          apiKey: apiKey.trim() || undefined,
          isActive,
          embeddingProvider: embeddingProvider || null,
          embeddingModel: embeddingModel.trim() || null,
          dailyTokenBudget: dailyTokenBudget.trim()
            ? Number(dailyTokenBudget.trim())
            : null,
          monthlyTokenBudget: monthlyTokenBudget.trim()
            ? Number(monthlyTokenBudget.trim())
            : null,
          enforceBudget,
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
      setStatusMessage("Saved securely.");
      pushToast("AI settings saved.", "success");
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
        "API key removed. Built-in backup mode is now active.",
      );
      pushToast("API key removed. Backup mode active.", "info");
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
    ? `${PROVIDER_META[config.provider].label} · ${config.model || "Default model"}`
    : pollinationsActive
      ? "Live AI active (Pollinations.ai)"
      : "Built-in backup mode";
  const searchModeLabel =
    config.embeddingCompatibility === "lexical_fallback"
      ? "Keyword search"
      : "Smart search";
  const bannerDetail = config.configured
    ? config.isActive
      ? config.maskedKey
        ? `${config.maskedKey} · Search: ${searchModeLabel}`
        : `No key required · Search: ${searchModeLabel}`
      : "Paused — using built-in backup mode"
    : "No API key connected for this workspace";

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
        <span className="tabular" style={{ fontSize: 12, fontWeight: 600, color: "var(--ink)" }}>
          {bannerTone === "active"
            ? "Active"
            : bannerTone === "paused"
              ? "Paused"
              : "Fallback"}
        </span>
      </div>

      {config.embeddingWarning && (
        <div className="callout" role="status" style={{ fontSize: 13 }}>
          <strong>Search mode:</strong> {config.embeddingWarning}
        </div>
      )}

      <div className="overview-grid">
        <form className="panel glass-card-strong stack" style={{ padding: 22 }} onSubmit={handleSave}>
          {demoMode && (
            <div className="callout" role="status">
              {pollinationsActive
                ? "Demo mode runs live AI with Pollinations.ai for sample workspace data, with automatic backup if unavailable. Avoid entering private data or API keys."
                : "Demo mode does not save or test API keys. Self-host to connect your own provider."}
            </div>
          )}
          <div>
            <h2 className="section-title">Provider</h2>
            <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: 13 }}>
              {provider === "POLLINATIONS"
                ? "Free service for demos and sample data. Falls back automatically if unavailable."
                : "API keys are stored encrypted and never displayed again after saving."}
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
              CHAT / AGENT MODEL
              <input
                value={model}
                onChange={(event) => setModel(event.currentTarget.value)}
                required
                maxLength={120}
                placeholder={
                  provider === "GEMINI"
                    ? "Enter model ID (or GEMINI_MODEL)"
                    : meta.defaultModel
                }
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
              No API key required. Uses Pollinations.ai for public demo workspaces — avoid sending confidential data.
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

          <div className="form-row">
            <label className="field" style={{ margin: 0 }}>
              SEARCH MODEL (OPTIONAL)
              <select
                value={embeddingProvider}
                onChange={(event) =>
                  setEmbeddingProvider(event.currentTarget.value as ProviderValue | "")
                }
              >
                <option value="">None (Keyword search)</option>
                <option value="GEMINI">Google Gemini</option>
                <option value="OPENAI">OpenAI</option>
                <option value="OLLAMA">Ollama (Self-hosted)</option>
              </select>
            </label>
            <label className="field" style={{ margin: 0 }}>
              MODEL NAME
              <input
                value={embeddingModel}
                onChange={(event) => setEmbeddingModel(event.currentTarget.value)}
                maxLength={120}
                placeholder={meta.embeddingHint}
                disabled={!embeddingProvider}
              />
            </label>
          </div>

          <div className="form-row">
            <label className="field" style={{ margin: 0 }}>
              DAILY TOKEN BUDGET (OPTIONAL)
              <input
                type="number"
                min={100}
                step={100}
                value={dailyTokenBudget}
                onChange={(event) => setDailyTokenBudget(event.currentTarget.value)}
                placeholder="e.g. 250000"
              />
            </label>
            <label className="field" style={{ margin: 0 }}>
              MONTHLY TOKEN BUDGET (OPTIONAL)
              <input
                type="number"
                min={100}
                step={1000}
                value={monthlyTokenBudget}
                onChange={(event) => setMonthlyTokenBudget(event.currentTarget.value)}
                placeholder="e.g. 5000000"
              />
            </label>
          </div>

          <label style={{ display: "inline-flex", alignItems: "center", gap: 9, fontSize: 13, color: "var(--ink)" }}>
            <input
              type="checkbox"
              checked={enforceBudget}
              onChange={(event) => setEnforceBudget(event.currentTarget.checked)}
            />
            Enforce token budget caps before external provider calls
          </label>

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
              {testResult.embeddingWarning && (
                <div style={{ marginTop: 6, fontSize: 12.5 }}>
                  Search note: {testResult.embeddingWarning}
                </div>
              )}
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
                      <span>
                        {row.provider} · {row.model} · {row.tokensEstimate} tok{row.isEstimated ? " (est.)" : ""}
                      </span>
                    </div>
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
