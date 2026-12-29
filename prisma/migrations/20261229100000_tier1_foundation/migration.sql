-- Meridian Tier-1 Foundation Migration
-- Reconciles full-text search vectors, adds pgvector 768-d embeddings,
-- CRDT collaborative documents, object storage metadata, keyring versioning,
-- AI token budgets, keyset cursor indexes, and webhook delivery logs.

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS vector;
EXCEPTION WHEN insufficient_privilege OR undefined_file THEN
  RAISE NOTICE 'Skipping pgvector extension creation (unavailable or insufficient privilege)';
END $$;

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "totpKeyVersion" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "WorkspaceAiConfig"
  ADD COLUMN IF NOT EXISTS "keyVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "embeddingProvider" "AiProviderType",
  ADD COLUMN IF NOT EXISTS "embeddingModel" TEXT,
  ADD COLUMN IF NOT EXISTS "embeddingDims" INTEGER,
  ADD COLUMN IF NOT EXISTS "embeddingCompatibility" TEXT NOT NULL DEFAULT 'lexical_fallback',
  ADD COLUMN IF NOT EXISTS "embeddingWarning" TEXT,
  ADD COLUMN IF NOT EXISTS "monthlyTokenBudget" INTEGER,
  ADD COLUMN IF NOT EXISTS "dailyTokenBudget" INTEGER,
  ADD COLUMN IF NOT EXISTS "enforceBudget" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "WorkspaceDocument"
  ADD COLUMN IF NOT EXISTS "channelId" TEXT,
  ADD COLUMN IF NOT EXISTS "storageKey" TEXT,
  ADD COLUMN IF NOT EXISTS "storageProvider" TEXT,
  ADD COLUMN IF NOT EXISTS "thumbnailKey" TEXT,
  ADD COLUMN IF NOT EXISTS "scanStatus" TEXT NOT NULL DEFAULT 'VERIFIED',
  ADD COLUMN IF NOT EXISTS "scanDetail" TEXT,
  ADD COLUMN IF NOT EXISTS "scannedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "collaborativeContent" TEXT,
  ADD COLUMN IF NOT EXISTS "docVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "snapshotSeq" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "indexedDocVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "indexedEmbeddingModel" TEXT,
  ADD COLUMN IF NOT EXISTS "indexedEmbeddingDims" INTEGER,
  ADD COLUMN IF NOT EXISTS "indexingStatus" TEXT NOT NULL DEFAULT 'IDLE',
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS "WorkspaceDocument_workspaceId_channelId_idx"
  ON "WorkspaceDocument"("workspaceId", "channelId");

ALTER TABLE "DocumentChunk"
  ADD COLUMN IF NOT EXISTS "sectionTitle" TEXT,
  ADD COLUMN IF NOT EXISTS "headingPath" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "parentChunkId" TEXT REFERENCES "DocumentChunk"("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "tokenCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "embeddingModel" TEXT,
  ADD COLUMN IF NOT EXISTS "embeddingDims" INTEGER;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
    ALTER TABLE "DocumentChunk"
      ADD COLUMN IF NOT EXISTS "embedding" vector(768);
    CREATE INDEX IF NOT EXISTS "DocumentChunk_embedding_hnsw_idx"
      ON "DocumentChunk" USING hnsw ("embedding" vector_cosine_ops);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "DocumentUpdate" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "documentId" TEXT NOT NULL REFERENCES "WorkspaceDocument"("id") ON DELETE CASCADE,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE,
  "docVersion" INTEGER NOT NULL,
  "authorId" TEXT,
  "updateData" BYTEA NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "DocumentUpdate_documentId_docVersion_key"
  ON "DocumentUpdate"("documentId", "docVersion");
CREATE INDEX IF NOT EXISTS "DocumentUpdate_workspaceId_documentId_docVersion_idx"
  ON "DocumentUpdate"("workspaceId", "documentId", "docVersion");

CREATE TABLE IF NOT EXISTS "DocumentSnapshot" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "documentId" TEXT NOT NULL REFERENCES "WorkspaceDocument"("id") ON DELETE CASCADE,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE,
  "snapshotSeq" INTEGER NOT NULL,
  "docVersion" INTEGER NOT NULL,
  "label" TEXT NOT NULL,
  "authorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "yjsState" BYTEA NOT NULL,
  "textContent" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "DocumentSnapshot_documentId_snapshotSeq_key"
  ON "DocumentSnapshot"("documentId", "snapshotSeq");
CREATE INDEX IF NOT EXISTS "DocumentSnapshot_workspaceId_documentId_snapshotSeq_idx"
  ON "DocumentSnapshot"("workspaceId", "documentId", "snapshotSeq");

ALTER TABLE "CustomEmoji"
  ALTER COLUMN "imageData" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "storageKey" TEXT,
  ADD COLUMN IF NOT EXISTS "storageProvider" TEXT,
  ADD COLUMN IF NOT EXISTS "scanStatus" TEXT NOT NULL DEFAULT 'VERIFIED';

ALTER TABLE "OutgoingWebhook"
  ADD COLUMN IF NOT EXISTS "keyVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "previousSecretEnc" TEXT,
  ADD COLUMN IF NOT EXISTS "previousSecretIv" TEXT,
  ADD COLUMN IF NOT EXISTS "previousSecretAuthTag" TEXT,
  ADD COLUMN IF NOT EXISTS "previousKeyVersion" INTEGER,
  ADD COLUMN IF NOT EXISTS "secretRotatedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "WebhookDelivery" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE,
  "webhookId" TEXT NOT NULL REFERENCES "OutgoingWebhook"("id") ON DELETE CASCADE,
  "eventName" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "attempt" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "httpStatus" INTEGER,
  "errorMessage" TEXT,
  "nextRetryAt" TIMESTAMP(3),
  "deadLetteredAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "WebhookDelivery_workspaceId_status_createdAt_idx"
  ON "WebhookDelivery"("workspaceId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "WebhookDelivery_webhookId_createdAt_idx"
  ON "WebhookDelivery"("webhookId", "createdAt");

-- Keyset pagination composite indexes
CREATE INDEX IF NOT EXISTS "AuditEvent_workspaceId_createdAt_id_idx"
  ON "AuditEvent"("workspaceId", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "Message_workspaceId_createdAt_id_idx"
  ON "Message"("workspaceId", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "Message_channelId_createdAt_id_idx"
  ON "Message"("channelId", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "Message_parentId_createdAt_id_idx"
  ON "Message"("parentId", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "MessageMention_workspaceId_userId_createdAt_id_idx"
  ON "MessageMention"("workspaceId", "userId", "createdAt", "id");
