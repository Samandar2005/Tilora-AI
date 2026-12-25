-- Daily reminders in Telegram, only for those who chose an hour
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "reminderHour" INTEGER,
  ADD COLUMN IF NOT EXISTS "lastReminderDate" TEXT;
CREATE INDEX IF NOT EXISTS "User_reminderHour_idx" ON "User"("reminderHour");
