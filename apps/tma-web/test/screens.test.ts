import { createElement, Suspense, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CardReview } from '../src/components/CardReview.tsx';
import { Feedback } from '../src/components/Feedback.tsx';
import { MemorySection } from '../src/components/MemorySection.tsx';
import { ScenesView } from '../src/components/ScenesView.tsx';
import { SoundsView } from '../src/components/SoundsView.tsx';
import { openQuestion, TodayView } from '../src/components/TodayView.tsx';
import { WeekCard } from '../src/components/WeekCard.tsx';
import { WordsView } from '../src/components/WordsView.tsx';
import { loadLanguage, TRANSLATIONS } from '../src/i18n/translations.ts';
import { threadOpening, type WaveMode } from '../src/lib/abr.ts';
import { markWords } from '../src/lib/markWords.ts';
import { moveTo, throwCard } from '../src/lib/motion.ts';
import { dayText, weekdayText } from '../src/lib/profileHelpers.ts';
import { voiceFor } from '../src/lib/silk.ts';
import { soundName } from '../src/lib/soundName.ts';
import { split } from '../src/lib/split.tsx';
import type {
  ChatTurnItem,
  DailyQuota,
  DailyVocabPayload,
  DayPlan,
  LearnerMemoryProfile,
  PhoneticRule,
  PlanStep,
  ScenarioItem,
  UiLang,
  UserProfile,
  UserVocabWord,
  WeekReport,
  WordAssessment,
} from '../src/types.ts';

await Promise.all((['uz_cyrl', 'ru', 'en'] as const).map(loadLanguage));

const LANGS: UiLang[] = ['uz_latn', 'uz_cyrl', 'ru', 'en'];
const everywhere = (text: string) => ({ uz_latn: text, uz_cyrl: text, ru: text, en: text });
const nothing = () => undefined;

const user = {
  id: 'u1',
  displayName: 'Dilnoza Karimova',
  cefrLevel: 'B1',
  currentStreak: 3,
  sessionsCount: 5,
  practicedToday: false,
  isPro: false,
  learningGoal: 'IELTS',
  progress: { currentCefr: 'B1', cefrScore: 47, nextLevel: 'B2', pointsToNextLevel: 15.4 },
} as unknown as UserProfile;
const quota = { isPro: false, accentTestsUsed: 0, accentTestsRemaining: 2 } as DailyQuota;
const rule: PhoneticRule = {
  id: 1,
  code: 'voiceless_th',
  ipa: '/θ/',
  title: everywhere('/θ/ (jarangsiz th)'),
  examples: ['think'],
  commonMistake: everywhere('sink'),
  tip: everywhere('Til uchi tishlar orasida'),
};
const word = (over: Partial<UserVocabWord>): UserVocabWord => ({
  id: 'w1',
  userId: 'u1',
  assignedDate: '2026-12-25',
  word: 'reliable',
  ipa: '/rɪˈlaɪəbəl/',
  partOfSpeech: 'adjective',
  cefrLevel: 'B1',
  topic: 'work',
  meaningLocalized: 'ishonchli',
  examplesJson: [],
  status: 'new',
  usageCountInChat: 0,
  targetUseCount: 3,
  easeFactor: 2.5,
  intervalDays: 1,
  lastUsedAt: null,
  createdAt: '',
  updatedAt: '',
  ...over,
});
const vocab = (dueTodayCount: number): DailyVocabPayload =>
  ({
    dateKey: '2026-12-25',
    todayWords: [word({})],
    allWords: [word({})],
    dueWords: dueTodayCount > 0 ? [word({})] : [],
    targetForChat: [],
    stats: { dueTodayCount },
  }) as unknown as DailyVocabPayload;

const plan = (steps: PlanStep[], exam: DayPlan['exam'] = null): DayPlan => ({
  dateKey: '2026-12-25',
  steps,
  dueMistakes: 0,
  exam,
});
const STEPS: PlanStep[] = [
  { kind: 'mistakes', count: 3, done: false },
  { kind: 'words', count: 4, done: false },
  { kind: 'sound', ruleId: 1, done: false },
  { kind: 'talk', done: false },
];

