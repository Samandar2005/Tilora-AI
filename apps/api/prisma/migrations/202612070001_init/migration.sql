-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UiLang" AS ENUM ('uz_latn', 'uz_cyrl', 'ru', 'en');

-- CreateEnum
CREATE TYPE "AccentTarget" AS ENUM ('US', 'UK');

-- CreateEnum
CREATE TYPE "SessionMode" AS ENUM ('FREE_TALK', 'ROLEPLAY', 'DTM_CEFR', 'IELTS', 'DISPATCH', 'VISA');

-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('PAYME', 'CLICK', 'UZUM', 'APPLE_IAP', 'GOOGLE_PLAY', 'B2B_INVOICE');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "telegramId" BIGINT,
    "phone" TEXT,
    "uiLang" "UiLang" NOT NULL DEFAULT 'uz_latn',
    "targetAccent" "AccentTarget" NOT NULL DEFAULT 'US',
    "cefrLevel" TEXT NOT NULL DEFAULT 'A2',
    "learningGoal" TEXT NOT NULL DEFAULT 'IELTS',
    "region" TEXT,
    "currentStreak" INTEGER NOT NULL DEFAULT 0,
    "totalXp" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConversationSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" "SessionMode" NOT NULL,
    "scenarioSlug" TEXT,
    "llmProvider" TEXT NOT NULL DEFAULT 'gemini-flash-free',
    "accentProvider" TEXT NOT NULL DEFAULT 'azure-f0',
    "activeSpeechSec" INTEGER NOT NULL DEFAULT 0,
    "overallScore" DOUBLE PRECISION,
    "examBandScore" TEXT,
    "feedbackJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConversationSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyQuota" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dateKey" TEXT NOT NULL,
    "accentTestsUsed" INTEGER NOT NULL DEFAULT 0,
    "voiceSecUsed" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DailyQuota_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "planCode" TEXT NOT NULL,
    "amountUzs" INTEGER,
    "externalTxId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PhonemeStat" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ruleId" INTEGER NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "avgScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lastScore" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PhonemeStat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Scenario" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "mode" "SessionMode" NOT NULL,
    "titleJson" JSONB NOT NULL,
    "descriptionJson" JSONB NOT NULL,
    "cefrTarget" TEXT NOT NULL DEFAULT 'B1',
    "personaPrompt" TEXT NOT NULL,
    "missionTasks" TEXT NOT NULL,
    "isFreeTier" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Scenario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaitlistEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "desiredPlan" TEXT NOT NULL DEFAULT 'UZ_MONTHLY',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaitlistEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_telegramId_key" ON "User"("telegramId");

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE INDEX "ConversationSession_userId_createdAt_idx" ON "ConversationSession"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DailyQuota_userId_dateKey_key" ON "DailyQuota"("userId", "dateKey");

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_externalTxId_key" ON "Subscription"("externalTxId");

-- CreateIndex
CREATE INDEX "Subscription_userId_status_expiresAt_idx" ON "Subscription"("userId", "status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "PhonemeStat_userId_ruleId_key" ON "PhonemeStat"("userId", "ruleId");

-- CreateIndex
CREATE UNIQUE INDEX "Scenario_slug_key" ON "Scenario"("slug");

-- CreateIndex
CREATE INDEX "Scenario_mode_isFreeTier_idx" ON "Scenario"("mode", "isFreeTier");

-- CreateIndex
CREATE UNIQUE INDEX "WaitlistEntry_userId_key" ON "WaitlistEntry"("userId");

-- AddForeignKey
ALTER TABLE "ConversationSession" ADD CONSTRAINT "ConversationSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyQuota" ADD CONSTRAINT "DailyQuota_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhonemeStat" ADD CONSTRAINT "PhonemeStat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

