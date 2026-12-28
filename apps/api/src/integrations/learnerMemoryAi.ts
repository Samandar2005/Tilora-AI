import { mergeEvents, weekdayOf, type FoundEvent } from '../domain/learnerEvents.js';
import { withoutForgotten } from '../domain/learnerFacts.js';
import { UZBEK_L1_RULES, type UiLang } from '../domain/phonetics.js';
import {
  createAnonymousSessionUuid,
  registerPiiIdentity,
  removePiiTokens,
  runWithPiiVault,
  sanitizeTextForFreeAi,
} from '../security/piiFilter.js';
import type {
  ChatThreadRecord,
  TiloraStore,
  UserMemoryProfileRecord,
} from '../store/tiloraStore.js';
import { parseJsonClean } from './jsonExtractor.js';
import { getTashkentDateKey } from '../services/quotaGuard.js';
import { generateWithFallback } from './zeroBudgetRouter.js';

const UI_LANG_LABELS: Record<UiLang, string> = {
  uz_latn: 'Northern Uzbek (Latin script)',
  uz_cyrl: 'Uzbek (Cyrillic script)',
  ru: 'Russian',
  en: 'English',
};

const activeMemoryJobs = new Map<string, Promise<UserMemoryProfileRecord | null>>();

function mergeUniqueStrings(lists: Array<string[] | undefined>, maxItems: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    if (!list) continue;
    for (const raw of list) {
      const cleaned = raw.trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(cleaned);
      if (out.length >= maxItems) return out;
    }
  }
  return out;
}

/** Cleans every string of a profile: names become "learner", contact details are dropped. */
function withoutPii<T>(value: T): T {
  if (typeof value === 'string') {
    return removePiiTokens(sanitizeTextForFreeAi(value).sanitizedText, 'learner') as T;
  }
  if (Array.isArray(value)) return value.map(withoutPii) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withoutPii(v)])) as T;
  }
  return value;
}

const MAX_LINES_PER_THREAD = 8;
const MAX_LINES_TOTAL = 18;

const withWeekday = (date: string) => `${date} (${weekdayOf(date)})`;

/** Events as the AI wrote them; anything of another shape is left out. */
const toFoundEvents = (raw: unknown): FoundEvent[] =>
  (Array.isArray(raw) ? raw : []).flatMap((item: Record<string, unknown> | null) =>
    typeof item?.what === 'string' && typeof item.date === 'string'
      ? [{ what: item.what, date: item.date.slice(0, 10), told: item.already_told === true }]
      : [],
  );

/** What the learner said in a thread, oldest first. Roleplay turns also store the partner's lines. */
function learnerLines(thread: ChatThreadRecord) {
  if (thread.kind === 'roleplay') {
    return thread.historyJson
      .filter((item) => item.role === 'user')
      .map((item) => ({ text: item.text, inRolePlay: true }));
  }
  return thread.turnsJson.map((turn) => ({
    text: turn.intendedEnglish || turn.heardText,
    saidOn: withWeekday(getTashkentDateKey(new Date(turn.createdAt))),
    cefr: turn.cefr,
    score: turn.intelligibilityPct,
    fixes: (turn.pinpointFixes ?? []).map((f) => `${f.word} (${f.wrong_part})`).slice(0, 2),
  }));
}

/**
 * Dedicated Learner Analysis & Long-Term Memory AI.
 * Synthesizes cross-app signals (saved chats, CEFR progress, Top-12 phoneme stats,
 * and active vocabulary reuse) while strictly stripping PII before calling external LLMs.
 * The profile itself is stored without names or contact details.
 */
export function analyzeAndUpdateLearnerMemory(
  store: TiloraStore,
  userId: string,
  options: {
    generateFn?: typeof generateWithFallback;
  } = {},
): Promise<UserMemoryProfileRecord | null> {
  return runWithPiiVault(() => runMemoryAnalysis(store, userId, options));
}

