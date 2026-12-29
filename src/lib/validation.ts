import { AiProviderType, DocumentKind, TaskStatus, WorkspaceRole } from "@prisma/client";
import { z } from "zod";
import { validateOllamaBaseUrl } from "@/lib/ai/types";

export const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(200),
});

export const taskCreateSchema = z.object({
  title: z.string().trim().min(1).max(180),
  description: z.string().max(4000).optional(),
  projectId: z.string().optional(),
  ownerId: z.string().optional(),
  dueAt: z.string().datetime().optional(),
});

export const taskUpdateSchema = z.object({
  status: z.nativeEnum(TaskStatus).optional(),
  title: z.string().trim().min(1).max(180).optional(),
  description: z.string().max(4000).optional(),
  ownerId: z.string().min(1).nullable().optional(),
  dueAt: z.string().datetime().nullable().optional(),
  version: z.number().int().positive(),
});

export const ingestSchema = z.object({
  title: z.string().trim().min(1).max(180),
  content: z.string().min(1).max(100_000),
  kind: z.nativeEnum(DocumentKind),
  source: z.string().url().max(2000).optional(),
});

export const proposalRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(4000),
  idempotencyKey: z.string().min(8).max(128),
  multiStep: z.boolean().optional(),
  documentId: z.string().min(1).optional(),
  selectedText: z.string().max(4000).optional(),
});

const safeHttpUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((value) => {
    if (!value) return true;
    try {
      const parsed = new URL(value);
      return (
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        !parsed.username &&
        !parsed.password
      );
    } catch {
      return false;
    }
  }, "Base URL must be a valid http or https URL without embedded credentials");

export const aiConfigUpdateSchema = z
  .object({
    provider: z.nativeEnum(AiProviderType),
    model: z.string().trim().min(1).max(120),
    baseUrl: safeHttpUrlSchema.optional().nullable(),
    apiKey: z.string().trim().max(500).optional(),
    isActive: z.boolean().optional(),
    embeddingProvider: z.nativeEnum(AiProviderType).optional().nullable(),
    embeddingModel: z.string().trim().max(120).optional().nullable(),
    dailyTokenBudget: z.number().int().min(100).max(100_000_000).optional().nullable(),
    monthlyTokenBudget: z.number().int().min(100).max(1_000_000_000).optional().nullable(),
    enforceBudget: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.provider === AiProviderType.OLLAMA && data.baseUrl) {
      const check = validateOllamaBaseUrl(data.baseUrl);
      if (!check.ok) {
        ctx.addIssue({
          code: "custom",
          path: ["baseUrl"],
          message: check.error,
        });
      }
    }
    if (data.provider === AiProviderType.POLLINATIONS && data.baseUrl) {
      try {
        const parsed = new URL(data.baseUrl);
        if (parsed.protocol !== "https:" || parsed.hostname !== "text.pollinations.ai") {
          ctx.addIssue({
            code: "custom",
            path: ["baseUrl"],
            message: "Pollinations base URL must be https://text.pollinations.ai",
          });
        }
      } catch {
        ctx.addIssue({
          code: "custom",
          path: ["baseUrl"],
          message: "Invalid Pollinations base URL",
        });
      }
    }
  });

export const aiTestConnectionSchema = z
  .object({
    provider: z.nativeEnum(AiProviderType),
    model: z.string().trim().max(120).optional(),
    baseUrl: safeHttpUrlSchema.optional().nullable(),
    apiKey: z.string().trim().max(500).optional(),
    embeddingProvider: z.nativeEnum(AiProviderType).optional().nullable(),
    embeddingModel: z.string().trim().max(120).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.provider === AiProviderType.OLLAMA && data.baseUrl) {
      const check = validateOllamaBaseUrl(data.baseUrl);
      if (!check.ok) {
        ctx.addIssue({
          code: "custom",
          path: ["baseUrl"],
          message: check.error,
        });
      }
    }
    if (data.provider === AiProviderType.POLLINATIONS && data.baseUrl) {
      try {
        const parsed = new URL(data.baseUrl);
        if (parsed.protocol !== "https:" || parsed.hostname !== "text.pollinations.ai") {
          ctx.addIssue({
            code: "custom",
            path: ["baseUrl"],
            message: "Pollinations base URL must be https://text.pollinations.ai",
          });
        }
      } catch {
        ctx.addIssue({
          code: "custom",
          path: ["baseUrl"],
          message: "Invalid Pollinations base URL",
        });
      }
    }
  });

