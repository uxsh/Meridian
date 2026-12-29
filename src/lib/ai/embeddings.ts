import { GoogleGenAI } from "@google/genai";
import { AiProviderType } from "@prisma/client";
import { isRecord, normalizeBaseUrl, validateOllamaBaseUrl } from "@/lib/ai/types";

export const CANONICAL_EMBEDDING_DIM = 768;

export type EmbeddingCompatibility =
  | "native_768"
  | "matryoshka_768"
  | "lexical_fallback";

export type EmbeddingCapabilityResult = {
  compatible: boolean;
  compatibility: EmbeddingCompatibility;
  dimensions: number | null;
  provider: AiProviderType | null;
  model: string | null;
  warning: string | null;
};

export type EmbeddingConfigInput = {
  provider?: AiProviderType | null;
  model?: string | null;
  apiKey?: string | null;
  baseUrl?: string | null;
};

export type EmbeddingVectorResult =
  | {
      ok: true;
      embedding: number[];
      model: string;
      dimensions: 768;
      compatibility: "native_768" | "matryoshka_768";
    }
  | {
      ok: false;
      compatibility: "lexical_fallback";
      warning: string;
      actualDimensions?: number;
    };

/**
 * Normalizes a canonical 768-d vector to unit L2 norm.
 * Throws if the vector does not have exact length 768 (never truncates or projects).
 */
