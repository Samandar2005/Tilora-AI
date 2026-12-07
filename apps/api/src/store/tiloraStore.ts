import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Prisma, PrismaClient, SessionMode } from '@prisma/client';
import { hashPassword, normalizeEmail, normalizeUsername, verifyPassword } from '../auth/passwordAuth.js';
import { cefrLevelToDefaultScore } from '../domain/cefrProgress.js';
import type { AccentTarget, UiLang } from '../domain/phonetics.js';
import { SCENARIO_SEEDS } from '../domain/scenarios.js';
import type { QuotaPersistenceAdapter } from '../services/quotaGuard.js';

export interface UserRecord {
  id: string;
  telegramId: bigint | null;
  username: string | null;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  cefrLevel: string;
  cefrScore: number;
  learningGoal: string;
  region: string | null;
  currentStreak: number;
  totalXp: number;
  sessionsCount: number;
  avgIntelligibility: number;
  isPro: boolean;
}

export interface ChatTurnRecord {
  id: string;
  createdAt: string;
  heardText: string;
  intendedEnglish: string;
  betterVariant: string;
  upgradeReasonUz: string;
  alternativeVariants?: Array<{ style: string; english: string }>;
  pinpointFixes?: Array<{ word: string; wrong_part: string; how_to_fix_uz: string }>;
  words?: Array<{
    word: string;
    score: number;
    color: 'green' | 'yellow' | 'red';
    uz_rule_id: number | null;
    tip_localized: string;
  }>;
  spokenFeedbackLocalized?: string;
  nativeDemoPhrase?: string;
  aiReply: string;
  nextReplyIdeas?: Array<{ label_localized: string; english: string; level: string }>;
  turnStatus: 'needs_repair' | 'fixed_and_continue' | 'continue_chat';
  retryTarget: string;
  intelligibilityPct: number;
  cefr: string;
  latencyMs?: number;
}

