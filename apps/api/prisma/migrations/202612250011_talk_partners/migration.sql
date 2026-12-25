-- Who the learner likes to talk to, whose voice a talk has, and what is coming up in the learner's life
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "partner" TEXT NOT NULL DEFAULT '';
ALTER TABLE "ChatThread" ADD COLUMN IF NOT EXISTS "partner" TEXT NOT NULL DEFAULT '';
ALTER TABLE "UserMemoryProfile" ADD COLUMN IF NOT EXISTS "eventsJson" JSONB NOT NULL DEFAULT '[]';