export const channelCreateSchema = z.object({
  name: z.string().trim().min(2).max(64),
  description: z.string().trim().max(300).optional(),
  topic: z.string().trim().max(240).optional(),
  isPrivate: z.boolean().optional(),
  isAnnouncement: z.boolean().optional(),
  readOnlyForViewers: z.boolean().optional(),
  memberIds: z.array(z.string().min(1)).max(50).optional(),
});

export const channelUpdateSchema = z.object({
  topic: z.string().trim().max(240).optional(),
  description: z.string().trim().max(300).optional(),
  canvas: z.string().max(50_000).optional(),
  isAnnouncement: z.boolean().optional(),
  readOnlyForViewers: z.boolean().optional(),
  retentionDays: z.number().int().min(1).max(3650).nullable().optional(),
  archived: z.boolean().optional(),
});

export const directChannelSchema = z.object({
  memberIds: z.array(z.string().min(1)).min(1).max(20),
});

export const channelMemberSchema = z.object({
  userId: z.string().min(1),
  isModerator: z.boolean().optional(),
});

export const messageCreateSchema = z.object({
  body: z.string().trim().min(1).max(8000),
  parentId: z.string().min(1).optional().nullable(),
  deliverAt: z.string().datetime().optional().nullable(),
  forwardedFromId: z.string().min(1).optional().nullable(),
});

export const messageUpdateSchema = z.object({
  body: z.string().trim().min(1).max(8000),
});

export const reactionToggleSchema = z.object({
  emoji: z.string().trim().min(1).max(64),
});

export const savedItemToggleSchema = z.object({
  messageId: z.string().min(1).optional(),
  documentId: z.string().min(1).optional(),
  note: z.string().trim().max(400).optional(),
});

export const reminderCreateSchema = z.object({
  text: z.string().trim().min(1).max(500),
  dueAt: z.string().datetime(),
  channelId: z.string().min(1).optional().nullable(),
  messageId: z.string().min(1).optional().nullable(),
});

export const forwardMessageSchema = z.object({
  targetChannelSlug: z.string().trim().min(1).max(80),
  note: z.string().trim().max(2000).optional(),
});

export const proposalRejectSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});

export const memberCreateSchema = z.object({
  email: z.string().trim().email().max(254),
  displayName: z.string().trim().min(2).max(80),
  password: z.string().min(8).max(200),
  role: z.nativeEnum(WorkspaceRole),
});

export const memberUpdateSchema = z.object({
  role: z.nativeEnum(WorkspaceRole),
});

export const authTokenCreateSchema = z.object({
  email: z.string().trim().email().max(254),
  purpose: z.enum(["INVITE", "PASSWORD_RESET"]),
  role: z.nativeEnum(WorkspaceRole).optional(),
  expiresInHours: z.number().int().min(1).max(168).optional(),
});

export const authTokenConsumeSchema = z.object({
  token: z.string().trim().min(16).max(200),
  displayName: z.string().trim().min(2).max(80).optional(),
  password: z.string().min(8).max(200),
});

export const totpVerifySchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, "Enter a 6-digit authenticator code"),
});

export const webhookCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  url: z.string().trim().url().max(500),
  events: z.array(z.string().min(1).max(64)).min(1).max(10),
});

export const botTokenCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  scopes: z.array(z.string().min(1).max(64)).min(1).max(10),
});

export const workspaceGovernanceSchema = z.object({
  retentionDays: z.number().int().min(1).max(3650).nullable().optional(),
  defaultReadOnlyForViewers: z.boolean().optional(),
});