export interface ChatThreadRecord {
  id: string;
  userId: string;
  kind: 'live_coach' | 'roleplay';
  title: string;
  contextPreset: string;
  customContext: string;
  targetAccent: AccentTarget;
  pendingRepair: string;
  upgradesCount: number;
  repairsFixedCount: number;
  avgIntelligibility: number;
  latestCefr: string;
  turnsJson: ChatTurnRecord[];
  historyJson: Array<{ role: 'user' | 'ai'; text: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertChatThreadInput {
  id?: string;
  userId: string;
  kind?: 'live_coach' | 'roleplay';
  title?: string;
  contextPreset?: string;
  customContext?: string;
  targetAccent?: AccentTarget;
  pendingRepair?: string;
  upgradesCount?: number;
  repairsFixedCount?: number;
  avgIntelligibility?: number;
  latestCefr?: string;
  turnsJson?: ChatTurnRecord[];
  historyJson?: Array<{ role: 'user' | 'ai'; text: string }>;
}

export interface CreateLocalAccountParams {
  username: string;
  email?: string | null;
  displayName: string;
  password: string;
  uiLang?: UiLang;
  targetAccent?: AccentTarget;
  learningGoal?: string;
  avatarUrl?: string | null;
  isPro?: boolean;
}

export interface SeedProAccountParams {
  username: string;
  email?: string | null;
  displayName: string;
  password: string;
  uiLang?: UiLang;
  cefrLevel?: string;
  cefrScore?: number;
}

export interface UserProfilePatch {
  displayName?: string;
  avatarUrl?: string | null;
  uiLang?: UiLang;
  targetAccent?: AccentTarget;
  learningGoal?: string;
  cefrLevel?: string;
  cefrScore?: number;
  totalXp?: number;
  sessionsCount?: number;
  avgIntelligibility?: number;
}

export interface PhonemeStatRecord {
  ruleId: number;
  attempts: number;
  avgScore: number;
  lastScore: number | null;
}

export interface ScenarioRecord {
  slug: string;
  mode: SessionMode;
  cefrTarget: string;
  isFreeTier: boolean;
  sortOrder: number;
  titleJson: Record<string, string>;
  descriptionJson: Record<string, string>;
  personaPrompt: string;
  missionTasks: string;
}

export interface ConversationSessionInput {
  userId: string;
  mode: SessionMode;
  scenarioSlug?: string | null;
  llmProvider: string;
  accentProvider: string;
  activeSpeechSec: number;
  overallScore?: number | null;
  examBandScore?: string | null;
  feedbackJson?: unknown;
}

export interface TiloraStore extends QuotaPersistenceAdapter {
  upsertTelegramUser(params: {
    telegramId: bigint;
    uiLang?: UiLang;
    displayName?: string;
    username?: string;
  }): Promise<UserRecord>;
  createLocalAccount(params: CreateLocalAccountParams): Promise<UserRecord>;
  authenticateLocalAccount(identifier: string, password: string): Promise<UserRecord | null>;
  ensureSeededProAccount(params: SeedProAccountParams): Promise<UserRecord>;
  updateUserProfile(userId: string, patch: UserProfilePatch): Promise<UserRecord | null>;
  getUserById(userId: string): Promise<UserRecord | null>;
  setUserPro?(userId: string, isPro: boolean): Promise<void> | void;
  listScenarios(mode?: SessionMode): Promise<ScenarioRecord[]>;
  getScenarioBySlug(slug: string): Promise<ScenarioRecord | null>;
  listPhonemeStats(userId: string): Promise<PhonemeStatRecord[]>;
  upsertPhonemeStat(userId: string, ruleId: number, score: number): Promise<void>;
  createConversationSession(input: ConversationSessionInput): Promise<{ id: string }>;
  listChatThreads(
    userId: string,
    kind?: 'live_coach' | 'roleplay',
    limit?: number,
  ): Promise<ChatThreadRecord[]>;
  getChatThread(userId: string, threadId: string): Promise<ChatThreadRecord | null>;
  upsertChatThread(input: UpsertChatThreadInput): Promise<ChatThreadRecord>;
  deleteChatThread(userId: string, threadId: string): Promise<boolean>;
  addWaitlistEntry(params: {
    userId: string;
    desiredPlan: string;
    note?: string;
  }): Promise<{ id: string; totalCount: number }>;
  getWaitlistCount(): Promise<number>;
}

function conflictError(message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = 409;
  return err;
}

/**
 * PostgreSQL-backed store via Prisma Client.
 */
export class PrismaTiloraStore implements TiloraStore {
  constructor(private readonly prisma: PrismaClient) {}

  private mapUser(
    user: {
      id: string;
      telegramId: bigint | null;
      username: string | null;
      email: string | null;
      displayName: string;
      avatarUrl: string | null;
      uiLang: UiLang;
      targetAccent: AccentTarget;
      cefrLevel: string;
      cefrScore: number;
      learningGoal: string;
      region: string | null;
      currentStreak: number;
      totalXp: number;
      sessionsCount: number;
      avgIntelligibility: number;
    },
    isPro: boolean,
  ): UserRecord {
    return {
      id: user.id,
      telegramId: user.telegramId,
      username: user.username,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      uiLang: user.uiLang,
      targetAccent: user.targetAccent,
      cefrLevel: user.cefrLevel,
      cefrScore: user.cefrScore,
      learningGoal: user.learningGoal,
      region: user.region,
      currentStreak: user.currentStreak,
      totalXp: user.totalXp,
      sessionsCount: user.sessionsCount,
      avgIntelligibility: user.avgIntelligibility,
      isPro,
    };
  }

  private mapThread(row: {
    id: string;
    userId: string;
    kind: string;
    title: string;
    contextPreset: string;
    customContext: string;
    targetAccent: AccentTarget;
    pendingRepair: string;
    upgradesCount: number;
    repairsFixedCount: number;
    avgIntelligibility: number;
    latestCefr: string;
    turnsJson: Prisma.JsonValue;
    historyJson: Prisma.JsonValue;
    createdAt: Date;
    updatedAt: Date;
  }): ChatThreadRecord {
    return {
      id: row.id,
      userId: row.userId,
      kind: row.kind === 'roleplay' ? 'roleplay' : 'live_coach',
      title: row.title,
      contextPreset: row.contextPreset,
      customContext: row.customContext,
      targetAccent: row.targetAccent,
      pendingRepair: row.pendingRepair,
      upgradesCount: row.upgradesCount,
      repairsFixedCount: row.repairsFixedCount,
      avgIntelligibility: row.avgIntelligibility,
      latestCefr: row.latestCefr,
      turnsJson: Array.isArray(row.turnsJson) ? (row.turnsJson as unknown as ChatTurnRecord[]) : [],
      historyJson: Array.isArray(row.historyJson)
        ? (row.historyJson as unknown as Array<{ role: 'user' | 'ai'; text: string }>)
        : [],
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async hasActiveSubscription(userId: string): Promise<boolean> {
    const active = await this.prisma.subscription.findFirst({
      where: {
        userId,
        status: 'ACTIVE',
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    return Boolean(active);
  }

  public async upsertTelegramUser(params: {
    telegramId: bigint;
    uiLang?: UiLang;
    displayName?: string;
    username?: string;
  }): Promise<UserRecord> {
    const user = await this.prisma.user.upsert({
      where: { telegramId: params.telegramId },
      create: {
        telegramId: params.telegramId,
        uiLang: params.uiLang ?? 'uz_latn',
        displayName: params.displayName?.trim() || `User ${params.telegramId.toString().slice(-4)}`,
      },
      update: {},
    });

    const isPro = await this.hasActiveSubscription(user.id);
    return this.mapUser(user, isPro);
  }

  public async createLocalAccount(params: CreateLocalAccountParams): Promise<UserRecord> {
    const username = normalizeUsername(params.username);
    if (username.length < 3) {
      throw conflictError('Foydalanuvchi nomi kamida 3 ta belgidan iborat bo‘lishi kerak.');
    }
    const email = params.email ? normalizeEmail(params.email) : null;

    const existing = await this.prisma.user.findFirst({
      where: {
        OR: email ? [{ username }, { email }] : [{ username }],
      },
      select: { id: true },
    });
    if (existing) {
      throw conflictError('Bu foydalanuvchi nomi yoki email allaqachon ro‘yxatdan o‘tgan.');
    }

    const user = await this.prisma.user.create({
      data: {
        username,
        email,
        displayName: params.displayName.trim() || username,
        passwordHash: hashPassword(params.password),
        avatarUrl: params.avatarUrl ?? null,
        uiLang: params.uiLang ?? 'uz_latn',
        targetAccent: params.targetAccent ?? 'US',
        learningGoal: params.learningGoal ?? 'IELTS',
        cefrLevel: 'A2',
        cefrScore: 35,
      },
    });

    if (params.isPro) {
      await this.setUserPro(user.id, true);
    }

    const isPro = params.isPro || (await this.hasActiveSubscription(user.id));
    return this.mapUser(user, isPro);
  }

  public async authenticateLocalAccount(
    identifier: string,
    password: string,
  ): Promise<UserRecord | null> {
    const norm = identifier.trim().toLowerCase();
    if (!norm || !password) return null;

    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ username: normalizeUsername(norm) }, { email: normalizeEmail(norm) }],
      },
    });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return null;
    }

    const isPro = await this.hasActiveSubscription(user.id);
    return this.mapUser(user, isPro);
  }

  public async ensureSeededProAccount(params: SeedProAccountParams): Promise<UserRecord> {
    const username = normalizeUsername(params.username);
    const email = params.email ? normalizeEmail(params.email) : null;
    const existing = await this.prisma.user.findFirst({
      where: {
        OR: email ? [{ username }, { email }] : [{ username }],
      },
    });

    if (existing) {
      await this.setUserPro(existing.id, true);
      return this.mapUser(existing, true);
    }

    const cefrLevel = params.cefrLevel ?? 'B1';
    const cefrScore = params.cefrScore ?? cefrLevelToDefaultScore(cefrLevel);
    const created = await this.prisma.user.create({
      data: {
        username,
        email,
        displayName: params.displayName,
        passwordHash: hashPassword(params.password),
        uiLang: params.uiLang ?? 'uz_latn',
        cefrLevel,
        cefrScore,
        learningGoal: 'IELTS',
      },
    });
    await this.setUserPro(created.id, true);
    return this.mapUser(created, true);
  }

  public async updateUserProfile(
    userId: string,
    patch: UserProfilePatch,
  ): Promise<UserRecord | null> {
    const existing = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!existing) return null;

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        displayName: patch.displayName?.trim() || undefined,
        avatarUrl: patch.avatarUrl !== undefined ? patch.avatarUrl : undefined,
        uiLang: patch.uiLang ?? undefined,
        targetAccent: patch.targetAccent ?? undefined,
        learningGoal: patch.learningGoal ?? undefined,
        cefrLevel: patch.cefrLevel ?? undefined,
        cefrScore: patch.cefrScore ?? undefined,
        totalXp: patch.totalXp ?? undefined,
        sessionsCount: patch.sessionsCount ?? undefined,
        avgIntelligibility: patch.avgIntelligibility ?? undefined,
      },
    });
    const isPro = await this.hasActiveSubscription(userId);
    return this.mapUser(updated, isPro);
  }

  public async getUserById(userId: string): Promise<UserRecord | null> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return null;
    const isPro = await this.hasActiveSubscription(user.id);
    return this.mapUser(user, isPro);
  }

  public async setUserPro(userId: string, isPro: boolean): Promise<void> {
    if (!isPro) {
      await this.prisma.subscription.updateMany({
        where: { userId, status: 'ACTIVE' },
        data: { status: 'CANCELLED' },
      });
      return;
    }

    const active = await this.hasActiveSubscription(userId);
    if (active) return;

    const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    await this.prisma.subscription.create({
      data: {
        userId,
        provider: 'B2B_INVOICE',
        planCode: 'UZ_MONTHLY',
        status: 'ACTIVE',
        expiresAt,
      },
    });
  }

  public async listScenarios(mode?: SessionMode): Promise<ScenarioRecord[]> {
    const rows = await this.prisma.scenario.findMany({
      where: mode ? { mode } : undefined,
      orderBy: { sortOrder: 'asc' },
    });
    return rows.map((r) => ({
      slug: r.slug,
      mode: r.mode,
      cefrTarget: r.cefrTarget,
      isFreeTier: r.isFreeTier,
      sortOrder: r.sortOrder,
      titleJson: r.titleJson as Record<string, string>,
      descriptionJson: r.descriptionJson as Record<string, string>,
      personaPrompt: r.personaPrompt,
      missionTasks: r.missionTasks,
    }));
  }

  public async getScenarioBySlug(slug: string): Promise<ScenarioRecord | null> {
    const r = await this.prisma.scenario.findUnique({ where: { slug } });
    if (!r) return null;
    return {
      slug: r.slug,
      mode: r.mode,
      cefrTarget: r.cefrTarget,
      isFreeTier: r.isFreeTier,
      sortOrder: r.sortOrder,
      titleJson: r.titleJson as Record<string, string>,
      descriptionJson: r.descriptionJson as Record<string, string>,
      personaPrompt: r.personaPrompt,
      missionTasks: r.missionTasks,
    };
  }

  public async listPhonemeStats(userId: string): Promise<PhonemeStatRecord[]> {
    const rows = await this.prisma.phonemeStat.findMany({
      where: { userId },
      orderBy: { ruleId: 'asc' },
    });
    return rows.map((r) => ({
      ruleId: r.ruleId,
      attempts: r.attempts,
      avgScore: r.avgScore,
      lastScore: r.lastScore,
    }));
  }

  public async upsertPhonemeStat(userId: string, ruleId: number, score: number): Promise<void> {
    const existing = await this.prisma.phonemeStat.findUnique({
      where: { userId_ruleId: { userId, ruleId } },
    });
    if (!existing) {
      await this.prisma.phonemeStat.create({
        data: { userId, ruleId, attempts: 1, avgScore: score, lastScore: score },
      });
      return;
    }

    const attempts = existing.attempts + 1;
    const avgScore = (existing.avgScore * existing.attempts + score) / attempts;
    await this.prisma.phonemeStat.update({
      where: { id: existing.id },
      data: { attempts, avgScore, lastScore: score },
    });
  }

  public async createConversationSession(input: ConversationSessionInput): Promise<{ id: string }> {
    const row = await this.prisma.conversationSession.create({
      data: {
        userId: input.userId,
        mode: input.mode,
        scenarioSlug: input.scenarioSlug ?? null,
        llmProvider: input.llmProvider,
        accentProvider: input.accentProvider,
        activeSpeechSec: input.activeSpeechSec,
        overallScore: input.overallScore ?? null,
        examBandScore: input.examBandScore ?? null,
        feedbackJson: (input.feedbackJson ?? undefined) as Prisma.InputJsonValue | undefined,
      },
      select: { id: true },
    });
    return row;
  }

  public async listChatThreads(
    userId: string,
    kind?: 'live_coach' | 'roleplay',
    limit = 30,
  ): Promise<ChatThreadRecord[]> {
    const rows = await this.prisma.chatThread.findMany({
      where: { userId, ...(kind ? { kind } : {}) },
      orderBy: { updatedAt: 'desc' },
      take: limit,
    });
    return rows.map((r) => this.mapThread(r));
  }

  public async getChatThread(userId: string, threadId: string): Promise<ChatThreadRecord | null> {
    const row = await this.prisma.chatThread.findFirst({
      where: { id: threadId, userId },
    });
    return row ? this.mapThread(row) : null;
  }

  public async upsertChatThread(input: UpsertChatThreadInput): Promise<ChatThreadRecord> {
    if (input.id) {
      const existing = await this.prisma.chatThread.findFirst({
        where: { id: input.id, userId: input.userId },
      });
      if (existing) {
        const updated = await this.prisma.chatThread.update({
          where: { id: existing.id },
          data: {
            title: input.title ?? existing.title,
            contextPreset: input.contextPreset ?? existing.contextPreset,
            customContext: input.customContext ?? existing.customContext,
            targetAccent: input.targetAccent ?? existing.targetAccent,
            pendingRepair: input.pendingRepair ?? existing.pendingRepair,
            upgradesCount: input.upgradesCount ?? existing.upgradesCount,
            repairsFixedCount: input.repairsFixedCount ?? existing.repairsFixedCount,
            avgIntelligibility: input.avgIntelligibility ?? existing.avgIntelligibility,
            latestCefr: input.latestCefr ?? existing.latestCefr,
            turnsJson: (input.turnsJson ?? existing.turnsJson) as unknown as Prisma.InputJsonValue,
            historyJson: (input.historyJson ??
              existing.historyJson) as unknown as Prisma.InputJsonValue,
          },
        });
        return this.mapThread(updated);
      }
    }

    const created = await this.prisma.chatThread.create({
      data: {
        userId: input.userId,
        kind: input.kind ?? 'live_coach',
        title: input.title?.trim() || 'English Voice Session',
        contextPreset: input.contextPreset ?? 'daily_life',
        customContext: input.customContext ?? '',
        targetAccent: input.targetAccent ?? 'US',
        pendingRepair: input.pendingRepair ?? '',
        upgradesCount: input.upgradesCount ?? 0,
        repairsFixedCount: input.repairsFixedCount ?? 0,
        avgIntelligibility: input.avgIntelligibility ?? 0,
        latestCefr: input.latestCefr ?? 'A2',
        turnsJson: (input.turnsJson ?? []) as unknown as Prisma.InputJsonValue,
        historyJson: (input.historyJson ?? []) as unknown as Prisma.InputJsonValue,
      },
    });
    return this.mapThread(created);
  }

  public async deleteChatThread(userId: string, threadId: string): Promise<boolean> {
    const res = await this.prisma.chatThread.deleteMany({
      where: { id: threadId, userId },
    });
    return res.count > 0;
  }

  public async getDailyQuota(
    userId: string,
    dateKey: string,
  ): Promise<{ accentTestsUsed: number; voiceSecUsed: number }> {
    const row = await this.prisma.dailyQuota.findUnique({
      where: { userId_dateKey: { userId, dateKey } },
    });
    return {
      accentTestsUsed: row?.accentTestsUsed ?? 0,
      voiceSecUsed: row?.voiceSecUsed ?? 0,
    };
  }

  public async incrementAccentTest(
    userId: string,
    dateKey: string,
  ): Promise<{ accentTestsUsed: number; voiceSecUsed: number }> {
    const row = await this.prisma.dailyQuota.upsert({
      where: { userId_dateKey: { userId, dateKey } },
      create: { userId, dateKey, accentTestsUsed: 1, voiceSecUsed: 0 },
      update: { accentTestsUsed: { increment: 1 } },
    });
    return { accentTestsUsed: row.accentTestsUsed, voiceSecUsed: row.voiceSecUsed };
  }

  public async incrementVoiceSec(
    userId: string,
    dateKey: string,
    seconds: number,
  ): Promise<{ accentTestsUsed: number; voiceSecUsed: number }> {
    const row = await this.prisma.dailyQuota.upsert({
      where: { userId_dateKey: { userId, dateKey } },
      create: { userId, dateKey, accentTestsUsed: 0, voiceSecUsed: seconds },
      update: { voiceSecUsed: { increment: seconds } },
    });
    return { accentTestsUsed: row.accentTestsUsed, voiceSecUsed: row.voiceSecUsed };
  }

  public async addWaitlistEntry(params: {
    userId: string;
    desiredPlan: string;
    note?: string;
  }): Promise<{ id: string; totalCount: number }> {
    const entry = await this.prisma.waitlistEntry.upsert({
      where: { userId: params.userId },
      create: {
        userId: params.userId,
        desiredPlan: params.desiredPlan,
        note: params.note ?? null,
      },
      update: {
        desiredPlan: params.desiredPlan,
        note: params.note ?? null,
      },
      select: { id: true },
    });
    const totalCount = await this.prisma.waitlistEntry.count();
    return { id: entry.id, totalCount };
  }

  public async getWaitlistCount(): Promise<number> {
    return this.prisma.waitlistEntry.count();
  }
}