function today(uiLang: UiLang, over: Partial<ComponentProps<typeof TodayView>> = {}): string {
  return renderToStaticMarkup(
    createElement(TodayView, {
      token: 't',
      user,
      uiLang,
      plan: plan(STEPS),
      week: null,
      vocab: vocab(4),
      rules: [rule],
      stats: [{ ruleId: 1, attempts: 3, avgScore: 58 }],
      scenarios: [],
      homework: [],
      teaching: [],
      accountButton: null,
      onShown: nothing,
      onTalk: nothing,
      onReview: nothing,
      onOpenSounds: nothing,
      onOpenExam: nothing,
      onPickGoal: nothing,
      onPickDay: nothing,
      ...over,
    } as ComponentProps<typeof TodayView>),
  );
}

describe('Today screen', () => {
  it('shows what is left to do and the weakest sound in every language', () => {
    for (const uiLang of LANGS) {
      const t = TRANSLATIONS[uiLang];
      const html = today(uiLang);
      expect(html).toContain(t.planWordsTodo(4));
      expect(html).toContain(t.planTalkTodo);
      expect(html).toContain(t.planMistakesTodo(3));
      expect(html).toContain(t.planSoundWeak('Jarangsiz th'));
      expect(html).toContain('/θ/');
      expect(html).toContain('58%');
      expect(html).not.toContain('is-done');
      expect(html).not.toContain(t.goalAsk);
    }
  });

  it('ticks off finished steps', () => {
    const t = TRANSLATIONS.uz_latn;
    const html = today('uz_latn', { plan: plan(STEPS.map((step) => ({ ...step, done: true }))) });
    expect(html.match(/row is-done/g)).toHaveLength(4);
    for (const text of [t.planTalkDone, t.planMistakesDone, t.planWordsDone, t.planSoundDone]) {
      expect(html).toContain(text);
    }
  });

  it('waits for the plan, and still offers something when there is none', () => {
    const t = TRANSLATIONS.uz_latn;
    expect(today('uz_latn', { plan: undefined })).not.toContain(t.planTalk);
    const html = today('uz_latn', { plan: null });
    expect(html).toContain(t.planTalk);
    expect(html).not.toContain('is-done');
    expect(html).not.toContain(t.dayTitle);
  });

  it('offers the level test and the exam the learner prepares for', () => {
    for (const uiLang of LANGS) {
      const t = TRANSLATIONS[uiLang];
      const html = today(uiLang, {
        plan: plan([
          { kind: 'level', done: false },
          { kind: 'exam', exam: 'IELTS', done: false },
        ]),
      });
      expect(html).toContain(t.planLevelTodo);
      expect(html).toContain(t.examIelts);
    }
  });

  it('counts the days to the exam, or asks for the day', () => {
    for (const uiLang of LANGS) {
      const t = TRANSLATIONS[uiLang];
      const html = today(uiLang, { plan: plan(STEPS, { date: '2027-01-18', daysLeft: 24 }) });
      expect(html).toContain('>24<');
      expect(html).toContain('2027');
      expect(today(uiLang)).toContain(t.dayAsk);
      expect(today(uiLang, { plan: plan(STEPS, { date: '2026-12-25', daysLeft: 0 }) })).toContain(
        t.dayLeft(0),
      );
    }
  });

  it('asks a newcomer for a goal', () => {
    const html = today('en', { user: { ...user, sessionsCount: 0 } });
    expect(html).toContain(TRANSLATIONS.en.goalAsk);
  });

  it('continues with the question the learner has to answer', () => {
    expect(openQuestion('Same here! I go to the park. Where do you like to walk?')).toBe(
      'Where do you like to walk?',
    );
    expect(openQuestion('What do you do? Tell me more.')).toBe('What do you do?');
    expect(openQuestion('Tell me about your city')).toBe('Tell me about your city');
  });
});

describe('Dates', () => {
  it('are written in the language of the interface, whatever the browser knows', () => {
    const late = '2026-12-24T20:30:00.000Z'; // already the 25th in Tashkent
    expect(LANGS.map((lang) => dayText(late, lang))).toEqual([
      '25-dekabr, 2026',
      '25 декабрь, 2026',
      '25 декабря 2026 г.',
      '25 December 2026',
    ]);
    expect(LANGS.map((lang) => weekdayText('2026-12-25', lang, 'long'))).toEqual([
      'juma',
      'жума',
      'пятница',
      'Friday',
    ]);
    expect(weekdayText('2026-12-21', 'uz_latn', 'short')).toBe('Du');
  });
});

