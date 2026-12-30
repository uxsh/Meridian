import { randomBytes } from "node:crypto";
import { AiProviderType } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AnthropicProvider,
  FallbackProvider,
  GeminiProvider,
  OllamaProvider,
  OpenAiProvider,
  PollinationsProvider,
  checkWorkspaceAiBudget,
  clearGeminiModelCache,
  getWorkspaceAiProvider,
} from "@/lib/ai/provider";
import { encryptSecret } from "@/lib/crypto";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

function sampleProposalJson(idempotencyKey: string, title: string): string {
  return JSON.stringify({
    type: "CREATE_TASK",
    title,
    description: "Drafted from test",
    citations: [],
    rationale: "Validated via provider adapter test.",
    idempotencyKey,
  });
}

describe("provider-agnostic AI adapters", () => {
  afterEach(() => {
    clearGeminiModelCache();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("FallbackProvider returns deterministic proposal, summary, stream, and ok connection", async () => {
    const provider = new FallbackProvider();
    const draft = await provider.generateProposal({
      workspaceId: "ws-1",
      prompt: "Ship launch notes",
      idempotencyKey: "fallback-key-1",
    });
    expect(draft.engineUsed).toBe("FALLBACK");
    expect(draft.payload.type).toBe("CREATE_TASK");
    expect(draft.payload.idempotencyKey).toBe("fallback-key-1");

    const summary = await provider.summarizeThread([
      { authorName: "Alex", body: "We should finalize the release checklist today." },
      { authorName: "Sam", body: "Agreed, I will review partner copy." },
    ]);
    expect(summary).toContain("Alex");
    expect(summary).toContain("2 messages");

    const chunks: string[] = [];
    for await (const part of provider.summarizeThreadStream([
      { authorName: "Alex", body: "Streaming fallback check." },
    ])) {
      chunks.push(part.delta);
    }
    expect(chunks.join("")).toContain("Alex");

    const conn = await provider.testConnection();
    expect(conn.ok).toBe(true);
  });

  it("GeminiProvider requires explicit config or runtime GEMINI_MODEL without hardcoded defaults", () => {
    vi.stubEnv("GEMINI_MODEL", "");
    const unconfigured = new GeminiProvider({ apiKey: "AIza-test" });
    expect(unconfigured.modelName).toBe("");

    const configuredModel = process.env.TEST_GEMINI_MODEL ?? "gemini-configured-test";
    const configured = new GeminiProvider({
      apiKey: "AIza-test",
      model: configuredModel,
    });
    expect(configured.modelName).toBe(configuredModel);
  });

  it("OpenAiProvider generates proposals, summarizes threads, and tests connection", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          choices: [
            {
              message: {
                content: sampleProposalJson("openai-key-1", "OpenAI drafted task"),
              },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          choices: [{ message: { content: "- Finalize docs\n- Review PR" } }],
        }),
      )
      .mockResolvedValueOnce(Response.json({ data: [{ id: "gpt-4o-mini" }] }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = new OpenAiProvider({ apiKey: "sk-openai-test", model: "gpt-4o-mini" });
    const draft = await provider.generateProposal({
      workspaceId: "ws-1",
      prompt: "Draft release task",
      idempotencyKey: "openai-key-1",
    });
    expect(draft.engineUsed).toBe("OPENAI");
    expect(draft.model).toBe("gpt-4o-mini");

    const summary = await provider.summarizeThread([
      { authorName: "Alex", body: "Let's wrap docs before launch." },
    ]);
    expect(summary).toContain("Finalize docs");

    const conn = await provider.testConnection();
    expect(conn.ok).toBe(true);
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      authorization: "Bearer sk-openai-test",
    });
  });

  it("AnthropicProvider parses fenced JSON proposals and tests connection", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          content: [
            {
              type: "text",
              text: `\`\`\`json\n${sampleProposalJson("anthropic-key-1", "Claude drafted task")}\n\`\`\``,
            },
          ],
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = new AnthropicProvider({
      apiKey: "sk-ant-secret",
      model: "claude-3-5-sonnet-latest",
    });
    const draft = await provider.generateProposal({
      workspaceId: "ws-1",
      prompt: "Review launch",
      idempotencyKey: "anthropic-key-1",
    });
    expect(draft.engineUsed).toBe("ANTHROPIC");
    expect(draft.payload.type).toBe("CREATE_TASK");

    const conn = await provider.testConnection();
    expect(conn.ok).toBe(false);
    expect(conn.error).toContain("401");
    expect(conn.error).not.toContain("sk-ant-secret");
  });

  it("OllamaProvider runs without an API key and strips trailing slashes", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          message: {
            content: sampleProposalJson("ollama-key-1", "Local LLM task"),
          },
        }),
      )
      .mockResolvedValueOnce(Response.json({ models: [{ name: "llama3.2" }] }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = new OllamaProvider({
      model: "llama3.2",
      baseUrl: "http://localhost:11434///",
    });
    const draft = await provider.generateProposal({
      workspaceId: "ws-1",
      prompt: "Draft local task",
      idempotencyKey: "ollama-key-1",
    });
    expect(draft.engineUsed).toBe("OLLAMA");
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("http://localhost:11434/api/chat");

    const conn = await provider.testConnection();
    expect(conn.ok).toBe(true);
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe("http://localhost:11434/api/tags");
  });

  it("rejects non-http Ollama base URLs or embedded credentials", () => {
    expect(() => new OllamaProvider({ baseUrl: "file:///etc/passwd" })).toThrow();
    expect(() => new OllamaProvider({ baseUrl: "http://user:pass@localhost:11434" })).toThrow();
  });

  it("blocks cloud metadata and private RFC1918 Ollama targets in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALLOW_PRIVATE_OLLAMA_URLS", "false");

    expect(() => new OllamaProvider({ baseUrl: "http://169.254.169.254" })).toThrow();
    expect(() => new OllamaProvider({ baseUrl: "http://metadata.google.internal" })).toThrow();
    expect(() => new OllamaProvider({ baseUrl: "http://172.16.0.10:11434" })).toThrow();
    expect(() => new OllamaProvider({ baseUrl: "http://localhost:11434" })).not.toThrow();
    expect(() => new OllamaProvider({ baseUrl: "http://127.0.0.1:11434" })).not.toThrow();
  });

  it("blocks local Ollama on hosted Vercel serverless unless explicitly overridden", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("ALLOW_PRIVATE_OLLAMA_URLS", "false");

    expect(() => new OllamaProvider({ baseUrl: "http://localhost:11434" })).toThrow(
      /hosted serverless/i,
    );
  });

  it("extracts real token usage from OpenAI, Anthropic, and Ollama responses", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          choices: [{ message: { content: "Short OpenAI summary." } }],
          usage: { prompt_tokens: 42, completion_tokens: 18, total_tokens: 60 },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          content: [{ type: "text", text: "Short Anthropic summary." }],
          usage: { input_tokens: 30, output_tokens: 15 },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          message: { content: "Short Ollama summary." },
          prompt_eval_count: 25,
          eval_count: 10,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const openAiSummary = await new OpenAiProvider({
      apiKey: "sk-test",
    }).summarizeThreadWithUsage([{ authorName: "Alex", body: "Hello" }]);
    expect(openAiSummary.usage).toEqual({
      promptTokens: 42,
      completionTokens: 18,
      totalTokens: 60,
    });

    const anthropicSummary = await new AnthropicProvider({
      apiKey: "sk-ant-test",
    }).summarizeThreadWithUsage([{ authorName: "Alex", body: "Hello" }]);
    expect(anthropicSummary.usage).toEqual({
      promptTokens: 30,
      completionTokens: 15,
      totalTokens: 45,
    });

    const ollamaSummary = await new OllamaProvider({
      baseUrl: "http://localhost:11434",
    }).summarizeThreadWithUsage([{ authorName: "Alex", body: "Hello" }]);
    expect(ollamaSummary.usage).toEqual({
      promptTokens: 25,
      completionTokens: 10,
      totalTokens: 35,
    });
  });

  it("getWorkspaceAiProvider decrypts BYOK key in memory and falls back cleanly", async () => {
    vi.stubEnv("ENCRYPTION_KEY", randomBytes(32).toString("hex"));
    vi.stubEnv("GEMINI_API_KEY", "");
    const encrypted = encryptSecret("sk-byok-openai-value");

    const baseConfigFields = {
      keyVersion: 1,
      embeddingProvider: null,
      embeddingModel: null,
      embeddingDims: null,
      embeddingCompatibility: "lexical_fallback",
      embeddingWarning: null,
      dailyTokenBudget: null,
      monthlyTokenBudget: null,
      enforceBudget: false,
    };

    const findUniqueSpy = vi
      .spyOn(prisma.workspaceAiConfig, "findUnique")
      .mockResolvedValueOnce({
        id: "cfg-1",
        workspaceId: "ws-1",
        provider: AiProviderType.OPENAI,
        model: "gpt-4o-mini",
        baseUrl: null,
        encryptedApiKey: encrypted.encryptedApiKey,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        isActive: true,
        updatedById: "user-1",
        createdAt: new Date(),
        updatedAt: new Date(),
        ...baseConfigFields,
      })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: "cfg-2",
        workspaceId: "ws-2",
        provider: AiProviderType.OPENAI,
        model: "gpt-4o-mini",
        baseUrl: null,
        encryptedApiKey: "corrupted",
        iv: "corrupted",
        authTag: "corrupted",
        isActive: true,
        updatedById: "user-1",
        createdAt: new Date(),
        updatedAt: new Date(),
        ...baseConfigFields,
      });

    const configured = await getWorkspaceAiProvider("ws-1");
    expect(configured).toBeInstanceOf(OpenAiProvider);
    expect(configured.providerType).toBe(AiProviderType.OPENAI);

    const missing = await getWorkspaceAiProvider("ws-empty");
    expect(missing).toBeInstanceOf(FallbackProvider);

    const broken = await getWorkspaceAiProvider("ws-2");
    expect(broken).toBeInstanceOf(FallbackProvider);
    expect(findUniqueSpy).toHaveBeenCalledTimes(3);
  });

  it("checkWorkspaceAiBudget enforces daily/monthly caps before calling providers", async () => {
    vi.spyOn(prisma.workspaceAiConfig, "findUnique").mockResolvedValue({
      dailyTokenBudget: 1000,
      monthlyTokenBudget: 5000,
      enforceBudget: true,
    } as never);
    vi.spyOn(prisma.aiUsageLog, "aggregate")
      .mockResolvedValueOnce({ _sum: { tokensEstimate: 950 } } as never)
      .mockResolvedValueOnce({ _sum: { tokensEstimate: 950 } } as never);

    await expect(
      checkWorkspaceAiBudget("ws-budget", 100),
    ).rejects.toBeInstanceOf(HttpError);
  });

  it("PollinationsProvider works without an API key, filters unverified citations, and falls back on errors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          model: "openai-fast",
          choices: [
            {
              message: {
                content: JSON.stringify({
                  type: "CREATE_TASK",
                  title: "Run load test",
                  description: "Validate SSE reconnects",
                  citations: [
                    { documentId: "doc-1", chunkId: "chunk-1", quote: "real excerpt" },
                    { documentId: "doc-fake", chunkId: "chunk-fake", quote: "invented" },
                  ],
                  rationale: "Referenced in week 42 update.",
                  idempotencyKey: "poll-key-1",
                }),
              },
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 45, total_tokens: 165 },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          choices: [{ message: { content: "- Check staging backoff\n- Pair on tests" } }],
          usage: { prompt_tokens: 80, completion_tokens: 20, total_tokens: 100 },
        }),
      )
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = new PollinationsProvider();
    const draft = await provider.generateProposal({
      workspaceId: "ws-1",
      prompt: "Load test SSE",
      idempotencyKey: "poll-key-1",
      context: [
        {
          documentId: "doc-1",
          chunkId: "chunk-1",
          quote: "real excerpt",
          sectionTitle: "Release Plan",
        },
      ],
    });
    expect(draft.engineUsed).toBe("POLLINATIONS");
    expect(draft.model).toBe("openai-fast");
    expect(draft.payload.citations).toEqual([
      { documentId: "doc-1", chunkId: "chunk-1", quote: "real excerpt" },
    ]);
    expect(draft.usage?.totalTokens).toBe(165);

    const summary = await provider.summarizeThreadWithUsage([
      { authorName: "Maya", body: "Seeing 429 spikes on staging." },
    ]);
    expect(summary.text).toContain("Check staging backoff");
    expect(summary.usage?.totalTokens).toBe(100);

    const fallbackDraft = await provider.generateProposal({
      workspaceId: "ws-1",
      prompt: "Fallback check",
      idempotencyKey: "poll-key-2",
    });
    expect(fallbackDraft.engineUsed).toBe("FALLBACK");
  });

  it("PollinationsProvider rejects custom non-Pollinations hosts", () => {
    expect(
      () => new PollinationsProvider({ baseUrl: "https://evil.example.com" }),
    ).toThrow();
    expect(
      () => new PollinationsProvider({ baseUrl: "http://text.pollinations.ai" }),
    ).toThrow();
  });
});