/**
 * In-memory TiloraStore used for automated Vitest HTTP tests.
 */
export class InMemoryTiloraStore implements TiloraStore {
  protected readonly users = new Map<string, UserRecord>();
  protected readonly usersByTg = new Map<bigint, string>();
  protected readonly usersByUsername = new Map<string, string>();
  protected readonly usersByEmail = new Map<string, string>();
  protected readonly passwordHashes = new Map<string, string>();
  protected readonly quotas = new Map<string, { accentTestsUsed: number; voiceSecUsed: number }>();
  protected readonly phonemeStats = new Map<string, PhonemeStatRecord[]>();
  protected readonly sessions: Array<ConversationSessionInput & { id: string }> = [];
  protected readonly chatThreads = new Map<string, ChatThreadRecord>();
  protected readonly waitlist = new Map<
    string,
    { id: string; desiredPlan: string; note?: string }
  >();

  protected onMutated(): void {
    // Subclasses (FileBackedTiloraStore) persist state snapshot on mutations.
  }

  public async upsertTelegramUser(params: {
    telegramId: bigint;
    uiLang?: UiLang;
    displayName?: string;
    username?: string;
  }): Promise<UserRecord> {
    const existingId = this.usersByTg.get(params.telegramId);
    if (existingId) {
      const u = this.users.get(existingId);
      if (u) return { ...u };
    }

    const user: UserRecord = {
      id: `usr_${randomUUID().slice(0, 12)}`,
      telegramId: params.telegramId,
      username: params.username ? normalizeUsername(params.username) : null,
      email: null,
      displayName: params.displayName?.trim() || `Learner ${params.telegramId.toString().slice(-4)}`,
      avatarUrl: null,
      uiLang: params.uiLang ?? 'uz_latn',
      targetAccent: 'US',
      cefrLevel: 'A2',
      cefrScore: 35,
      learningGoal: 'IELTS',
      region: null,
      currentStreak: 0,
      totalXp: 0,
      sessionsCount: 0,
      avgIntelligibility: 0,
      isPro: false,
    };
    this.users.set(user.id, user);
    this.usersByTg.set(params.telegramId, user.id);
    this.onMutated();
    return { ...user };
  }

