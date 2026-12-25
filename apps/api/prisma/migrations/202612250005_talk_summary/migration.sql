-- A summary at the end of a talk, and words the learner added themselves
ALTER TABLE "ChatThread" ADD COLUMN IF NOT EXISTS "summaryJson" JSONB;
ALTER TABLE "UserVocabWord" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'daily';
