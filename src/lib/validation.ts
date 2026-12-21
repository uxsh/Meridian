import { DocumentKind, TaskStatus } from "@prisma/client";
import { z } from "zod";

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
  status: z.nativeEnum(TaskStatus),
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
