-- Track user's last active calendar date (Asia/Tashkent YYYY-MM-DD) for daily streak
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "lastActiveDate" TEXT;
