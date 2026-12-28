-- Meridian Pro, Search, Governance, and Security migration
-- Safe for PostgreSQL 14+; pg_trgm extension creation is guarded cleanly.

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "totpSecretEnc" TEXT,
  ADD COLUMN IF NOT EXISTS "totpIv" TEXT,
  ADD COLUMN IF NOT EXISTS "totpAuthTag" TEXT,
  ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "Workspace"
  ADD COLUMN IF NOT EXISTS "retentionDays" INTEGER,
  ADD COLUMN IF NOT EXISTS "defaultReadOnlyForViewers" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Channel"
  ADD COLUMN IF NOT EXISTS "topic" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "canvas" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "isAnnouncement" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "readOnlyForViewers" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "retentionDays" INTEGER,
  ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);

ALTER TABLE "ChannelMember"
  ADD COLUMN IF NOT EXISTS "isModerator" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Message"
  ADD COLUMN IF NOT EXISTS "forwardedFromId" TEXT,
  ADD COLUMN IF NOT EXISTS "forwardedAuthorName" TEXT,
  ADD COLUMN IF NOT EXISTS "forwardedChannelName" TEXT,
  ADD COLUMN IF NOT EXISTS "deliverAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deliveredAt" TIMESTAMP(3);

ALTER TABLE "AuditEvent"
  ADD COLUMN IF NOT EXISTS "userAgent" TEXT,
  ADD COLUMN IF NOT EXISTS "ipHash" TEXT;

CREATE INDEX IF NOT EXISTS "Message_deliverAt_deliveredAt_idx" ON "Message"("deliverAt", "deliveredAt");

-- Full-text search generated tsvector columns + GIN indexes
ALTER TABLE "DocumentChunk"
  ADD COLUMN IF NOT EXISTS "searchVector" tsvector
  GENERATED ALWAYS AS (to_tsvector('english', coalesce("content", ''))) STORED;

CREATE INDEX IF NOT EXISTS "DocumentChunk_searchVector_gin_idx"
  ON "DocumentChunk" USING GIN ("searchVector");

ALTER TABLE "Message"
  ADD COLUMN IF NOT EXISTS "searchVector" tsvector
  GENERATED ALWAYS AS (to_tsvector('english', coalesce("body", ''))) STORED;

CREATE INDEX IF NOT EXISTS "Message_searchVector_gin_idx"
  ON "Message" USING GIN ("searchVector");

-- Optional typo-tolerance extension (pg_trgm)
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Skipping pg_trgm extension creation (insufficient privilege)';
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    CREATE INDEX IF NOT EXISTS "Channel_name_trgm_idx" ON "Channel" USING GIN ("name" gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS "User_displayName_trgm_idx" ON "User" USING GIN ("displayName" gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS "Message_body_trgm_idx" ON "Message" USING GIN ("body" gin_trgm_ops);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "SavedItem" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "messageId" TEXT REFERENCES "Message"("id") ON DELETE CASCADE,
  "documentId" TEXT REFERENCES "WorkspaceDocument"("id") ON DELETE CASCADE,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "SavedItem_userId_messageId_key" ON "SavedItem"("userId", "messageId");
CREATE UNIQUE INDEX IF NOT EXISTS "SavedItem_userId_documentId_key" ON "SavedItem"("userId", "documentId");
CREATE INDEX IF NOT EXISTS "SavedItem_workspaceId_userId_createdAt_idx" ON "SavedItem"("workspaceId", "userId", "createdAt");

CREATE TABLE IF NOT EXISTS "MessageMention" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE,
  "channelId" TEXT NOT NULL,
  "messageId" TEXT NOT NULL REFERENCES "Message"("id") ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "MessageMention_messageId_userId_key" ON "MessageMention"("messageId", "userId");
CREATE INDEX IF NOT EXISTS "MessageMention_workspaceId_userId_readAt_idx" ON "MessageMention"("workspaceId", "userId", "readAt");

CREATE TABLE IF NOT EXISTS "Reminder" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "channelId" TEXT,
  "messageId" TEXT,
  "text" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "notifiedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "Reminder_workspaceId_userId_dueAt_idx" ON "Reminder"("workspaceId", "userId", "dueAt");

CREATE TABLE IF NOT EXISTS "CustomEmoji" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE,
  "shortcode" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "imageData" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "CustomEmoji_workspaceId_shortcode_key" ON "CustomEmoji"("workspaceId", "shortcode");
CREATE INDEX IF NOT EXISTS "CustomEmoji_workspaceId_idx" ON "CustomEmoji"("workspaceId");

CREATE TABLE IF NOT EXISTS "AuthToken" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT REFERENCES "Workspace"("id") ON DELETE CASCADE,
  "userId" TEXT REFERENCES "User"("id") ON DELETE CASCADE,
  "email" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "role" TEXT,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "AuthToken_email_purpose_idx" ON "AuthToken"("email", "purpose");
CREATE INDEX IF NOT EXISTS "AuthToken_workspaceId_createdAt_idx" ON "AuthToken"("workspaceId", "createdAt");

CREATE TABLE IF NOT EXISTS "OutgoingWebhook" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "secretEnc" TEXT NOT NULL,
  "secretIv" TEXT NOT NULL,
  "secretAuthTag" TEXT NOT NULL,
  "events" TEXT[] NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "lastStatus" INTEGER,
  "lastTriggeredAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "OutgoingWebhook_workspaceId_idx" ON "OutgoingWebhook"("workspaceId");

CREATE TABLE IF NOT EXISTS "BotToken" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "prefix" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "scopes" TEXT[] NOT NULL,
  "createdById" TEXT NOT NULL,
  "lastUsedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "BotToken_workspaceId_idx" ON "BotToken"("workspaceId");

CREATE TABLE IF NOT EXISTS "UserSession" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "workspaceId" TEXT REFERENCES "Workspace"("id") ON DELETE SET NULL,
  "userAgent" TEXT,
  "ipHash" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3)
);
CREATE INDEX IF NOT EXISTS "UserSession_userId_revokedAt_idx" ON "UserSession"("userId", "revokedAt");
CREATE INDEX IF NOT EXISTS "UserSession_workspaceId_revokedAt_idx" ON "UserSession"("workspaceId", "revokedAt");
