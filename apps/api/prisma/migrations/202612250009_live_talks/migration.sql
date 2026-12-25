-- Seconds of live talk by voice in a day
ALTER TABLE "DailyQuota" ADD COLUMN IF NOT EXISTS "liveSecUsed" INTEGER NOT NULL DEFAULT 0;
