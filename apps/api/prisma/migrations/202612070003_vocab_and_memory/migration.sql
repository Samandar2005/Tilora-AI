-- Add personalized daily vocabulary words & 10-sentence examples table
CREATE TABLE IF NOT EXISTS "UserVocabWord" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "assignedDate" TEXT NOT NULL,
  "word" TEXT NOT NULL,
  "ipa" TEXT NOT NULL DEFAULT '',
  "partOfSpeech" TEXT NOT NULL DEFAULT 'noun',
  "cefrLevel" TEXT NOT NULL DEFAULT 'B1',
  "topic" TEXT NOT NULL DEFAULT 'general',
  "meaningLocalized" TEXT NOT NULL,
  "examplesJson" JSONB NOT NULL DEFAULT '[]',
  "status" TEXT NOT NULL DEFAULT 'new',
  "usageCountInChat" INTEGER NOT NULL DEFAULT 0,
  "targetUseCount" INTEGER NOT NULL DEFAULT 3,
  "easeFactor" DOUBLE PRECISION NOT NULL DEFAULT 2.5,
  "intervalDays" INTEGER NOT NULL DEFAULT 1,
  "lastUsedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "UserVocabWord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "UserVocabWord_userId_word_key" ON "UserVocabWord"("userId", "word");
CREATE INDEX IF NOT EXISTS "UserVocabWord_userId_assignedDate_idx" ON "UserVocabWord"("userId", "assignedDate");

ALTER TABLE "UserVocabWord"
  ADD CONSTRAINT "UserVocabWord_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Add dedicated cross-app Learner Memory Profile table
CREATE TABLE IF NOT EXISTS "UserMemoryProfile" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "personaSummary" TEXT NOT NULL DEFAULT '',
  "knownFactsJson" JSONB NOT NULL DEFAULT '[]',
  "strengthsJson" JSONB NOT NULL DEFAULT '[]',
  "weaknessesJson" JSONB NOT NULL DEFAULT '[]',
  "recurringInterestsJson" JSONB NOT NULL DEFAULT '[]',
  "recommendedFocusJson" JSONB NOT NULL DEFAULT '[]',
  "coachDirective" TEXT NOT NULL DEFAULT '',
  "summaryLocalized" TEXT NOT NULL DEFAULT '',
  "analyzedTurnsCount" INTEGER NOT NULL DEFAULT 0,
  "lastAnalyzedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "UserMemoryProfile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "UserMemoryProfile_userId_key" ON "UserMemoryProfile"("userId");

ALTER TABLE "UserMemoryProfile"
  ADD CONSTRAINT "UserMemoryProfile_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
