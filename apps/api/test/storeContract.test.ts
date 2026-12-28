import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { handleTelegramUpdate } from '../src/bot/telegramBot.js';
import { EXAM_SETS } from '../src/domain/exams.js';
import { SCENARIO_SEEDS } from '../src/domain/scenarios.js';
import { seedScenarios } from '../src/domain/seedScenarios.js';
import type { ExamAnswer, ExamReport } from '../src/integrations/examGrader.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import {
  FileBackedTiloraStore,
  InMemoryTiloraStore,
  PrismaTiloraStore,
  type ChatTurnRecord,
  type TiloraStore,
} from '../src/store/tiloraStore.js';

/**
 * Every store must behave the same: tests run on memory, production on PostgreSQL.
 * The PostgreSQL part needs an empty, migrated database in `TEST_DATABASE_URL` (CI provides one).
 */
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? '';
const run = Math.random().toString(36).slice(2, 8);
const DAY = '2026-12-25';

interface Opened {
  store: TiloraStore;
  /** A second store on the same data, as after a restart. */
  reopen: () => TiloraStore;
  close: () => Promise<void>;
}

function openFile(): Opened {
  const dir = mkdtempSync(join(tmpdir(), 'store-contract-'));
  const path = join(dir, 'store.json');
  return {
    store: new FileBackedTiloraStore(path),
    reopen: () => new FileBackedTiloraStore(path),
    close: async () => rmSync(dir, { recursive: true, force: true }),
  };
}

function openMemory(): Opened {
  const store = new InMemoryTiloraStore();
  return { store, reopen: () => store, close: async () => undefined };
}

async function openPostgres(): Promise<Opened> {
  const prisma = new PrismaClient({ datasourceUrl: TEST_DATABASE_URL });
  await prisma.$connect();
  await seedScenarios(prisma);
  return {
    store: new PrismaTiloraStore(prisma),
    reopen: () => new PrismaTiloraStore(prisma),
    close: () => prisma.$disconnect(),
  };
}

const turn = (heardText: string): ChatTurnRecord => ({
  id: 't1',
  createdAt: new Date().toISOString(),
  heardText,
  intendedEnglish: heardText,
  betterVariant: '',
  upgradeReasonUz: '',
  aiReply: 'Why?',
  turnStatus: 'continue_chat',
  retryTarget: '',
  intelligibilityPct: 80,
  cefr: 'B1',
});