  public async createLocalAccount(params: CreateLocalAccountParams): Promise<UserRecord> {
    const username = normalizeUsername(params.username);
    if (username.length < 3) {
      throw conflictError('Foydalanuvchi nomi kamida 3 ta belgidan iborat bo‘lishi kerak.');
    }
    const email = params.email ? normalizeEmail(params.email) : null;

    if (this.usersByUsername.has(username) || (email && this.usersByEmail.has(email))) {
      throw conflictError('Bu foydalanuvchi nomi yoki email allaqachon ro‘yxatdan o‘tgan.');
    }

    const user: UserRecord = {
      id: `usr_${randomUUID().slice(0, 12)}`,
      telegramId: null,
      username,
      email,
      displayName: params.displayName.trim() || username,
      avatarUrl: params.avatarUrl ?? null,
      uiLang: params.uiLang ?? 'uz_latn',
      targetAccent: params.targetAccent ?? 'US',
      cefrLevel: 'A2',
      cefrScore: 35,
      learningGoal: params.learningGoal ?? 'IELTS',
      region: null,
      currentStreak: 0,
      totalXp: 0,
      sessionsCount: 0,
      avgIntelligibility: 0,
      isPro: Boolean(params.isPro),
    };

    this.users.set(user.id, user);
    this.usersByUsername.set(username, user.id);
    if (email) this.usersByEmail.set(email, user.id);
    this.passwordHashes.set(user.id, hashPassword(params.password));
    this.onMutated();
    return { ...user };
  }

