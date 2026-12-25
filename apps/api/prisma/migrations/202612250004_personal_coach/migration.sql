-- Mistake notebook, a plan per learner and day, the exam date, and facts the AI was asked to forget
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "examDate" TEXT,
  ADD COLUMN IF NOT EXISTS "levelTestedAt" TIMESTAMP(3);
ALTER TABLE "UserMemoryProfile" ADD COLUMN IF NOT EXISTS "forgottenJson" JSONB NOT NULL DEFAULT '[]';

CREATE TABLE "LearnerMistake" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "said" TEXT NOT NULL,
    "correct" TEXT NOT NULL,
    "why" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'grammar',
    "source" TEXT NOT NULL DEFAULT 'talk',
    "seenCount" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'new',
    "easeFactor" DOUBLE PRECISION NOT NULL DEFAULT 2.5,
    "intervalDays" INTEGER NOT NULL DEFAULT 1,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearnerMistake_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DailyPlan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dateKey" TEXT NOT NULL,
    "stepsJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DailyPlan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LearnerMistake_userId_key_key" ON "LearnerMistake"("userId", "key");
CREATE UNIQUE INDEX "DailyPlan_userId_dateKey_key" ON "DailyPlan"("userId", "dateKey");

ALTER TABLE "LearnerMistake" ADD CONSTRAINT "LearnerMistake_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DailyPlan" ADD CONSTRAINT "DailyPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
