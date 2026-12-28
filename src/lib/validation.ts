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
  isPrivate: z.boolean().optional(),
  memberIds: z.array(z.string().min(1)).max(50).optional(),
});

export const directChannelSchema = z.object({
  memberIds: z.array(z.string().min(1)).min(1).max(20),
});

export const channelMemberSchema = z.object({
  userId: z.string().min(1),
});

export const messageCreateSchema = z.object({
  body: z.string().trim().min(1).max(8000),
  parentId: z.string().min(1).optional().nullable(),
});

export const messageUpdateSchema = z.object({
  body: z.string().trim().min(1).max(8000),
});

export const reactionToggleSchema = z.object({
  emoji: z.string().trim().min(1).max(16),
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
