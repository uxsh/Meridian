import { PrismaClient } from "@prisma/client";
import { createSandboxPrisma, isDemoMode } from "@/lib/demo-mode";

const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: PrismaClient;
};

function createPrismaClient(): PrismaClient {
  if (isDemoMode()) {
    return createSandboxPrisma();
  }
  try {
    return new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    });
  } catch {
    console.warn("[AI Studio] Database not connected — using in-memory sandbox");
    return createSandboxPrisma();
  }
}

export const prisma: PrismaClient =
  globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
