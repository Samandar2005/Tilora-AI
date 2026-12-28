-- What a learner has told their Uzbek companion about themselves, one line each
CREATE TABLE IF NOT EXISTS "MateFact" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "date" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MateFact_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MateFact_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "MateFact_userId_createdAt_idx" ON "MateFact"("userId", "createdAt");
ALTER TABLE "DailyQuota" ADD COLUMN IF NOT EXISTS "mateTurnsUsed" INTEGER NOT NULL DEFAULT 0;
