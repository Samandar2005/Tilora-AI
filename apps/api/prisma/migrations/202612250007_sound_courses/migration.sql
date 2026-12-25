-- The course of a sound: the best result of each step
CREATE TABLE IF NOT EXISTS "SoundCourse" (
  "userId" TEXT NOT NULL,
  "ruleId" INTEGER NOT NULL,
  "bestJson" JSONB NOT NULL DEFAULT '{}',
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SoundCourse_pkey" PRIMARY KEY ("userId", "ruleId"),
  CONSTRAINT "SoundCourse_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- The sentence a learner made with a word, after it was checked
ALTER TABLE "UserVocabWord" ADD COLUMN IF NOT EXISTS "ownSentence" TEXT;