describe.each([
  { name: 'memory', open: async () => openMemory(), skip: false },
  { name: 'development file', open: async () => openFile(), skip: false },
  { name: 'PostgreSQL', open: openPostgres, skip: !TEST_DATABASE_URL },
])('$name store', ({ open, skip }) => {
  describe.skipIf(skip)('keeps the contract', () => {
    let opened: Opened;
    let store: TiloraStore;
    const accounts: string[] = [];
    let counter = 0;

    beforeAll(async () => {
      opened = await open();
      store = opened.store;
    });
    afterAll(async () => {
      for (const id of accounts) await store.deleteUser(id);
      await opened.close();
    });

    const createAccount = async (over: { email?: string | null; isPro?: boolean } = {}) => {
      counter += 1;
      const username = `contract_${run}_${counter}`;
      const user = await store.createLocalAccount({
        username,
        email: `${username}@mail.example`,
        displayName: 'Dilnoza',
        password: 'first-password',
        ...over,
      });
      accounts.push(user.id);
      return user;
    };
    const telegramId = () =>
      BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000));

    it('creates a Telegram learner once and never overwrites their choices', async () => {
      const id = telegramId();
      const first = await store.upsertTelegramUser({
        telegramId: id,
        uiLang: 'ru',
        displayName: 'Ali',
      });
      accounts.push(first.id);
      await store.updateUserProfile(first.id, { uiLang: 'en', targetAccent: 'UK' });
      const again = await store.upsertTelegramUser({
        telegramId: id,
        uiLang: 'ru',
        displayName: 'Other',
      });
      expect(again).toMatchObject({
        id: first.id,
        displayName: 'Ali',
        uiLang: 'en',
        targetAccent: 'UK',
        hasPassword: false,
        sessionVersion: 0,
        isPro: false,
      });
    });

    it('signs in by username or email and refuses taken ones', async () => {
      const user = await createAccount();
      const name = user.username ?? '';
      expect((await store.authenticateLocalAccount(name, 'first-password'))?.id).toBe(user.id);
      expect(
        (await store.authenticateLocalAccount(`${name}@MAIL.example`, 'first-password'))?.id,
      ).toBe(user.id);
      expect(await store.authenticateLocalAccount(name, 'wrong')).toBeNull();
      expect((await store.findUserByEmail(`${name}@Mail.Example`))?.id).toBe(user.id);
      await expect(
        store.createLocalAccount({ username: name, displayName: 'X', password: 'abcdef' }),
      ).rejects.toMatchObject({ statusCode: 409 });
    });

    it('changes a password once per session version', async () => {
      const user = await createAccount();
      const results = await Promise.all([
        store.setPassword(user.id, 'second-password', 0),
        store.setPassword(user.id, 'third-password', 0),
      ]);
      expect(results.filter(Boolean)).toHaveLength(1);
      expect((await store.getAuthState(user.id))?.sessionVersion).toBe(1);
      expect(await store.authenticateLocalAccount(user.username ?? '', 'first-password')).toBeNull();
      expect(await opened.reopen().getAuthState(user.id)).toMatchObject({ sessionVersion: 1 });
    });

    it('moves an email and keeps it unique', async () => {
      const [a, b] = [await createAccount({ email: null }), await createAccount()];
      await expect(store.setEmail(a.id, b.email ?? '')).rejects.toMatchObject({ statusCode: 409 });
      const next = `moved_${run}@mail.example`;
      expect((await store.setEmail(a.id, next.toUpperCase()))?.email).toBe(next);
      expect((await store.setEmail(a.id, next))?.email).toBe(next);
      expect((await store.findUserByEmail(next))?.id).toBe(a.id);
    });

    it('counts a daily quota correctly when requests arrive together', async () => {
      const user = await createAccount();
      await Promise.all(
        Array.from({ length: 20 }, () =>
          store.incrementDailyUsage(user.id, DAY, 'voiceSecUsed', 3),
        ),
      );
      expect((await store.getDailyQuota(user.id, DAY)).voiceSecUsed).toBe(60);
      expect((await store.getDailyQuota(user.id, '2026-12-26')).voiceSecUsed).toBe(0);
    });

    it('adds up what somebody has used on all days', async () => {
      const [user, other] = [await createAccount(), await createAccount()];
      expect(await store.getTotalUsage(user.id, 'liveSecUsed')).toBe(0);
      await store.incrementDailyUsage(user.id, DAY, 'liveSecUsed', 25);
      await store.incrementDailyUsage(user.id, DAY, 'voiceSecUsed', 90);
      await store.incrementDailyUsage(user.id, '2026-12-26', 'liveSecUsed', 10);
      await store.incrementDailyUsage(other.id, DAY, 'liveSecUsed', 500);
      expect(await store.getTotalUsage(user.id, 'liveSecUsed')).toBe(35);
      expect(await opened.reopen().getTotalUsage(user.id, 'liveSecUsed')).toBe(35);
    });

    it('saves conversations, words, sounds and memory', async () => {
      const user = await createAccount();
      const other = await createAccount();
      const thread = await store.upsertChatThread({
        userId: user.id,
        title: 'Talk',
        turnsJson: [turn('I live in Tashkent')],
        historyJson: [{ role: 'user', text: 'I live in Tashkent' }],
      });
      await store.upsertChatThread({ id: thread.id, userId: user.id, upgradesCount: 2 });
      const saved = await opened.reopen().getChatThread(user.id, thread.id);
      expect(saved).toMatchObject({ title: 'Talk', upgradesCount: 2 });
      expect(saved?.turnsJson[0].heardText).toBe('I live in Tashkent');
      expect(await store.getChatThread(other.id, thread.id)).toBeNull();
      expect(await store.deleteChatThread(other.id, thread.id)).toBe(false);

      const word = await store.upsertVocabWord({
        userId: user.id,
        assignedDate: DAY,
        word: 'figure out',
        meaningLocalized: 'tushunib olmoq',
        examplesJson: [{ english: 'I figured it out.', localized: 'Men tushundim.' }],
      });
      const [used] = await store.incrementVocabUsageInChat(user.id, [word.id]);
      expect(used.usageCountInChat).toBe(1);
      expect((await store.listVocabWords(user.id, DAY)).map((w) => w.word)).toEqual(['figure out']);
      const own = await store.upsertVocabWord({
        userId: user.id,
        assignedDate: DAY,
        word: "I'm  afraid not",
        meaningLocalized: 'afsuski yo‘q',
        source: 'own',
      });
      expect(own).toMatchObject({ word: "I'm afraid not", source: 'own' });
      const again = await store.upsertVocabWord({
        userId: user.id,
        assignedDate: DAY,
        word: "I'm afraid not",
        meaningLocalized: 'afsuski yo‘q',
        status: 'learning',
      });
      expect(again).toMatchObject({ id: own.id, source: 'own', status: 'learning' });
      expect(word.source).toBe('daily');

      expect(saved?.summary).toBeNull();
      const summary = { summary: 'Yaxshi', mistakes: [], phrases: [], nextStep: 'Gapiring', turnsCount: 1 };
      await store.upsertChatThread({ id: thread.id, userId: user.id, summary });
      await store.upsertChatThread({ id: thread.id, userId: user.id, title: 'Talk' });
      expect((await opened.reopen().getChatThread(user.id, thread.id))?.summary).toEqual(summary);

      await store.upsertPhonemeStat(user.id, 3, 60);
      await store.upsertPhonemeStat(user.id, 3, 80);
      expect(await store.listPhonemeStats(user.id)).toMatchObject([
        { ruleId: 3, attempts: 2, avgScore: 70, lastScore: 80 },
      ]);
      // Recent practice outweighs a long history of misses
      for (let i = 0; i < 20; i += 1) await store.upsertPhonemeStat(user.id, 4, 40);
      for (let i = 0; i < 10; i += 1) await store.upsertPhonemeStat(user.id, 4, 95);
      const practised = (await store.listPhonemeStats(user.id)).find((stat) => stat.ruleId === 4);
      expect(practised).toMatchObject({ attempts: 30, lastScore: 95 });
      expect(practised?.avgScore).toBeGreaterThan(70);

      await store.upsertLearnerMemoryProfile({
        userId: user.id,
        personaSummary: 'Dasturchi',
        knownFacts: ['Toshkentda yashaydi'],
        forgotten: ['Dasturchi'],
        events: [{ what: 'job interview', date: '2026-12-28', askedOn: null }],
        strengths: [],
        weaknesses: ['/θ/'],
        recurringInterests: [],
        recommendedFocus: [],
        coachDirective: '',
        summaryLocalized: '',
        analyzedTurnsCount: 1,
      });
      const profile = await opened.reopen().getLearnerMemoryProfile(user.id);
      expect(profile).toMatchObject({
        personaSummary: 'Dasturchi',
        knownFacts: ['Toshkentda yashaydi'],
        forgotten: ['Dasturchi'],
        events: [{ what: 'job interview', date: '2026-12-28', askedOn: null }],
        weaknesses: ['/θ/'],
      });
      // An analysis that says nothing about it keeps the list
      const { forgotten: _forgotten, events: _events, ...analysed } = profile!;
      expect(await store.upsertLearnerMemoryProfile(analysed)).toMatchObject({
        forgotten: ['Dasturchi'],
        events: [{ what: 'job interview' }],
      });
    });

    it('remembers who a talk is with, and the voices that were chosen', async () => {
      const user = await createAccount();
      expect([user.partner, user.voices]).toEqual(['', {}]);
      await store.updateUserProfile(user.id, { partner: 'jack' });
      await store.updateUserProfile(user.id, { voices: { reader: 'man3', emma: 'woman4' } });
      expect((await store.updateUserProfile(user.id, { uiLang: 'ru' }))?.voices).toEqual({
        reader: 'man3',
        emma: 'woman4',
      });
      const talk = await store.upsertChatThread({ userId: user.id, title: 'x', partner: 'leo' });
      await store.upsertChatThread({ id: talk.id, userId: user.id, title: 'y' });
      const later = opened.reopen();
      expect(await later.getUserById(user.id)).toMatchObject({
        partner: 'jack',
        voices: { reader: 'man3', emma: 'woman4' },
      });
      expect(await later.getChatThread(user.id, talk.id)).toMatchObject({
        title: 'y',
        partner: 'leo',
      });
    });

    it('keeps an exam with answers that arrive side by side', async () => {
      const [user, other] = [await createAccount(), await createAccount()];
      const [set] = EXAM_SETS;
      const exam = await store.createExamAttempt({
        userId: user.id,
        kind: set.kind,
        setId: set.id,
        tasks: set.tasks,
      });
      const answer = (taskId: string, transcript: string): ExamAnswer => ({
        taskId,
        transcript,
        seconds: 12,
        rhythm: {
          talkSec: 10,
          startSec: 1,
          longPauses: 0,
          longestPauseSec: 0.4,
          silencePct: 8,
          wordsPerMin: 110,
        },
        clarityPct: taskId === '2-1' ? 81 : null,
      });
      await Promise.all(
        set.tasks.map((task) => store.saveExamAnswer(user.id, exam.id, answer(task.id, 'first'))),
      );
      await store.saveExamAnswer(user.id, exam.id, answer('2-1', 'second'));
      await store.saveExamAnswer(other.id, exam.id, answer('3-1', 'not mine'));

      const running = await opened.reopen().getExamAttempt(user.id, exam.id);
      expect(running?.tasks).toEqual(set.tasks);
      expect(running?.answers).toHaveLength(set.tasks.length);
      expect(running?.answers.find((a) => a.taskId === '2-1')).toEqual(answer('2-1', 'second'));
      expect(running?.answers.find((a) => a.taskId === '3-1')?.transcript).toBe('first');
      expect(running).toMatchObject({ report: null, score: null, finishedAt: null });
      expect(await store.getExamAttempt(other.id, exam.id)).toBeNull();

      const report = { score: 57, summary: 'Yaxshi' } as ExamReport;
      const done = await store.finishExamAttempt(user.id, exam.id, { report, score: 57, cefr: 'B2' });
      expect(done).toMatchObject({ report, score: 57, cefr: 'B2' });
      expect(done?.finishedAt).toBeTruthy();
      // The first result stays
      await store.finishExamAttempt(user.id, exam.id, { report, score: 1, cefr: 'A1' });
      await store.createExamAttempt({ userId: user.id, kind: 'IELTS', setId: 'x', tasks: [] });
      const list = await opened.reopen().listExamAttempts(user.id);
      expect(list.map((item) => [item.kind, item.score])).toEqual([
        ['IELTS', null],
        ['MULTILEVEL', 57],
      ]);
      expect(await store.listExamAttempts(other.id)).toEqual([]);
    });

    it('keeps a notebook of mistakes, a plan per day and the days of practice', async () => {
      const [user, other] = [await createAccount(), await createAccount()];
      const slip = {
        said: 'I go yesterday',
        correct: 'I went yesterday',
        why: 'O‘tgan zamon',
        kind: 'grammar' as const,
        source: 'talk' as const,
      };
      const first = await store.noteMistake(user.id, slip);
      await store.noteMistake(other.id, slip);
      expect(first).toMatchObject({ ...slip, seenCount: 1, status: 'new', lastUsedAt: null });
      const reviewed = await store.updateMistake(user.id, first.id, {
        easeFactor: 2.6,
        intervalDays: 6,
        lastUsedAt: '2026-12-25T05:00:00.000Z',
        status: 'learning',
      });
      expect(reviewed).toMatchObject({ intervalDays: 6, lastUsedAt: '2026-12-25T05:00:00.000Z' });
      const again = await store.noteMistake(user.id, {
        ...slip,
        said: 'I go, yesterday!',
        rule: 'past_simple',
        hint: 'only for the talk',
      });
      expect(again).toMatchObject({ id: first.id, seenCount: 2, intervalDays: 1, easeFactor: 2.6 });
      expect(again.rule).toBe('past_simple');
      expect(again).not.toHaveProperty('hint');
      // One that comes without a rule keeps the one there is
      expect((await store.noteMistake(user.id, slip)).rule).toBe('past_simple');
      await store.noteMistake(user.id, { ...slip, said: 'she go', correct: 'she goes' });
      expect((await opened.reopen().listMistakes(user.id)).map((m) => m.said)).toEqual([
        'she go',
        'I go yesterday',
      ]);
      expect(await store.updateMistake(other.id, first.id, { ...first })).toBeNull();
      expect(await store.deleteMistake(other.id, first.id)).toBe(false);
      await store.trimMistakes(user.id, 1);
      expect((await store.listMistakes(user.id)).map((m) => m.said)).toEqual(['she go']);

      expect(await store.getDailyPlan(user.id, DAY)).toBeNull();
      const plans = await Promise.all([
        store.saveDailyPlan(user.id, DAY, [{ kind: 'talk' }]),
        store.saveDailyPlan(user.id, DAY, [{ kind: 'words', count: 4 }]),
      ]);
      expect(plans[0]).toEqual(plans[1]);
      expect(await opened.reopen().getDailyPlan(user.id, DAY)).toEqual(plans[0]);

      const before = new Date();
      await store.createConversationSession({
        userId: user.id,
        mode: 'FREE_TALK',
        llmProvider: 'test',
        accentProvider: 'test',
        activeSpeechSec: 14,
        overallScore: 77,
      });
      const [activity] = await opened.reopen().listActivity(user.id, new Date(before.getTime() - 1000));
      expect(activity).toMatchObject({ seconds: 14, clarityPct: 77 });
      expect(await store.listActivity(user.id, new Date(Date.now() + 60_000))).toEqual([]);

      const changed = await store.updateUserProfile(user.id, {
        examDate: '2027-03-14',
        levelTestedAt: '2026-12-25T05:00:00.000Z',
      });
      expect(changed).toMatchObject({ examDate: '2027-03-14', levelTestedAt: '2026-12-25T05:00:00.000Z' });
      await store.updateUserProfile(user.id, { totalXp: 5 });
      expect((await opened.reopen().getUserById(user.id))?.examDate).toBe('2027-03-14');
      await store.updateUserProfile(user.id, { examDate: null });
      expect((await store.getUserById(user.id))?.examDate).toBeNull();
    });

    it('turns the Pro plan on and off', async () => {
      const user = await createAccount({ isPro: true });
      expect((await store.getUserById(user.id))?.isPro).toBe(true);
      await store.setUserPro?.(user.id, false);
      expect((await store.getUserById(user.id))?.isPro).toBe(false);
    });

    it('offers every scenario with its texts', async () => {
      const slugs = (await store.listScenarios()).map((s) => s.slug);
      expect(new Set(slugs)).toEqual(new Set(SCENARIO_SEEDS.map((s) => s.slug)));
      const scenario = await store.getScenarioBySlug('dispatch-rate-negotiation');
      expect(scenario?.titleJson.uz_latn).toBeTruthy();
    });

    it('removes everything that belonged to a deleted account, and nothing else', async () => {
      const [gone, stays] = [await createAccount({ isPro: true }), await createAccount()];
      for (const { id } of [gone, stays]) {
        await store.upsertChatThread({ userId: id, title: 'Talk' });
        await store.upsertVocabWord({
          userId: id,
          assignedDate: DAY,
          word: 'reliable',
          meaningLocalized: 'ishonchli',
        });
        await store.upsertPhonemeStat(id, 1, 50);
        await store.createExamAttempt({ userId: id, kind: 'IELTS', setId: 'x', tasks: [] });
        await store.noteMistake(id, {
          said: 'a go',
          correct: 'a goes',
          why: '',
          kind: 'grammar',
          source: 'exam',
        });
        await store.saveDailyPlan(id, DAY, [{ kind: 'talk' }]);
        await store.incrementDailyUsage(id, DAY, 'textTurnsUsed', 1);
        await store.addWaitlistEntry({ userId: id, desiredPlan: 'UZ_MONTHLY' });
        await store.createConversationSession({
          userId: id,
          mode: 'FREE_TALK',
          llmProvider: 'test',
          accentProvider: 'test',
          activeSpeechSec: 5,
        });
      }
      const waiting = await store.getWaitlistCount();
      expect(await store.deleteUser(gone.id)).toBe(true);
      expect(await store.deleteUser(gone.id)).toBe(false);

      const after = opened.reopen();
      expect(await after.getUserById(gone.id)).toBeNull();
      expect(await after.getAuthState(gone.id)).toBeNull();
      expect(await after.listChatThreads(gone.id)).toEqual([]);
      expect(await after.listVocabWords(gone.id)).toEqual([]);
      expect(await after.listPhonemeStats(gone.id)).toEqual([]);
      expect(await after.listExamAttempts(gone.id)).toEqual([]);
      expect(await after.listMistakes(gone.id)).toEqual([]);
      expect(await after.getDailyPlan(gone.id, DAY)).toBeNull();
      expect(await after.listActivity(gone.id, new Date(0))).toEqual([]);
      expect(await after.listMistakes(stays.id)).toHaveLength(1);
      expect((await after.getDailyQuota(gone.id, DAY)).textTurnsUsed).toBe(0);
      expect(await after.getWaitlistCount()).toBe(waiting - 1);
      expect(await after.listChatThreads(stays.id)).toHaveLength(1);
      expect(await after.listVocabWords(stays.id)).toHaveLength(1);
      expect(await after.listExamAttempts(stays.id)).toHaveLength(1);
      expect((await after.getUserById(stays.id))?.id).toBe(stays.id);
    });

    it('makes one account of two, and loses nothing the learner has done', async () => {
      const site = await createAccount();
      const teacher = await createAccount();
      const telegramId = BigInt(Math.floor(Math.random() * 1e12));
      const bot = await store.upsertTelegramUser({ telegramId, displayName: 'Ali' });
      const word = (userId: string, name: string, intervalDays: number) =>
        store.upsertVocabWord({ userId, assignedDate: DAY, word: name, meaningLocalized: 'm', intervalDays });
      const slip = { why: '', kind: 'grammar' as const, source: 'talk' as const };
      const scene = SCENARIO_SEEDS[0];

      await word(site.id, 'reliable', 1);
      await word(site.id, 'careful', 30);
      await word(bot.id, 'reliable', 12); // further along in the bot
      await word(bot.id, 'careful', 2);
      await word(bot.id, 'honest', 1);
      await store.noteMistake(site.id, { ...slip, said: 'a go', correct: 'a goes' });
      await store.noteMistake(bot.id, { ...slip, said: 'a go', correct: 'a goes' });
      await store.noteMistake(bot.id, { ...slip, said: 'a go', correct: 'a goes' });
      await store.noteMistake(bot.id, { ...slip, said: 'he have', correct: 'he has' });
      await store.upsertPhonemeStat(site.id, 1, 50);
      await store.upsertPhonemeStat(bot.id, 1, 70);
      await store.upsertPhonemeStat(bot.id, 1, 90);
      await store.upsertPhonemeStat(bot.id, 5, 60);
      await store.saveSoundCourse(bot.id, 2, { hear: 1 } as never);
      await store.incrementDailyUsage(site.id, DAY, 'voiceSecUsed', 40);
      await store.incrementDailyUsage(bot.id, DAY, 'voiceSecUsed', 100);
      await store.incrementDailyUsage(bot.id, '2026-12-24', 'textTurnsUsed', 3);
      await store.saveDailyPlan(site.id, DAY, [{ kind: 'talk' }]);
      await store.saveDailyPlan(bot.id, DAY, [{ kind: 'talk' }]);
      const talk = await store.upsertChatThread({ userId: bot.id, title: 'In the bot', turnsJson: [turn('hello')] });
      await store.upsertChatThread({ userId: site.id, title: 'On the site' });
      await store.createExamAttempt({ userId: bot.id, kind: 'IELTS', setId: 'x', tasks: [] });
      await store.createConversationSession({ userId: bot.id, mode: 'FREE_TALK', scenarioSlug: scene.slug, llmProvider: 't', accentProvider: 't', activeSpeechSec: 5 });
      await store.setUserPro?.(bot.id, true);
      const codes = [0, 1].map(() => `J${Math.random().toString(36).slice(2, 7).toUpperCase()}`);
      const both = await store.createGroup(teacher.id, 'Both', codes[0]);
      const one = await store.createGroup(teacher.id, 'Bot only', codes[1]);
      await store.addMember(both.id, site.id);
      await store.addMember(both.id, bot.id);
      await store.addMember(one.id, bot.id);
      const homework = await store.createHomework({ groupId: both.id, task: { kind: 'sound', ruleId: 1 }, note: '', dueDate: '2027-01-09' });
      await store.saveHomeworkResult({ homeworkId: homework.id, userId: site.id, score: 40, detail: null });
      await store.saveHomeworkResult({ homeworkId: homework.id, userId: bot.id, score: 90, detail: null });

      expect(await store.joinAccounts(bot.id, site.id)).toMatchObject({ id: site.id, telegramId, isPro: true });
      expect(await store.joinAccounts(bot.id, site.id)).toBeNull();

      const after = opened.reopen();
      expect(await after.getUserById(bot.id)).toBeNull();
      expect((await after.upsertTelegramUser({ telegramId })).id).toBe(site.id);
      expect((await after.getUserById(site.id))?.hasPassword).toBe(true);
      const words = await after.listVocabWords(site.id);
      expect(Object.fromEntries(words.map((it) => [it.word, it.intervalDays]))).toEqual({ reliable: 12, careful: 30, honest: 1 });
      const mistakes = await after.listMistakes(site.id);
      expect(Object.fromEntries(mistakes.map((it) => [it.said, it.seenCount]))).toEqual({ 'a go': 2, 'he have': 1 });
      const sounds = await after.listPhonemeStats(site.id);
      expect(Object.fromEntries(sounds.map((it) => [it.ruleId, it.attempts]))).toEqual({ 1: 2, 5: 1 });
      expect((await after.listSoundCourses(site.id)).map((it) => it.ruleId)).toEqual([2]);
      // The limits of the day are not doubled by having had two accounts
      expect((await after.getDailyQuota(site.id, DAY)).voiceSecUsed).toBe(140);
      expect((await after.getDailyQuota(site.id, '2026-12-24')).textTurnsUsed).toBe(3);
      expect(await after.getDailyPlan(site.id, DAY)).toHaveLength(1);
      const talks = await after.listChatThreads(site.id);
      expect(talks.map((it) => it.title).sort()).toEqual(['In the bot', 'On the site']);
      // A talk of last week is still one of last week
      expect(talks.find((it) => it.id === talk.id)?.updatedAt).toBe(talk.updatedAt);
      expect(await after.listExamAttempts(site.id)).toHaveLength(1);
      expect(await after.listActivity(site.id, new Date(0))).toHaveLength(1);
      expect((await after.listMemberships(site.id)).map((it) => it.name).sort()).toEqual(['Bot only', 'Both']);
      expect(await after.listMembers(both.id)).toHaveLength(1);
      expect(await after.listHomeworkResults([homework.id], site.id)).toMatchObject([{ score: 90 }]);
    });

    it('keeps groups, their members and the best result of each homework', async () => {
      const [teacher, first, second] = [await createAccount(), await createAccount(), await createAccount()];
      const code = `C${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      const group = await store.createGroup(teacher.id, 'B2 kechki', code);
      expect(await store.getGroupByCode(code)).toEqual(group);
      expect(await store.getGroupByCode('NOBODY')).toBeNull();
      await store.addMember(group.id, first.id);
      await store.addMember(group.id, second.id);
      await store.addMember(group.id, first.id);
      expect((await store.listMembers(group.id)).map((user) => user.id)).toEqual([first.id, second.id]);
      expect(await store.listGroups(teacher.id)).toMatchObject([{ id: group.id, studentsCount: 2 }]);
      expect(await store.listMemberships(first.id)).toMatchObject([
        { id: group.id, name: 'B2 kechki', teacherName: teacher.displayName },
      ]);
      expect((await store.updateGroup(group.id, { name: 'C1' })).name).toBe('C1');

      const later = await store.createHomework({
        groupId: group.id, task: { kind: 'sound', ruleId: 1 }, note: '', dueDate: '2027-01-09',
      }); // prettier-ignore
      const sooner = await store.createHomework({
        groupId: group.id, task: { kind: 'speak', question: 'Why?' }, note: 'x', dueDate: '2027-01-02',
      }); // prettier-ignore
      expect((await store.listHomework([group.id])).map((it) => it.id)).toEqual([sooner.id, later.id]);
      expect(await store.listHomework([])).toEqual([]);
      expect(await store.getHomework(sooner.id)).toEqual(sooner);

      const detail = {
        transcript: 'Because.', marks: { content: 5, grammar: 5, vocabulary: 5 },
        clarityPct: null, mistakes: [], comment: 'ok',
      }; // prettier-ignore
      const save = (score: number, userId = first.id) =>
        store.saveHomeworkResult({ homeworkId: sooner.id, userId, score, detail: { ...detail, comment: `${score}` } });
      expect(await save(60)).toMatchObject({ score: 60, attempts: 1 });
      expect(await save(40)).toMatchObject({ score: 60, attempts: 2, detail: { comment: '60' } });
      expect(await save(90)).toMatchObject({ score: 90, attempts: 3, detail: { comment: '90' } });
      await save(10, second.id);

      const reopened = opened.reopen();
      expect(await reopened.listHomeworkResults([sooner.id, later.id])).toHaveLength(2);
      expect(await reopened.listHomeworkResults([sooner.id], first.id)).toMatchObject([{ score: 90 }]);
      expect(await store.removeMember(group.id, second.id)).toBe(true);
      expect(await store.removeMember(group.id, second.id)).toBe(false);
      await store.deleteUser(first.id); // takes the membership and the results along
      expect(await store.listMembers(group.id)).toEqual([]);
      await store.deleteHomework(later.id);
      await store.deleteUser(teacher.id);
      expect(await store.getGroup(group.id)).toBeNull();
      expect(await store.getHomework(sooner.id)).toBeNull();
    });

    it('keeps scenes for their owner only, newest first', async () => {
      const [mine, other] = [await createAccount(), await createAccount()];
      const scene = {
        title: 'Shifokor', situation: 'Qabulda', role: 'You are a doctor.', speaker: 'man' as const,
        thing: 'medicine' as const, cefr: 'A2', opening: 'What brings you in?',
        goals: [{ id: 'g1', en: 'says what hurts', text: 'Nima og‘riyotganini ayting' }],
        phrases: [{ english: 'sore throat', meaning: 'tomoq og‘rig‘i' }],
      }; // prettier-ignore
      const first = await store.createOwnScene(mine.id, { request: 'shifokorga boraman', scene });
      await new Promise((resolve) => setTimeout(resolve, 5));
      const second = await store.createOwnScene(mine.id, { request: 'mehmonxona', scene });
      const later = opened.reopen();
      expect((await later.listOwnScenes(mine.id)).map((own) => own.id)).toEqual([second.id, first.id]);
      expect(await later.getOwnScene(mine.id, first.id)).toMatchObject({ request: 'shifokorga boraman', scene });
      expect(await store.getOwnScene(other.id, first.id)).toBeNull();
      expect(await store.deleteOwnScene(other.id, first.id)).toBe(false);
      expect(await store.deleteOwnScene(mine.id, first.id)).toBe(true);
      await store.deleteUser(mine.id);
      expect(await store.listOwnScenes(mine.id)).toEqual([]);
    });

    it('keeps the courses of sounds and the learner’s own sentences', async () => {
      const user = await createAccount();
      expect(await store.listSoundCourses(user.id)).toEqual([]);
      await store.saveSoundCourse(user.id, 10, { listen: 100 });
      await store.saveSoundCourse(user.id, 1, { listen: 100, tell: 88 });
      await store.saveSoundCourse(user.id, 10, { listen: 100, tell: 75 });
      const word = { userId: user.id, assignedDate: DAY, word: 'reliable', meaningLocalized: 'ishonchli' };
      expect((await store.upsertVocabWord(word)).ownSentence).toBeNull();
      await store.upsertVocabWord({ ...word, ownSentence: 'This bus is reliable.' });
      await store.upsertVocabWord({ ...word, status: 'learning' });

      const later = opened.reopen();
      expect(await later.listSoundCourses(user.id)).toMatchObject([
        { ruleId: 1, best: { listen: 100, tell: 88 } },
        { ruleId: 10, best: { listen: 100, tell: 75 } },
      ]);
      expect((await later.listVocabWords(user.id))[0]).toMatchObject({
        ownSentence: 'This bus is reliable.',
        status: 'learning',
      });
      await store.deleteUser(user.id);
      expect(await store.listSoundCourses(user.id)).toEqual([]);
    });

    it('keeps what the Uzbek companion was told, and its talks apart from the English ones', async () => {
      const user = await createAccount();
      const [job, exam] = await store.addMateFacts(user.id, [
        { text: 'Bankda ishlaydi', date: null },
        { text: 'Imtihoni bor', date: '2027-01-02' },
      ]);
      const recap = {
        linesCount: 2,
        summary: 's',
        view: 'v',
        question: 'q',
        debate: null,
      };
      const thread = await store.upsertChatThread({
        userId: user.id,
        kind: 'mate',
        title: 'Uydan ishlash',
        contextPreset: 'debate_against',
        customContext: 'Uydan ishlash',
        partner: 'temur',
        turnsJson: [],
        historyJson: [{ role: 'ai', text: 'Salom' }],
      });
      await store.upsertChatThread({ id: thread.id, userId: user.id, recap });

      const again = opened.reopen();
      const facts = await again.listMateFacts(user.id);
      expect(new Set(facts.map((fact) => fact.id))).toEqual(new Set([job.id, exam.id]));
      expect(facts.find((fact) => fact.id === exam.id)).toMatchObject({ date: '2027-01-02' });
      expect((await again.listChatThreads(user.id, 'mate')).map((it) => it.id)).toEqual([thread.id]);
      expect(await again.getChatThread(user.id, thread.id)).toMatchObject({ kind: 'mate', recap });

      const other = await createAccount();
      await store.deleteMateFacts(other.id, [job.id]); // not theirs
      await store.deleteMateFacts(user.id, [exam.id]);
      expect((await store.listMateFacts(user.id)).map((fact) => fact.id)).toEqual([job.id]);
      await store.deleteUser(user.id);
      expect(await store.listMateFacts(user.id)).toEqual([]);
    });

    it('reminds each Telegram learner at most once a day', async () => {
      const make = async () => {
        const user = await store.upsertTelegramUser({ telegramId: telegramId(), uiLang: 'ru' });
        accounts.push(user.id);
        return user;
      };
      const [early, late, none] = [await make(), await make(), await make()];
      const web = await createAccount(); // has no Telegram, so nobody can write to them
      for (const [user, reminderHour] of [
        [early, 8],
        [late, 21],
        [web, 8],
      ] as const) {
        await store.updateUserProfile(user.id, { reminderHour });
      }
      const due = async (from: number, to: number) => {
        const mine = new Set([early.id, late.id, none.id, web.id]);
        const list = await store.listDueReminders({ from, to, todayKey: DAY }, 1000);
        return list.map((user) => user.id).filter((id) => mine.has(id));
      };
      expect(await due(6, 8)).toEqual([early.id]);
      expect(await due(9, 11)).toEqual([]);
      expect(new Set(await due(0, 23))).toEqual(new Set([early.id, late.id]));
      const claims = await Promise.all([1, 2, 3].map(() => store.claimReminder(early.id, DAY)));
      expect(claims.filter(Boolean)).toHaveLength(1);
      expect(await due(6, 8)).toEqual([]);
      expect(await store.claimReminder(early.id, '2026-12-26')).toBe(true);
      expect((await opened.reopen().getUserById(early.id))?.reminderHour).toBe(8);
    });

    it('remembers the language chosen in the Telegram bot', async () => {
      const from = { id: Number(telegramId() % 1_000_000_000_000n), first_name: 'Ali', language_code: 'en' };
      const deps = { store, quotaGuard: new QuotaGuard(store, null) };
      const say = async (text: string) => {
        const actions = await handleTelegramUpdate(
          { update_id: 1, message: { message_id: 1, chat: { id: from.id, type: 'private' }, from, text } },
          deps,
        );
        return String(actions[0].payload.text);
      };
      expect(await say('/start')).toContain('Welcome');
      await handleTelegramUpdate(
        { update_id: 2, callback_query: { id: 'c1', from, data: 'lang:ru' } },
        deps,
      );
      expect(await say('/start')).toContain('Здравствуйте');

      const user = await opened.reopen().upsertTelegramUser({
        telegramId: BigInt(from.id),
        uiLang: 'en',
      });
      accounts.push(user.id);
      expect(user).toMatchObject({ uiLang: 'ru', displayName: 'Ali' });
    });
  });
});