  public async authenticateLocalAccount(
    identifier: string,
    password: string,
  ): Promise<UserRecord | null> {
    const raw = identifier.trim().toLowerCase();
    if (!raw || !password) return null;

    const userId =
      this.usersByUsername.get(normalizeUsername(raw)) ??
      this.usersByEmail.get(normalizeEmail(raw));
    if (!userId) return null;

    const hash = this.passwordHashes.get(userId);
    if (!verifyPassword(password, hash)) return null;

    const user = this.users.get(userId);
    return user ? { ...user } : null;
  }

  public async ensureSeededProAccount(params: SeedProAccountParams): Promise<UserRecord> {
    const username = normalizeUsername(params.username);
    const email = params.email ? normalizeEmail(params.email) : null;
    const existingId =
      this.usersByUsername.get(username) ?? (email ? this.usersByEmail.get(email) : undefined);

    if (existingId) {
      const existing = this.users.get(existingId);
      if (existing) {
        existing.isPro = true;
        if (!this.passwordHashes.has(existing.id)) {
          this.passwordHashes.set(existing.id, hashPassword(params.password));
        }
        this.onMutated();
        return { ...existing };
      }
    }

    const cefrLevel = params.cefrLevel ?? 'B1';
    const cefrScore = params.cefrScore ?? cefrLevelToDefaultScore(cefrLevel);
    const user: UserRecord = {
      id: `usr_pro_${username}`,
      telegramId: null,
      username,
      email,
      displayName: params.displayName,
      avatarUrl: null,
      uiLang: params.uiLang ?? 'uz_latn',
      targetAccent: 'US',
      cefrLevel,
      cefrScore,
      learningGoal: 'IELTS',
      region: null,
      currentStreak: 1,
      totalXp: 120,
      sessionsCount: 0,
      avgIntelligibility: 0,
      isPro: true,
    };

    this.users.set(user.id, user);
    this.usersByUsername.set(username, user.id);
    if (email) this.usersByEmail.set(email, user.id);
    this.passwordHashes.set(user.id, hashPassword(params.password));
    this.onMutated();
    return { ...user };
  }