export function l2Normalize768(vector: number[]): number[] {
  if (vector.length !== CANONICAL_EMBEDDING_DIM) {
    throw new Error(
      `Expected ${CANONICAL_EMBEDDING_DIM}-d embedding vector, received ${vector.length}-d`,
    );
  }
  let sumSq = 0;
  for (let i = 0; i < vector.length; i += 1) {
    const v = vector[i];
    if (!Number.isFinite(v)) {
      throw new Error("Embedding vector contains non-finite values");
    }
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0) return [...vector];
  return vector.map((v) => v / norm);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function supportsOpenAiMatryoshka768(model: string): boolean {
  const lower = model.trim().toLowerCase();
  return /^text-embedding-3-(small|large)$/.test(lower);
}

function isKnownNative768Model(provider: AiProviderType, model: string): boolean {
  const lower = model.trim().toLowerCase();
  if (provider === AiProviderType.OLLAMA) {
    return (
      lower.startsWith("nomic-embed-text") ||
      lower.startsWith("bge-base") ||
      lower.startsWith("embeddinggemma")
    );
  }
  if (provider === AiProviderType.GEMINI) {
    return lower.includes("embedding");
  }
  return false;
}

/**
 * Resolves explicit embedding provider/model configuration without hardcoded unverified defaults.
 */
export function resolveEmbeddingConfig(
  input?: EmbeddingConfigInput | null,
): EmbeddingConfigInput {
  const provider =
    input?.provider ??
    ((process.env.EMBEDDING_PROVIDER?.trim().toUpperCase() as AiProviderType | undefined) || null);
  const model = input?.model?.trim() || process.env.EMBEDDING_MODEL?.trim() || null;
  return {
    provider,
    model,
    apiKey: input?.apiKey?.trim() || (provider === AiProviderType.GEMINI ? process.env.GEMINI_API_KEY?.trim() : null),
    baseUrl: input?.baseUrl ?? null,
  };
}

/**
 * Evaluates whether the configured embedding provider/model can produce exact 768-d vectors
 * natively or via Matryoshka dimensionality reduction. Never truncates or projects mismatched outputs.
 */
export async function inspectEmbeddingCapability(
  rawInput?: EmbeddingConfigInput | null,
  options?: { liveProbe?: boolean },
): Promise<EmbeddingCapabilityResult> {
  const cfg = resolveEmbeddingConfig(rawInput);

  if (!cfg.provider || !cfg.model) {
    return {
      compatible: false,
      compatibility: "lexical_fallback",
      dimensions: null,
      provider: cfg.provider ?? null,
      model: cfg.model ?? null,
      warning:
        "Keyword search is active. Connect a search model to enable smart semantic search.",
    };
  }

  if (
    cfg.provider === AiProviderType.ANTHROPIC ||
    cfg.provider === AiProviderType.POLLINATIONS
  ) {
    return {
      compatible: false,
      compatibility: "lexical_fallback",
      dimensions: null,
      provider: cfg.provider,
      model: cfg.model,
      warning: `${cfg.provider} does not support smart semantic search; using lexical keyword search instead.`,
    };
  }

  if (cfg.provider === AiProviderType.OPENAI) {
    if (!cfg.apiKey) {
      return {
        compatible: false,
        compatibility: "lexical_fallback",
        dimensions: null,
        provider: cfg.provider,
        model: cfg.model,
        warning:
          "OpenAI API key is missing for smart search; using keyword search instead.",
      };
    }
    if (supportsOpenAiMatryoshka768(cfg.model)) {
      return {
        compatible: true,
        compatibility: "matryoshka_768",
        dimensions: CANONICAL_EMBEDDING_DIM,
        provider: cfg.provider,
        model: cfg.model,
        warning: null,
      };
    }
    if (options?.liveProbe) {
      const probe = await embedTextCanonical("capability probe", cfg);
      if (probe.ok) {
        return {
          compatible: true,
          compatibility: probe.compatibility,
          dimensions: CANONICAL_EMBEDDING_DIM,
          provider: cfg.provider,
          model: cfg.model,
          warning: null,
        };
      }
      return {
        compatible: false,
        compatibility: "lexical_fallback",
        dimensions: probe.actualDimensions ?? null,
        provider: cfg.provider,
        model: cfg.model,
        warning: probe.warning,
      };
    }
    return {
      compatible: false,
      compatibility: "lexical_fallback",
      dimensions: null,
      provider: cfg.provider,
      model: cfg.model,
      warning: `Search model "${cfg.model}" is not supported; using keyword search instead.`,
    };
  }

  if (cfg.provider === AiProviderType.GEMINI) {
    if (!cfg.apiKey) {
      return {
        compatible: false,
        compatibility: "lexical_fallback",
        dimensions: null,
        provider: cfg.provider,
        model: cfg.model,
        warning:
          "Gemini API key is missing for smart search; using keyword search instead.",
      };
    }
    if (options?.liveProbe) {
      const probe = await embedTextCanonical("capability probe", cfg);
      if (probe.ok) {
        return {
          compatible: true,
          compatibility: probe.compatibility,
          dimensions: CANONICAL_EMBEDDING_DIM,
          provider: cfg.provider,
          model: cfg.model,
          warning: null,
        };
      }
      return {
        compatible: false,
        compatibility: "lexical_fallback",
        dimensions: probe.actualDimensions ?? null,
        provider: cfg.provider,
        model: cfg.model,
        warning: probe.warning,
      };
    }
    if (isKnownNative768Model(cfg.provider, cfg.model)) {
      return {
        compatible: true,
        compatibility: "matryoshka_768",
        dimensions: CANONICAL_EMBEDDING_DIM,
        provider: cfg.provider,
        model: cfg.model,
        warning: null,
      };
    }
    return {
      compatible: false,
      compatibility: "lexical_fallback",
      dimensions: null,
      provider: cfg.provider,
      model: cfg.model,
      warning: `Gemini model "${cfg.model}" is not supported for smart search; using keyword search instead.`,
    };
  }

  // OLLAMA
  if (options?.liveProbe) {
    const probe = await embedTextCanonical("capability probe", cfg);
    if (probe.ok) {
      return {
        compatible: true,
        compatibility: "native_768",
        dimensions: CANONICAL_EMBEDDING_DIM,
        provider: cfg.provider,
        model: cfg.model,
        warning: null,
      };
    }
    return {
      compatible: false,
      compatibility: "lexical_fallback",
      dimensions: probe.actualDimensions ?? null,
      provider: cfg.provider,
      model: cfg.model,
      warning: probe.warning,
    };
  }

  if (isKnownNative768Model(cfg.provider, cfg.model)) {
    return {
      compatible: true,
      compatibility: "native_768",
      dimensions: CANONICAL_EMBEDDING_DIM,
      provider: cfg.provider,
      model: cfg.model,
      warning: null,
    };
  }

  return {
    compatible: false,
    compatibility: "lexical_fallback",
    dimensions: null,
    provider: cfg.provider,
    model: cfg.model,
    warning: `Ollama model "${cfg.model}" is not confirmed compatible with smart search; test the connection or use keyword search.`,
  };
}

/**
 * Generates an L2-normalized 768-d vector ONLY if the provider returns exact 768-d output
 * natively or via Matryoshka reduction. Never slices, pads, or projects mismatched vectors.
 */
export async function embedTextCanonical(
  text: string,
  rawInput?: EmbeddingConfigInput | null,
): Promise<EmbeddingVectorResult> {
  const cfg = resolveEmbeddingConfig(rawInput);
  if (!cfg.provider || !cfg.model) {
    return {
      ok: false,
      compatibility: "lexical_fallback",
      warning: "No embedding provider/model configured.",
    };
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return {
      ok: false,
      compatibility: "lexical_fallback",
      warning: "Cannot embed empty text.",
    };
  }

  if (cfg.provider === AiProviderType.GEMINI) {
    if (!cfg.apiKey) {
      return {
        ok: false,
        compatibility: "lexical_fallback",
        warning: "Gemini API key is missing.",
      };
    }
    try {
      const ai = new GoogleGenAI({
        apiKey: cfg.apiKey,
        httpOptions: { headers: { "User-Agent": "aistudio-build" } },
      });
      const res = await ai.models.embedContent({
        model: cfg.model,
        contents: trimmed,
        config: { outputDimensionality: CANONICAL_EMBEDDING_DIM },
      });
      const values = res.embeddings?.[0]?.values;
      if (!Array.isArray(values)) {
        return {
          ok: false,
          compatibility: "lexical_fallback",
          warning: "Gemini embedding response did not include values.",
        };
      }
      if (values.length !== CANONICAL_EMBEDDING_DIM) {
        return {
          ok: false,
          compatibility: "lexical_fallback",
          actualDimensions: values.length,
          warning: `Gemini model "${cfg.model}" returned ${values.length}-d vectors instead of 768-d; skipped vector indexing and using lexical retrieval.`,
        };
      }
      return {
        ok: true,
        embedding: l2Normalize768(values),
        model: cfg.model,
        dimensions: CANONICAL_EMBEDDING_DIM,
        compatibility: "matryoshka_768",
      };
    } catch (error) {
      return {
        ok: false,
        compatibility: "lexical_fallback",
        warning: error instanceof Error ? error.message : "Gemini embedding request failed",
      };
    }
  }

  if (cfg.provider === AiProviderType.OPENAI) {
    if (!cfg.apiKey) {
      return {
        ok: false,
        compatibility: "lexical_fallback",
        warning: "OpenAI API key is missing.",
      };
    }
    try {
      const baseUrl = normalizeBaseUrl(cfg.baseUrl ?? "", "https://api.openai.com");
      const supportsReduction = supportsOpenAiMatryoshka768(cfg.model);
      const bodyPayload: Record<string, unknown> = {
        model: cfg.model,
        input: trimmed,
        ...(supportsReduction ? { dimensions: CANONICAL_EMBEDDING_DIM } : {}),
      };
      const res = await fetch(`${baseUrl}/v1/embeddings`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify(bodyPayload),
      });
      if (!res.ok) {
        return {
          ok: false,
          compatibility: "lexical_fallback",
          warning: `OpenAI embeddings returned HTTP ${res.status}`,
        };
      }
      const json: unknown = await res.json();
      const values =
        isRecord(json) &&
        Array.isArray(json.data) &&
        isRecord(json.data[0]) &&
        Array.isArray(json.data[0].embedding)
          ? (json.data[0].embedding as number[])
          : null;
      if (!values) {
        return {
          ok: false,
          compatibility: "lexical_fallback",
          warning: "OpenAI embeddings response missing vector data.",
        };
      }
      if (values.length !== CANONICAL_EMBEDDING_DIM) {
        return {
          ok: false,
          compatibility: "lexical_fallback",
          actualDimensions: values.length,
          warning: `Model "${cfg.model}" returned ${values.length}-d vectors without Matryoshka 768-d reduction; using tsvector lexical retrieval instead of degraded vectors.`,
        };
      }
      return {
        ok: true,
        embedding: l2Normalize768(values),
        model: cfg.model,
        dimensions: CANONICAL_EMBEDDING_DIM,
        compatibility: supportsReduction ? "matryoshka_768" : "native_768",
      };
    } catch (error) {
      return {
        ok: false,
        compatibility: "lexical_fallback",
        warning: error instanceof Error ? error.message : "OpenAI embedding request failed",
      };
    }
  }

  if (cfg.provider === AiProviderType.OLLAMA) {
    const check = validateOllamaBaseUrl(cfg.baseUrl ?? "http://localhost:11434");
    if (!check.ok) {
      return {
        ok: false,
        compatibility: "lexical_fallback",
        warning: check.error,
      };
    }
    try {
      const res = await fetch(`${check.url}/api/embeddings`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: cfg.model, prompt: trimmed }),
      });
      if (!res.ok) {
        return {
          ok: false,
          compatibility: "lexical_fallback",
          warning: `Ollama embeddings returned HTTP ${res.status}`,
        };
      }
      const json: unknown = await res.json();
      const values =
        isRecord(json) && Array.isArray(json.embedding)
          ? (json.embedding as number[])
          : null;
      if (!values) {
        return {
          ok: false,
          compatibility: "lexical_fallback",
          warning: "Ollama embeddings response missing vector data.",
        };
      }
      if (values.length !== CANONICAL_EMBEDDING_DIM) {
        return {
          ok: false,
          compatibility: "lexical_fallback",
          actualDimensions: values.length,
          warning: `Ollama model "${cfg.model}" outputs ${values.length}-d vectors instead of 768-d; skipped vector indexing and using lexical retrieval.`,
        };
      }
      return {
        ok: true,
        embedding: l2Normalize768(values),
        model: cfg.model,
        dimensions: CANONICAL_EMBEDDING_DIM,
        compatibility: "native_768",
      };
    } catch (error) {
      return {
        ok: false,
        compatibility: "lexical_fallback",
        warning: error instanceof Error ? error.message : "Ollama embedding request failed",
      };
    }
  }

  return {
    ok: false,
    compatibility: "lexical_fallback",
    warning: `${cfg.provider} does not support 768-d vector embeddings.`,
  };
}