describe('The week', () => {
  const week: WeekReport = {
    days: [0, 300, 0, 620, 90, 20, 480].map((seconds, i) => ({
      dateKey: `2026-12-${19 + i}`,
      seconds,
    })),
    seconds: 1510,
    secondsBefore: 900,
    activeDays: 5,
    turns: 40,
    wordsReviewed: 23,
    mistakesReviewed: 5,
    clarityPct: 78,
    clarityBefore: 74,
  };

  it('tells every day in words, and compares with the week before', () => {
    for (const uiLang of LANGS) {
      const t = TRANSLATIONS[uiLang];
      const html = renderToStaticMarkup(createElement(WeekCard, { week, uiLang, t }));
      expect(html.match(/<li/g)).toHaveLength(7);
      expect(html).toContain(`: 10 ${t.weekMinutes}`);
      expect(html).toContain(t.weekMore(10));
      expect(html).toContain('78% (+4)');
      expect(html).toContain('height:100%'); // the longest day fills the chart
      const less = renderToStaticMarkup(
        createElement(WeekCard, {
          week: { ...week, secondsBefore: 3000, clarityPct: null },
          uiLang,
          t,
        }),
      );
      expect(less).toContain(t.weekLess(25));
      expect(less).not.toContain('%</dd>');
    }
  });
});

describe('What the AI remembers', () => {
  const memory = {
    knownFacts: ['Toshkentda yashaydi', 'Backend dasturchi'],
    weaknesses: ['th'],
    recommendedFocus: [],
    summaryLocalized: '',
    personaSummary: '',
  } as unknown as LearnerMemoryProfile;
  const show = (value: LearnerMemoryProfile | null) =>
    renderToStaticMarkup(
      createElement(MemorySection, {
        token: 't',
        t: TRANSLATIONS.uz_latn,
        uiLang: 'uz_latn',
        memory: value,
        onMemoryUpdated: nothing,
      }),
    );

  it('can be corrected fact by fact, and wiped', () => {
    const t = TRANSLATIONS.uz_latn;
    const html = show(memory);
    expect(html).toContain(`aria-label="${t.memoryForget}: Backend dasturchi"`);
    expect(html).toContain(`aria-label="${t.memoryEdit}: Toshkentda yashaydi"`);
    expect(html).toContain(t.memoryClear);
    expect(html).toContain(t.memoryRewriting);
    expect(show(null)).toContain(t.memoryEmpty);
    expect(show(null)).not.toContain(t.memoryClear);
    expect(html).not.toContain(t.memoryEvents);
  });

  it('shows what is coming up, with its day', () => {
    const t = TRANSLATIONS.uz_latn;
    const html = show({
      ...memory,
      knownFacts: [],
      events: [{ what: 'job interview', date: '2026-12-28' }],
    });
    expect(html).toContain(t.memoryEvents);
    expect(html).toContain('28-dekabr');
    expect(html).toContain(`aria-label="${t.memoryForget}: job interview"`);
    expect(html).toContain(t.memoryClear);
  });
});