async function runMemoryAnalysis(
  store: TiloraStore,
  userId: string,
  options: { generateFn?: typeof generateWithFallback },
): Promise<UserMemoryProfileRecord | null> {
  const user = await store.getUserById(userId);
  if (!user) return null;
  registerPiiIdentity(user);

  const [allThreads, phonemeStats, vocabWords, existing] = await Promise.all([
    store.listChatThreads(userId, undefined, 25),
    store.listPhonemeStats(userId),
    store.listVocabWords(userId),
    store.getLearnerMemoryProfile(userId),
  ]);

  // The companion speaks Uzbek and remembers by itself: nothing there shows how somebody speaks English
  const threads = allThreads.filter((thread) => thread.kind !== 'mate').slice(0, 15);

  const sessionUuid = createAnonymousSessionUuid();

  const totalTurns = threads.reduce((sum, t) => sum + t.turnsJson.length, 0) + user.sessionsCount;

  // Threads arrive newest first, so the cap keeps the latest conversations
  const sanitizedUtterances = threads
    .flatMap((t) =>
      learnerLines(t)
        .filter((line) => line.text.trim())
        .slice(-MAX_LINES_PER_THREAD)
        .map(({ text, ...rating }) => ({
          topic: sanitizeTextForFreeAi(t.customContext || t.contextPreset, sessionUuid)
            .sanitizedText,
          userSaid: sanitizeTextForFreeAi(text, sessionUuid).sanitizedText,
          ...rating,
        })),
    )
    .slice(0, MAX_LINES_TOTAL);

  const weakStats = phonemeStats
    .filter((s) => s.attempts > 0 && s.avgScore < 80)
    .sort((a, b) => a.avgScore - b.avgScore)
    .slice(0, 4);
  const weakPhonemes = weakStats.map((s) => {
    const rule = UZBEK_L1_RULES.find((r) => r.id === s.ruleId);
    return rule ? `${rule.code} (${Math.round(s.avgScore)}%)` : `Rule#${s.ruleId}`;
  });
  // The learner reads these lists in the profile, so they get names instead of rule codes
  const weakSounds = weakStats.flatMap((s) => {
    const rule = UZBEK_L1_RULES.find((r) => r.id === s.ruleId);
    return rule ? [`${rule.title[user.uiLang]}: ${Math.round(s.avgScore)}%`] : [];
  });

  const strongPhonemes = phonemeStats
    .filter((s) => s.attempts > 0 && s.avgScore >= 82)
    .sort((a, b) => b.avgScore - a.avgScore)
    .slice(0, 3)
    .map((s) => {
      const rule = UZBEK_L1_RULES.find((r) => r.id === s.ruleId);
      return rule ? `${rule.code} (${Math.round(s.avgScore)}%)` : `Rule#${s.ruleId}`;
    });

  const recentVocab = vocabWords
    .slice(0, 12)
    .map((w) => `${w.word} (${w.status}, chat:${w.usageCountInChat})`);

  const heuristicStrengths =
    strongPhonemes.length > 0
      ? strongPhonemes.map((p) => `Aniq talaffuz: ${p}`)
      : user.avgIntelligibility >= 80
        ? [`Yuqori nutq tushunarliligi (${Math.round(user.avgIntelligibility)}%)`]
        : ['Suhbatlarda faol qatnashmoqda'];

  const heuristicWeaknesses =
    weakSounds.length > 0 ? weakSounds : [VOCAB_ADVICE[user.uiLang].general];

  const heuristicInterests = mergeUniqueStrings(
    [
      threads.map((t) => t.customContext || t.contextPreset).filter((x) => x && x !== 'daily_life'),
      [user.learningGoal],
      existing?.recurringInterests,
    ],
    6,
  );

  const forgotten = existing?.forgotten ?? [];
  const today = getTashkentDateKey();
  const genFn = options.generateFn ?? generateWithFallback;
  const prompt = `You are Tilora's dedicated Long-Term Learner Profiler AI (NO PII allowed).
Analyze this anonymous English learner profile across all chats, phonemes, and vocabulary to help future AI partners remember who they are, their interests, strengths, and focus areas.
Learner stats: CEFR ${user.cefrLevel} (${user.cefrScore}/100), Goal: ${user.learningGoal}, Accent: ${user.targetAccent}, Sessions: ${user.sessionsCount}, Avg Clarity: ${Math.round(user.avgIntelligibility)}%.
Previous memory facts: ${JSON.stringify(existing?.knownFacts ?? [])}
Today: ${withWeekday(today)}. Known events: ${JSON.stringify((existing?.events ?? []).map(({ what, date }) => ({ what, date })))}
Previous summary: ${existing?.personaSummary || 'none'}${
    forgotten.length > 0
      ? `\nThe learner said these are wrong or private. Never write or hint at them again: ${JSON.stringify(forgotten.map((fact) => sanitizeTextForFreeAi(fact, sessionUuid).sanitizedText))}`
      : ''
  }
Weak phonemes: ${weakPhonemes.join(', ') || 'none yet'}
Strong phonemes: ${strongPhonemes.join(', ') || 'none yet'}
Active vocabulary: ${recentVocab.join(', ') || 'none yet'}
Recent anonymized spoken turns: ${JSON.stringify(sanitizedUtterances)}

EVENTS: up to 5 things with a day in the learner's own life that a friend would ask about (exam, interview, trip, wedding, match, first day at work). Work the date out from saidOn: "tomorrow" is the day after it. Leave out anything without a clear day and everything from lines marked inRolePlay. "already_told" is true when the learner has said how it went. Repeat a known event only if its date or already_told has changed.

Output ONLY valid JSON:
{
  "persona_summary": "1-2 concise sentences describing learner background, work/study/interests mentioned in chats (NO names/emails/phones)",
  "known_facts": ["up to 8 durable facts remembered from past chats (work, tools, goals, habits); what has a date belongs to events"],
  "events": [{"what": "2-6 English words as they follow 'your', e.g. job interview at a bank", "date": "YYYY-MM-DD", "already_told": false}],
  "strengths": ["up to 4 English speaking strengths"],
  "weaknesses": ["up to 4 exact pronunciation/grammar/vocabulary focus points"],
  "recurring_interests": ["up to 5 conversation topics or domains"],
  "recommended_focus": ["up to 4 actionable next vocabulary or speaking recommendations"],
  "coach_directive": "2 crisp instructions for the next AI partner on how to personalize dialogue smoothly and reuse learned vocabulary",
  "summary_localized": "2 concise encouraging sentences summarizing their progress and next focus in ${UI_LANG_LABELS[user.uiLang]}"
}`;

  let aiData: Partial<{
    persona_summary: string;
    known_facts: string[];
    events: unknown;
    strengths: string[];
    weaknesses: string[];
    recurring_interests: string[];
    recommended_focus: string[];
    coach_directive: string;
    summary_localized: string;
  }> = {};

  if (sanitizedUtterances.length > 0 || recentVocab.length > 0) {
    try {
      const llmRes = await genFn(prompt, 'long_context_analysis', {
        jsonMode: true,
        timeoutMs: 12_000,
        sessionUuid,
        preferTier: 'free_only',
      });
      aiData = parseJsonClean(llmRes.data) as typeof aiData;
    } catch {
      // Heuristic enrichment fallback keeps memory intact even on 429
    }
  }

  const knownFacts = mergeUniqueStrings(
    [
      withoutForgotten(aiData.known_facts ?? [], forgotten),
      existing?.knownFacts,
      sanitizedUtterances
        .slice(0, 3)
        .map((u) => u.topic)
        .filter((topic) => /\s/.test(topic)) // typed by the learner; presets are ids like "daily_life"
        .filter((topic) => withoutForgotten([topic], forgotten).length > 0),
    ],
    10,
  );

  const personaSummary =
    aiData.persona_summary?.trim() ||
    existing?.personaSummary ||
    `CEFR ${user.cefrLevel} o‘rganuvchi, asosiy maqsad: ${user.learningGoal} (${user.targetAccent} aksenti).`;

  const coachDirective =
    aiData.coach_directive?.trim() ||
    existing?.coachDirective ||
    `Adapt to ${user.cefrLevel} (${user.learningGoal}), remember previous topics seamlessly, and encourage newly studied vocabulary naturally.`;

  const fallbackSummaryUz: Record<UiLang, string> = {
    uz_latn: `Sizning joriy darajangiz ${user.cefrLevel} (${user.cefrScore}/100), maqsadingiz ${user.learningGoal}. Keyingi suhbatlarda o‘rgangan so‘zlaringiz va eslab qolingan mavzular asosida davom etamiz.`,
    uz_cyrl: `Сизнинг жорий даражангиз ${user.cefrLevel} (${user.cefrScore}/100), мақсадингиз ${user.learningGoal}. Кейинги суҳбатларда ўрганган сўзларингиз асосида давом этамиз.`,
    ru: `Ваш текущий уровень ${user.cefrLevel} (${user.cefrScore}/100), цель ${user.learningGoal}. В следующих диалогах AI учитывает запомненные факты и активную лексику.`,
    en: `Your live CEFR level is ${user.cefrLevel} (${user.cefrScore}/100) targeting ${user.learningGoal}. Future chats build automatically on your remembered interests and new words.`,
  };

  // Covers the AI answer, chat topics typed by the learner, and facts saved before this filter
  const profile = withoutPii({
    personaSummary,
    knownFacts,
    strengths: mergeUniqueStrings([aiData.strengths, heuristicStrengths], 5),
    weaknesses: mergeUniqueStrings([aiData.weaknesses, heuristicWeaknesses], 5),
    recurringInterests: mergeUniqueStrings([aiData.recurring_interests, heuristicInterests], 6),
    recommendedFocus: mergeUniqueStrings(
      [
        aiData.recommended_focus,
        vocabWords
          .filter((w) => w.usageCountInChat < w.targetUseCount)
          .slice(0, 3)
          .map((w) => VOCAB_ADVICE[user.uiLang].word(w.word)),
        weakSounds,
      ],
      5,
    ),
    coachDirective,
    summaryLocalized: aiData.summary_localized?.trim() || fallbackSummaryUz[user.uiLang],
  });

  // The learner may have deleted something, or talked about an event, while the AI was thinking
  const latest = await store.getLearnerMemoryProfile(userId);
  const nowForgotten = latest?.forgotten ?? forgotten;
  return store.upsertLearnerMemoryProfile({
    userId,
    ...profile,
    knownFacts: withoutForgotten(profile.knownFacts, nowForgotten),
    events: mergeEvents({
      known: latest?.events ?? [],
      found: withoutPii(toFoundEvents(aiData.events)),
      lines: sanitizedUtterances.filter((it) => !('inRolePlay' in it)).map((it) => it.userSaid),
      forgotten: nowForgotten,
      today,
    }),
    analyzedTurnsCount: totalTurns,
    lastAnalyzedAt: new Date().toISOString(),
  });
}

