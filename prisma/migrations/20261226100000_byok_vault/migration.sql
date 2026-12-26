-- AlterEnum
ALTER TYPE "EngineUsed" ADD VALUE IF NOT EXISTS 'OPENAI';
ALTER TYPE "EngineUsed" ADD VALUE IF NOT EXISTS 'ANTHROPIC';
ALTER TYPE "EngineUsed" ADD VALUE IF NOT EXISTS 'OLLAMA';

-- CreateEnum
CREATE TYPE "AiProviderType" AS ENUM ('GEMINI', 'OPENAI', 'ANTHROPIC', 'OLLAMA');

-- CreateTable
CREATE TABLE "WorkspaceAiConfig" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "provider" "AiProviderType" NOT NULL,
    "model" TEXT NOT NULL,
    "baseUrl" TEXT,
    "encryptedApiKey" TEXT NOT NULL DEFAULT '',
    "iv" TEXT NOT NULL DEFAULT '',
    "authTag" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspaceAiConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsageLog" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "provider" "AiProviderType" NOT NULL,
    "model" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "tokensEstimate" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiUsageLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceAiConfig_workspaceId_key" ON "WorkspaceAiConfig"("workspaceId");

-- CreateIndex
CREATE INDEX "AiUsageLog_workspaceId_createdAt_idx" ON "AiUsageLog"("workspaceId", "createdAt");

-- AddForeignKey
ALTER TABLE "WorkspaceAiConfig" ADD CONSTRAINT "WorkspaceAiConfig_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiUsageLog" ADD CONSTRAINT "AiUsageLog_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