  public async updateUserProfile(
    userId: string,
    patch: UserProfilePatch,
  ): Promise<UserRecord | null> {
    const u = this.users.get(userId);
    if (!u) return null;

    if (patch.displayName !== undefined && patch.displayName.trim()) {
      u.displayName = patch.displayName.trim();
    }
    if (patch.avatarUrl !== undefined) u.avatarUrl = patch.avatarUrl;
    if (patch.uiLang !== undefined) u.uiLang = patch.uiLang;
    if (patch.targetAccent !== undefined) u.targetAccent = patch.targetAccent;
    if (patch.learningGoal !== undefined) u.learningGoal = patch.learningGoal;
    if (patch.cefrLevel !== undefined) u.cefrLevel = patch.cefrLevel;
    if (patch.cefrScore !== undefined) u.cefrScore = patch.cefrScore;
    if (patch.totalXp !== undefined) u.totalXp = patch.totalXp;
    if (patch.sessionsCount !== undefined) u.sessionsCount = patch.sessionsCount;
    if (patch.avgIntelligibility !== undefined) u.avgIntelligibility = patch.avgIntelligibility;

    this.onMutated();
    return { ...u };
  }

  public async getUserById(userId: string): Promise<UserRecord | null> {
    const u = this.users.get(userId);
    return u ? { ...u } : null;
  }

  public setUserPro(userId: string, isPro: boolean): void {
    const u = this.users.get(userId);
    if (u) {
      u.isPro = isPro;
      this.onMutated();
    }
  }

  public async listScenarios(mode?: SessionMode): Promise<ScenarioRecord[]> {
    return SCENARIO_SEEDS.filter((s) => !mode || s.mode === mode).map((s) => ({
      slug: s.slug,
      mode: s.mode,
      cefrTarget: s.cefrTarget,
      isFreeTier: s.isFreeTier,
      sortOrder: s.sortOrder,
      titleJson: { ...s.titleJson },
      descriptionJson: { ...s.descriptionJson },
      personaPrompt: s.personaPrompt,
      missionTasks: s.missionTasks,
    }));
  }

