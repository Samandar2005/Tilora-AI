-- Role-plays made out of what a learner wrote about a conversation ahead of them
CREATE TABLE IF NOT EXISTS "OwnScene" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "request" TEXT NOT NULL,
  "sceneJson" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OwnScene_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OwnScene_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "OwnScene_userId_createdAt_idx" ON "OwnScene"("userId", "createdAt");