const VOCAB_ADVICE: Record<UiLang, { general: string; word: (word: string) => string }> = {
  uz_latn: {
    general: 'Yangi so‘zlarni suhbatda ko‘proq ishlatish',
    word: (word) => `Suhbatda “${word}” so‘zini ishlatish`,
  },
  uz_cyrl: {
    general: 'Янги сўзларни суҳбатда кўпроқ ишлатиш',
    word: (word) => `Суҳбатда “${word}” сўзини ишлатиш`,
  },
  ru: {
    general: 'Чаще использовать новые слова в разговоре',
    word: (word) => `Использовать в разговоре слово «${word}»`,
  },
  en: {
    general: 'Use new words in conversation more often',
    word: (word) => `Use “${word}” in a conversation`,
  },
};

const BACKGROUND_ANALYSIS_INTERVAL_MS = 5 * 60_000;
/** Learners who said something since their last analysis, which was too recent to repeat it. */
const waiting = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Triggers non-blocking background memory synthesis with per-user deduplication
 * so voice/chat latency stays zero-overhead. Runs at most once per interval for each learner:
 * every turn and vocabulary click asks for a refresh, and each run costs one AI call. What is said
 * within the interval is looked at when it is over, or the end of a talk would never be remembered.
 */
export function triggerBackgroundMemoryAnalysis(
  store: TiloraStore,
  userId: string,
  options: { generateFn?: typeof generateWithFallback } = {},
): void {
  if (activeMemoryJobs.has(userId)) return;
  const job = store
    .getLearnerMemoryProfile(userId)
    .then((existing) => {
      const lastRunMs = existing?.lastAnalyzedAt ? Date.parse(existing.lastAnalyzedAt) : 0;
      const tooSoonMs = lastRunMs + BACKGROUND_ANALYSIS_INTERVAL_MS - Date.now();
      if (tooSoonMs > 0) {
        if (!waiting.has(userId)) {
          const timer = setTimeout(() => {
            waiting.delete(userId);
            triggerBackgroundMemoryAnalysis(store, userId, options);
          }, tooSoonMs);
          timer.unref();
          waiting.set(userId, timer);
        }
        return existing;
      }
      return analyzeAndUpdateLearnerMemory(store, userId, options);
    })
    .catch(() => null)
    .finally(() => {
      activeMemoryJobs.delete(userId);
    });
  activeMemoryJobs.set(userId, job);
}
