-- Which rule a mistake breaks, so that a partner can come back to it in other sentences
ALTER TABLE "LearnerMistake" ADD COLUMN IF NOT EXISTS "rule" TEXT NOT NULL DEFAULT '';
