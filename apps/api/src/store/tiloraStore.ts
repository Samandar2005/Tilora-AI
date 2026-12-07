import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient, SessionMode } from '@prisma/client';
import { SCENARIO_SEEDS } from '../domain/scenarios.js';
import type { AccentTarget, UiLang } from '../domain/phonetics.js';
import type { QuotaPersistenceAdapter } from '../services/quotaGuard.js';

export interface UserRecord {
  id: string;
  telegramId: bigint | null;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  cefrLevel: string;
  learningGoal: string;
  region: string | null;
  currentStreak: number;
  totalXp: number;
  isPro: boolean;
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
  }): Promise<UserRecord>;
  getUserById(userId: string): Promise<UserRecord | null>;
  setUserPro?(userId: string, isPro: boolean): Promise<void> | void;
  listScenarios(mode?: SessionMode): Promise<ScenarioRecord[]>;
  getScenarioBySlug(slug: string): Promise<ScenarioRecord | null>;
  listPhonemeStats(userId: string): Promise<PhonemeStatRecord[]>;
  upsertPhonemeStat(userId: string, ruleId: number, score: number): Promise<void>;
  createConversationSession(input: ConversationSessionInput): Promise<{ id: string }>;
  addWaitlistEntry(params: {
    userId: string;
    desiredPlan: string;
    note?: string;
  }): Promise<{ id: string; totalCount: number }>;
  getWaitlistCount(): Promise<number>;
}

/**
 * PostgreSQL-backed store via Prisma Client.
 */
export class PrismaTiloraStore implements TiloraStore {
  constructor(private readonly prisma: PrismaClient) {}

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
  }): Promise<UserRecord> {
    const user = await this.prisma.user.upsert({
      where: { telegramId: params.telegramId },
      create: {
        telegramId: params.telegramId,
        uiLang: params.uiLang ?? 'uz_latn',
      },
      update: {},
    });

    const isPro = await this.hasActiveSubscription(user.id);
    return {
      id: user.id,
      telegramId: user.telegramId,
      uiLang: user.uiLang,
      targetAccent: user.targetAccent,
      cefrLevel: user.cefrLevel,
      learningGoal: user.learningGoal,
      region: user.region,
      currentStreak: user.currentStreak,
      totalXp: user.totalXp,
      isPro,
    };
  }

  public async getUserById(userId: string): Promise<UserRecord | null> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return null;
    const isPro = await this.hasActiveSubscription(user.id);
    return {
      id: user.id,
      telegramId: user.telegramId,
      uiLang: user.uiLang,
      targetAccent: user.targetAccent,
      cefrLevel: user.cefrLevel,
      learningGoal: user.learningGoal,
      region: user.region,
      currentStreak: user.currentStreak,
      totalXp: user.totalXp,
      isPro,
    };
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

    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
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
 * In-memory TiloraStore used for automated Vitest HTTP tests and local zero-DB runs.
 */
export class InMemoryTiloraStore implements TiloraStore {
  private readonly users = new Map<string, UserRecord>();
  private readonly usersByTg = new Map<bigint, string>();
  private readonly quotas = new Map<string, { accentTestsUsed: number; voiceSecUsed: number }>();
  private readonly phonemeStats = new Map<string, PhonemeStatRecord[]>();
  private readonly sessions: Array<ConversationSessionInput & { id: string }> = [];
  private readonly waitlist = new Map<string, { id: string; desiredPlan: string; note?: string }>();

  public async upsertTelegramUser(params: {
    telegramId: bigint;
    uiLang?: UiLang;
  }): Promise<UserRecord> {
    const existingId = this.usersByTg.get(params.telegramId);
    if (existingId) {
      const u = this.users.get(existingId);
      if (u) return u;
    }

    const user: UserRecord = {
      id: `usr_${randomUUID().slice(0, 12)}`,
      telegramId: params.telegramId,
      uiLang: params.uiLang ?? 'uz_latn',
      targetAccent: 'US',
      cefrLevel: 'A2',
      learningGoal: 'IELTS',
      region: null,
      currentStreak: 0,
      totalXp: 0,
      isPro: false,
    };
    this.users.set(user.id, user);
    this.usersByTg.set(params.telegramId, user.id);
    return user;
  }

  public async getUserById(userId: string): Promise<UserRecord | null> {
    return this.users.get(userId) ?? null;
  }

  public setUserPro(userId: string, isPro: boolean): void {
    const u = this.users.get(userId);
    if (u) u.isPro = isPro;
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
    return this.phonemeStats.get(userId) ?? [];
  }

  public async upsertPhonemeStat(userId: string, ruleId: number, score: number): Promise<void> {
    const list = this.phonemeStats.get(userId) ?? [];
    const found = list.find((item) => item.ruleId === ruleId);
    if (!found) {
      list.push({ ruleId, attempts: 1, avgScore: score, lastScore: score });
      this.phonemeStats.set(userId, list);
      return;
    }
    const attempts = found.attempts + 1;
    found.avgScore = (found.avgScore * found.attempts + score) / attempts;
    found.attempts = attempts;
    found.lastScore = score;
  }

  public async createConversationSession(input: ConversationSessionInput): Promise<{ id: string }> {
    const id = `ses_${randomUUID().slice(0, 12)}`;
    this.sessions.push({ ...input, id });
    return { id };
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
    return { id, totalCount: this.waitlist.size };
  }

  public async getWaitlistCount(): Promise<number> {
    return this.waitlist.size;
  }
}
