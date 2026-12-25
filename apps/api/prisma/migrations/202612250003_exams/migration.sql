-- Full mock exams with their answers (text and measurements only, never the voice) and reports
ALTER TABLE "DailyQuota" ADD COLUMN IF NOT EXISTS "examsUsed" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "ExamAttempt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "setId" TEXT NOT NULL,
    "tasksJson" JSONB NOT NULL,
    "score" DOUBLE PRECISION,
    "cefr" TEXT,
    "reportJson" JSONB,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "ExamAttempt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExamAnswer" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "transcript" TEXT NOT NULL,
    "seconds" INTEGER NOT NULL,
    "rhythmJson" JSONB,
    "clarityPct" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExamAnswer_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ExamAttempt_userId_startedAt_idx" ON "ExamAttempt"("userId", "startedAt");
CREATE UNIQUE INDEX "ExamAnswer_attemptId_taskId_key" ON "ExamAnswer"("attemptId", "taskId");

ALTER TABLE "ExamAttempt" ADD CONSTRAINT "ExamAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExamAnswer" ADD CONSTRAINT "ExamAnswer_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "ExamAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