describe('Practice screens', () => {
  const common = { token: 't', targetAccent: 'US' as const, accountButton: null };
  const scene = (slug: string, isFreeTier: boolean): ScenarioItem =>
    ({
      slug,
      mode: 'IELTS',
      isFreeTier,
      cefrTarget: 'B2',
      titleJson: everywhere(slug),
      descriptionJson: everywhere('...'),
      missionTasks: '',
      goals: [],
      phrases: [],
    }) as unknown as ScenarioItem;

  it('offers the review when words are due, and only then', () => {
    const words = (dueCount: number) =>
      renderToStaticMarkup(
        createElement(WordsView, {
          ...common,
          uiLang: 'uz_latn',
          vocab: vocab(dueCount),
          startReview: null,
          onReviewStarted: nothing,
          onVocabUpdated: nothing,
          onQuotaUpdated: nothing,
          onProgressUpdated: nothing,
          onPractise: nothing,
          onTalk: nothing,
        }),
      );
    expect(words(1)).toContain(TRANSLATIONS.uz_latn.reviewTitle(1));
    expect(words(1)).toContain('review-call');
    expect(words(0)).not.toContain('review-call');
  });

  it('shows a card and, after the last one, what to do next', () => {
    const review = (cards: ComponentProps<typeof CardReview>['cards']) =>
      renderToStaticMarkup(
        createElement(CardReview, {
          t: TRANSLATIONS.uz_latn,
          revealLabel: 'Ko‘rish',
          cards,
          onGrade: async () => undefined,
          onClose: nothing,
          done: { title: 'Tamom', text: 'Endi gapiring', action: 'Suhbat', onAction: nothing },
        }),
      );
    const card = {
      id: 'm1',
      schedule: { easeFactor: 2.5, intervalDays: 1, lastUsedAt: null },
      front: 'I go yesterday',
      back: 'I went yesterday',
    };
    expect(review([card])).toContain('I go yesterday');
    expect(review([card])).not.toContain('I went yesterday'); // not even for screen readers
    expect(review([])).toContain('Tamom');
  });

  it('names sounds without repeating their symbol and opens the one asked for', () => {
    expect(soundName('/θ/ (jarangsiz th)')).toBe('Jarangsiz th');
    expect(soundName('/w/ va /v/ farqi')).toBe('/w/ va /v/ farqi');
    const html = renderToStaticMarkup(
      createElement(SoundsView, {
        ...common,
        uiLang: 'uz_latn',
        sentences: [],
        rules: [rule],
        stats: [],
        courses: [],
        quota,
        focusRuleId: 1,
        onQuotaUpdated: nothing,
        onProgressUpdated: nothing,
        onShare: nothing,
        onOpenWaitlist: nothing,
        onCourseProgress: nothing,
        onTalk: nothing,
      }),
    );
    expect(html).toContain('Til uchi tishlar orasida');
    expect(html).toContain(TRANSLATIONS.uz_latn.testsLeft(2));
  });

  it('locks Pro scenes for free learners only', () => {
    const scenes = (isPro: boolean, givenScenes: string[] = []) =>
      renderToStaticMarkup(
        createElement(ScenesView, {
          ...common,
          user: { ...user, isPro },
          uiLang: 'en',
          quota,
          startExam: null,
          onExamOpened: nothing,
          givenScenes,
          startScene: null,
          onSceneOpened: nothing,
          scenarios: [scene('free', true), scene('paid', false)],
          ownScenes: [],
          onOwnScenes: nothing,
          onQuotaUpdated: nothing,
          onProgressUpdated: nothing,
          onCallCounted: nothing,
          onPractiseSound: nothing,
          onOpenWaitlist: nothing,
        }),
      );
    expect(scenes(false).match(/Pro<\/span>/g)).toHaveLength(1);
    expect(scenes(true)).not.toMatch(/Pro<\/span>/);
    expect(scenes(false, ['paid'])).not.toMatch(/Pro<\/span>/); // a teacher gave it
  });

  it('gives every icon-only button a name', () => {
    const html = today('en');
    for (const [button, content] of html.matchAll(/<button[^>]*>(.*?)<\/button>/gs)) {
      const text = (content ?? '').replace(/<[^>]+>/g, '').trim();
      expect(text !== '' || button.includes('aria-label='), button).toBe(true);
    }
  });
});

describe('Feedback on a turn', () => {
  const score = (w: string, color: WordAssessment['color']): WordAssessment => ({
    word: w,
    score: color === 'green' ? 95 : 50,
    color,
    uz_rule_id: null,
    tip_localized: '',
  });
  const turn = {
    id: 't1',
    createdAt: '',
    heardText: 'I sink so',
    intendedEnglish: 'I think so',
    betterVariant: 'I believe so.',
    upgradeReasonUz: '',
    aiReply: 'Why?',
    turnStatus: 'continue_chat',
    retryTarget: '',
    intelligibilityPct: 78,
    cefr: 'B1',
    words: [score('think', 'red')],
    pinpointFixes: [{ word: 'think', wrong_part: 'th', how_to_fix_uz: 'Til uchi' }],
  } as unknown as ChatTurnItem;
  const render = (over: Partial<ChatTurnItem>) =>
    renderToStaticMarkup(
      createElement(Feedback, {
        turn: { ...turn, ...over },
        t: TRANSLATIONS.uz_latn,
        say: { say: async () => undefined, isSaying: () => false },
        onReplayFeedback: nothing,
        onPlayMine: nothing,
      } as unknown as ComponentProps<typeof Feedback>),
    );

  it('scores pronunciation of spoken turns but never of typed ones', () => {
    expect(render({})).toContain('78%');
    expect(render({ typed: true })).not.toContain('78%');
    expect(render({ typed: true })).toContain('I believe so.');
  });

  it('says so when a voice was not rated, instead of showing a score', () => {
    const t = TRANSLATIONS.uz_latn;
    const unheard = render({ intelligibilityPct: null });
    expect(unheard).toContain(t.notRated);
    expect(unheard).not.toMatch(/\d%/);
    expect(unheard).not.toContain('Til uchi');
    expect(unheard).toContain('I believe so.');
    expect(render({ typed: true, intelligibilityPct: null })).not.toContain(t.notRated);
    expect(render({})).not.toContain(t.notRated);
  });

  it('puts each score on its own word even when the AI skipped some', () => {
    const marked = markWords('I think, that I think so', [
      score('think', 'red'),
      score('think', 'green'),
      score('missing', 'red'),
    ]);
    expect(marked.map((m) => m.assessment?.color ?? null)).toEqual([
      null,
      'red',
      null,
      null,
      'green',
      null,
    ]);
    expect(markWords('', [])).toEqual([]);
  });
});

