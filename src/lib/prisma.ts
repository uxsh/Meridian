import { PrismaClient } from "@prisma/client";
import { createSandboxPrisma, isDemoMode } from "@/lib/demo-mode";

const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: PrismaClient;
};

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  (isDemoMode()
    ? createSandboxPrisma()
    : new PrismaClient({
        log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
      }));

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
