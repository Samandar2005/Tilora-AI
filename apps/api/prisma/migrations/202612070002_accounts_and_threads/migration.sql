-- Add account identity, profile avatar, and CEFR progression metrics to User
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "username" TEXT,
  ADD COLUMN IF NOT EXISTS "email" TEXT,
  ADD COLUMN IF NOT EXISTS "displayName" TEXT NOT NULL DEFAULT 'Tilora Learner',
  ADD COLUMN IF NOT EXISTS "passwordHash" TEXT,
  ADD COLUMN IF NOT EXISTS "avatarUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "cefrScore" DOUBLE PRECISION NOT NULL DEFAULT 35,
  ADD COLUMN IF NOT EXISTS "sessionsCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "avgIntelligibility" DOUBLE PRECISION NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username");
CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");

-- Create persisted conversation threads table
CREATE TABLE IF NOT EXISTS "ChatThread" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'live_coach',
  "title" TEXT NOT NULL,
  "contextPreset" TEXT NOT NULL DEFAULT 'daily_life',
  "customContext" TEXT NOT NULL DEFAULT '',
  "targetAccent" "AccentTarget" NOT NULL DEFAULT 'US',
  "pendingRepair" TEXT NOT NULL DEFAULT '',
  "upgradesCount" INTEGER NOT NULL DEFAULT 0,
  "repairsFixedCount" INTEGER NOT NULL DEFAULT 0,
  "avgIntelligibility" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "latestCefr" TEXT NOT NULL DEFAULT 'A2',
  "turnsJson" JSONB NOT NULL DEFAULT '[]',
  "historyJson" JSONB NOT NULL DEFAULT '[]',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ChatThread_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ChatThread_userId_updatedAt_idx" ON "ChatThread"("userId", "updatedAt");

ALTER TABLE "ChatThread"
  ADD CONSTRAINT "ChatThread_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
