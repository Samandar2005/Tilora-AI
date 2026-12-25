-- Which voice reads to the learner, and which one each partner has for them
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "voicesJson" JSONB NOT NULL DEFAULT '{}';
