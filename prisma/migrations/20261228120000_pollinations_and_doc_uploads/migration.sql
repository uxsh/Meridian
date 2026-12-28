-- Add Pollinations demo AI engine/provider enum values
ALTER TYPE "EngineUsed" ADD VALUE IF NOT EXISTS 'POLLINATIONS';
ALTER TYPE "AiProviderType" ADD VALUE IF NOT EXISTS 'POLLINATIONS';

-- Add optional device-uploaded file metadata and content fields on WorkspaceDocument
ALTER TABLE "WorkspaceDocument"
  ADD COLUMN IF NOT EXISTS "fileName" TEXT,
  ADD COLUMN IF NOT EXISTS "mimeType" TEXT,
  ADD COLUMN IF NOT EXISTS "fileSize" INTEGER,
  ADD COLUMN IF NOT EXISTS "fileData" TEXT;