  public async getScenarioBySlug(slug: string): Promise<ScenarioRecord | null> {
    const s = SCENARIO_SEEDS.find((item) => item.slug === slug);
    if (!s) return null;
    return {
      slug: s.slug,
      mode: s.mode,
      cefrTarget: s.cefrTarget,
      isFreeTier: s.isFreeTier,
      sortOrder: s.sortOrder,
      titleJson: { ...s.titleJson },
      descriptionJson: { ...s.descriptionJson },
      personaPrompt: s.personaPrompt,
      missionTasks: s.missionTasks,
    };
  }

  public async listPhonemeStats(userId: string): Promise<PhonemeStatRecord[]> {
    return [...(this.phonemeStats.get(userId) ?? [])];
  }

  public async upsertPhonemeStat(userId: string, ruleId: number, score: number): Promise<void> {
    const list = this.phonemeStats.get(userId) ?? [];
    const found = list.find((item) => item.ruleId === ruleId);
    if (!found) {
      list.push({ ruleId, attempts: 1, avgScore: score, lastScore: score });
      this.phonemeStats.set(userId, list);
      this.onMutated();
      return;
    }
    const attempts = found.attempts + 1;
    found.avgScore = (found.avgScore * found.attempts + score) / attempts;
    found.attempts = attempts;
    found.lastScore = score;
    this.onMutated();
  }

  public async createConversationSession(input: ConversationSessionInput): Promise<{ id: string }> {
    const id = `ses_${randomUUID().slice(0, 12)}`;
    this.sessions.push({ ...input, id });
    if (this.sessions.length > 500) {
      this.sessions.splice(0, this.sessions.length - 500);
    }
    this.onMutated();
    return { id };
  }

  public async listChatThreads(
    userId: string,
    kind?: 'live_coach' | 'roleplay',
    limit = 30,
  ): Promise<ChatThreadRecord[]> {
    return Array.from(this.chatThreads.values())
      .filter((t) => t.userId === userId && (!kind || t.kind === kind))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit);
  }

  public async getChatThread(userId: string, threadId: string): Promise<ChatThreadRecord | null> {
    const thread = this.chatThreads.get(threadId);
    if (!thread || thread.userId !== userId) return null;
    return thread;
  }

  public async upsertChatThread(input: UpsertChatThreadInput): Promise<ChatThreadRecord> {
    const now = new Date().toISOString();
    const existing = input.id ? this.chatThreads.get(input.id) : undefined;
    if (existing && existing.userId === input.userId) {
      const updated: ChatThreadRecord = {
        ...existing,
        title: input.title ?? existing.title,
        contextPreset: input.contextPreset ?? existing.contextPreset,
        customContext: input.customContext ?? existing.customContext,
        targetAccent: input.targetAccent ?? existing.targetAccent,
        pendingRepair: input.pendingRepair ?? existing.pendingRepair,
        upgradesCount: input.upgradesCount ?? existing.upgradesCount,
        repairsFixedCount: input.repairsFixedCount ?? existing.repairsFixedCount,
        avgIntelligibility: input.avgIntelligibility ?? existing.avgIntelligibility,
        latestCefr: input.latestCefr ?? existing.latestCefr,
        turnsJson: input.turnsJson ?? existing.turnsJson,
        historyJson: input.historyJson ?? existing.historyJson,
        updatedAt: now,
      };
      this.chatThreads.set(updated.id, updated);
      this.onMutated();
      return updated;
    }

    const created: ChatThreadRecord = {
      id: `thr_${randomUUID().slice(0, 12)}`,
      userId: input.userId,
      kind: input.kind ?? 'live_coach',
      title: input.title?.trim() || 'English Voice Session',
      contextPreset: input.contextPreset ?? 'daily_life',
      customContext: input.customContext ?? '',
      targetAccent: input.targetAccent ?? 'US',
      pendingRepair: input.pendingRepair ?? '',
      upgradesCount: input.upgradesCount ?? 0,
      repairsFixedCount: input.repairsFixedCount ?? 0,
      avgIntelligibility: input.avgIntelligibility ?? 0,
      latestCefr: input.latestCefr ?? 'A2',
      turnsJson: input.turnsJson ?? [],
      historyJson: input.historyJson ?? [],
      createdAt: now,
      updatedAt: now,
    };
    this.chatThreads.set(created.id, created);
    this.onMutated();
    return created;
  }

  public async deleteChatThread(userId: string, threadId: string): Promise<boolean> {
    const existing = this.chatThreads.get(threadId);
    if (!existing || existing.userId !== userId) return false;
    this.chatThreads.delete(threadId);
    this.onMutated();
    return true;
  }

  public async getDailyQuota(
    userId: string,
    dateKey: string,
  ): Promise<{ accentTestsUsed: number; voiceSecUsed: number }> {
    return this.quotas.get(`${userId}:${dateKey}`) ?? { accentTestsUsed: 0, voiceSecUsed: 0 };
  }

  public async incrementAccentTest(
    userId: string,
    dateKey: string,
  ): Promise<{ accentTestsUsed: number; voiceSecUsed: number }> {
    const key = `${userId}:${dateKey}`;
    const cur = this.quotas.get(key) ?? { accentTestsUsed: 0, voiceSecUsed: 0 };
    const next = { accentTestsUsed: cur.accentTestsUsed + 1, voiceSecUsed: cur.voiceSecUsed };
    this.quotas.set(key, next);
    this.onMutated();
    return next;
  }

  public async incrementVoiceSec(
    userId: string,
    dateKey: string,
    seconds: number,
  ): Promise<{ accentTestsUsed: number; voiceSecUsed: number }> {
    const key = `${userId}:${dateKey}`;
    const cur = this.quotas.get(key) ?? { accentTestsUsed: 0, voiceSecUsed: 0 };
    const next = { accentTestsUsed: cur.accentTestsUsed, voiceSecUsed: cur.voiceSecUsed + seconds };
    this.quotas.set(key, next);
    this.onMutated();
    return next;
  }

  public async addWaitlistEntry(params: {
    userId: string;
    desiredPlan: string;
    note?: string;
  }): Promise<{ id: string; totalCount: number }> {
    const existing = this.waitlist.get(params.userId);
    const id = existing?.id ?? `wl_${randomUUID().slice(0, 10)}`;
    this.waitlist.set(params.userId, {
      id,
      desiredPlan: params.desiredPlan,
      note: params.note,
    });
    this.onMutated();
    return { id, totalCount: this.waitlist.size };
  }

  public async getWaitlistCount(): Promise<number> {
    return this.waitlist.size;
  }
}