describe('Voice pattern', () => {
  it('stays inside the cloth in every state and opens with the voice', () => {
    for (const mode of ['idle', 'live', 'busy', 'play'] as WaveMode[]) {
      for (let time = 0; time < 4000; time += 170) {
        for (const distance of [0, 7, 40]) {
          const opening = threadOpening(mode, distance, time, [0.2, 1]);
          expect(opening).toBeGreaterThanOrEqual(0);
          expect(opening).toBeLessThanOrEqual(1);
        }
      }
    }
    expect(threadOpening('live', 0, 0, [0.9])).toBeGreaterThan(threadOpening('live', 0, 0, [0]));
  });
});

describe('Silk and motion', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('moves with the microphone only while it is on, and rests when nothing is said', () => {
    for (let time = 0; time < 3000; time += 90) {
      for (const mode of ['idle', 'live', 'busy', 'play'] as WaveMode[]) {
        const voice = voiceFor(mode, 0.9, time);
        expect(voice).toBeGreaterThanOrEqual(0);
        expect(voice).toBeLessThanOrEqual(1);
      }
      expect(voiceFor('idle', 0.9, time)).toBe(0);
    }
    expect(voiceFor('live', 0.6, 0)).toBeGreaterThan(voiceFor('live', 0.2, 0));
  });

  const browser = (reduced: boolean, startViewTransition?: (run: () => void) => unknown) => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: reduced }) });
    vi.stubGlobal('document', { hidden: false, startViewTransition });
  };

  it('changes the screen in browsers without view transitions and for those who avoid motion', () => {
    const start = vi.fn();
    for (const [reduced, transition] of [
      [false, undefined],
      [true, start],
    ] as const) {
      browser(reduced, transition);
      const change = vi.fn();
      moveTo(change);
      expect(change).toHaveBeenCalledOnce();
    }
    expect(start).not.toHaveBeenCalled();
  });

  it('survives a transition that a newer one replaced', async () => {
    browser(false, (run) => {
      run();
      return { ready: Promise.reject(new Error('AbortError')) };
    });
    const change = vi.fn();
    moveTo(change);
    await new Promise((r) => setTimeout(r, 0)); // an unhandled rejection would fail the run
    expect(change).toHaveBeenCalledOnce();
  });

  it('does not make a grade wait for a card that cannot fly', async () => {
    browser(true);
    await expect(throwCard({ animate: vi.fn() } as never, 'left').gone).resolves.toBeUndefined();
    await expect(throwCard(null, 'up').gone).resolves.toBeUndefined();
  });

  it('shows a preloaded screen at once and can retry a failed download', async () => {
    let online = false;
    const load = vi.fn(async () => {
      if (!online) throw new Error('offline');
      return ({ name }: { name: string }) => createElement('b', null, name);
    });
    const Screen = split(load);
    await expect(Screen.preload()).rejects.toThrow('offline');
    online = true;
    await Screen.preload();
    await Screen.preload();
    expect(load).toHaveBeenCalledTimes(2);
    expect(
      renderToStaticMarkup(createElement(Suspense, null, createElement(Screen, { name: 'Talk' }))),
    ).toContain('<b>Talk</b>');
  });
});