interface PersistedSnapshot {
  version: number;
  users: Array<Omit<UserRecord, 'telegramId'> & { telegramId: string | null }>;
  passwordHashes: Array<[string, string]>;
  quotas: Array<[string, { accentTestsUsed: number; voiceSecUsed: number }]>;
  phonemeStats: Array<[string, PhonemeStatRecord[]]>;
  chatThreads: ChatThreadRecord[];
  waitlist: Array<[string, { id: string; desiredPlan: string; note?: string }]>;
}

/**
 * Disk-backed local store for zero-DB development mode.
 * Persists only user metadata, account profiles, CEFR progress, and text chat threads
 * across server restarts & browser refreshes — NEVER writes audio bytes to disk.
 */
export class FileBackedTiloraStore extends InMemoryTiloraStore {
  private readonly filePath: string;
  private readonly hydrating: boolean;

  constructor(filePath: string) {
    super();
    this.filePath = filePath;
    this.hydrating = true;
    this.loadFromDisk();
    this.hydrating = false;
  }

  private loadFromDisk(): void {
    if (!existsSync(this.filePath)) return;
    try {
      const raw = readFileSync(this.filePath, 'utf8');
      const data = JSON.parse(raw) as PersistedSnapshot;
      for (const u of data.users ?? []) {
        const user: UserRecord = {
          ...u,
          telegramId: u.telegramId ? BigInt(u.telegramId) : null,
          username: u.username ?? null,
          email: u.email ?? null,
          displayName: u.displayName ?? 'Tilora Learner',
          avatarUrl: u.avatarUrl ?? null,
          cefrLevel: u.cefrLevel ?? 'A2',
          cefrScore: typeof u.cefrScore === 'number' ? u.cefrScore : cefrLevelToDefaultScore(u.cefrLevel ?? 'A2'),
          sessionsCount: u.sessionsCount ?? 0,
          avgIntelligibility: u.avgIntelligibility ?? 0,
        };
        this.users.set(user.id, user);
        if (user.telegramId !== null) this.usersByTg.set(user.telegramId, user.id);
        if (user.username) this.usersByUsername.set(user.username, user.id);
        if (user.email) this.usersByEmail.set(user.email, user.id);
      }
      for (const [uid, hash] of data.passwordHashes ?? []) {
        this.passwordHashes.set(uid, hash);
      }
      for (const [k, q] of data.quotas ?? []) {
        this.quotas.set(k, q);
      }
      for (const [uid, stats] of data.phonemeStats ?? []) {
        this.phonemeStats.set(uid, stats);
      }
      for (const thread of data.chatThreads ?? []) {
        this.chatThreads.set(thread.id, thread);
      }
      for (const [uid, wl] of data.waitlist ?? []) {
        this.waitlist.set(uid, wl);
      }
    } catch {
      // Ignore corrupt snapshot and start cleanly
    }
  }

  protected override onMutated(): void {
    if (this.hydrating) return;
    const snapshot: PersistedSnapshot = {
      version: 1,
      users: Array.from(this.users.values()).map((u) => ({
        ...u,
        telegramId: u.telegramId !== null ? u.telegramId.toString() : null,
      })),
      passwordHashes: Array.from(this.passwordHashes.entries()),
      quotas: Array.from(this.quotas.entries()),
      phonemeStats: Array.from(this.phonemeStats.entries()),
      chatThreads: Array.from(this.chatThreads.values()),
      waitlist: Array.from(this.waitlist.entries()),
    };

    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
      renameSync(tmpPath, this.filePath);
    } catch {
      // Best-effort local persistence
    }
  }
}
