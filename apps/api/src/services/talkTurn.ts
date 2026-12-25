import { env } from '../config/env.js';
import type { UserProgressSnapshot } from '../domain/cefrProgress.js';
import { ruleOf } from '../domain/grammarRules.js';
import { isOwnLanguageSample } from '../domain/learnerText.js';
import { levelBelow } from '../domain/levelGuide.js';
import { realMistakes } from '../domain/mistakes.js';
import { partnerOf, withoutIntroduction } from '../domain/partners.js';
import type { AccentTarget, UiLang } from '../domain/phonetics.js';
import { ruleToPractise } from '../domain/rulePractice.js';
import { chooseMistake, hintFor } from '../domain/selfCorrection.js';
import { recallTalk, RECENT_TALK_LINES } from '../domain/talkMemory.js';
import type { LiveCoachTurnMessage } from '../domain/uzbekAccentCalibration.js';
import type { DualVoiceTurnResult, LiveVoiceAnalysis } from '../integrations/liveVoiceCoach.js';
import { NoSpeechError } from '../integrations/sttRouter.js';
import { replyAsPartner, type PartnerReply } from '../integrations/talkPartner.js';
import { httpError, type RouteKit } from '../routes/routeKit.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import type { ChatThreadRecord, UserRecord } from '../store/tiloraStore.js';
import { saveOptInTrainingSample } from '../training/datasetCollector.js';
import { applyUserTurnProgression } from './accountService.js';
import { creditRule, noteMistakes, readNotebook } from './mistakeNotebook.js';
import type { DailyQuotaState } from './quotaGuard.js';
import { choosePartner, memoryForTalk } from './talkOpening.js';
import { completeTurn, openTurn, splitContext } from './talkThread.js';

/** This many lines not understood, out of the last few, and the partner speaks more simply. */
const LOST_AFTER = 2;
const LATELY = 5;

/** One message of the learner, spoken or typed, as the clients send it. */
export interface TurnRequest {
  audio: Buffer | null;
  mimeType: string;
  textInput: string;
  expectedText: string;
  threadId: string;
  /** Who a new talk is with; empty for the one the learner had last. */
  partner: string;
  context: string;
  repairTarget: string;
  history: LiveCoachTurnMessage[];
  claimedSec: number;
  targetAccent: AccentTarget;
  uiLang: UiLang;
  optInDataset: boolean;
  skipTts: boolean;
}

export interface ThreadInfo {
  id: string;
  title: string;
  partner: string;
  turnsCount: number;
  updatedAt: string;
}

/** What happens during a turn, in this order. */
export type TalkEvent =
  | { type: 'heard'; text: string }
  | {
      type: 'reply';
      turnId: string;
      text: string;
      ideas: PartnerReply['ideas'];
      thread: ThreadInfo;
      quota: DailyQuotaState;
      latencyMs: number;
    }
  | {
      type: 'analysis';
      turnId: string;
      /** `null` when it could not be made; the talk goes on without it. */
      analysis: LiveVoiceAnalysis | null;
      userProgress: UserProgressSnapshot | null;
      usedLearnedWords: Array<{ id: string; word: string; usageCountInChat: number }>;
      /** A rule that used to go wrong and was right this time, in the learner's language. */
      practisedRule: string | null;
    };

export const threadInfo = (thread: ChatThreadRecord): ThreadInfo => ({
  id: thread.id,
  title: thread.title,
  partner: partnerOf(thread.partner).id,
  turnsCount: thread.turnsJson.length,
  updatedAt: thread.updatedAt,
});

/** One message of a talk, from any client: the web app, the mobile app or the Telegram bot. */
export function createTalk(kit: RouteKit) {
  const { store } = kit;

  /** Finds the conversation a message belongs to and charges for it. */
  const prepare = async (user: UserRecord, turn: TurnRequest) => {
    const { audio } = turn;
    try {
      const thread = turn.threadId ? await store.getChatThread(user.id, turn.threadId) : null;
      let earlier: string[] = [];
      let history = turn.history.slice(-RECENT_TALK_LINES);
      let { context } = turn;
      if (thread) {
        // The saved talk is complete, while a client may send only its last lines
        ({ history, earlier } = recallTalk(thread));
        context ||= thread.customContext
          ? `${thread.contextPreset}: ${thread.customContext}`
          : thread.contextPreset;
      }
      // Typed turns stay outside the voice-seconds budget but still cost AI calls
      const seconds = audio ? await kit.measureTurnAudio(audio, turn.mimeType, turn.claimedSec) : 0;
      const quota: DailyQuotaState = audio
        ? await kit.quotaGuard.consumeVoiceSeconds(user.id, user.isPro, seconds)
        : await kit.quotaGuard.consume(user.id, user.isPro, 'textTurnsUsed');
      const charge = {
        quota,
        metric: audio ? ('voiceSecUsed' as const) : ('textTurnsUsed' as const),
        amount: audio ? seconds : 1,
      };
      const personal = await kit.loadPersonalization(user.id);
      // Whoever began a talk also goes on with it
      const partner = thread
        ? partnerOf(thread.partner)
        : await choosePartner(store, user, turn.partner);
      return {
        user,
        turn,
        thread,
        partner,
        // Both the partner and the analysis read it, and they share one list of hidden names
        history: history.map((line) =>
          line.role === 'ai' ? { ...line, text: withoutIntroduction(line.text, partner) } : line,
        ),
        earlier,
        context,
        seconds,
        charge,
        personal,
        sessionUuid: createAnonymousSessionUuid(),
        memoryForPrompt: memoryForTalk(personal.memory),
      };
    } catch (err) {
      audio?.fill(0);
      throw err;
    }
  };
  type Prepared = Awaited<ReturnType<typeof prepare>>;

  const analyse = (
    p: Prepared,
    over: Partial<Parameters<RouteKit['coach']>[0]> = {},
  ): Promise<DualVoiceTurnResult> =>
    kit.coach({
      ...(p.turn.audio
        ? { audioBuffer: p.turn.audio, mimeType: p.turn.mimeType }
        : { textInput: p.turn.textInput }),
      expectedText: p.turn.expectedText || undefined,
      conversationContext: p.context || undefined,
      repairTarget: p.turn.repairTarget || undefined,
      history: p.history,
      earlier: p.earlier,
      cefrLevel: p.user.cefrLevel,
      learnerMemory: p.memoryForPrompt,
      targetVocab: p.personal.targetVocab.map((w) => ({
        word: w.word,
        meaningLocalized: w.meaningLocalized,
      })),
      targetAccent: p.turn.targetAccent,
      uiLang: p.turn.uiLang,
      practised: ruleOf(p.thread?.turnsJson.at(-1)?.practises)?.en,
      skipTts: p.turn.skipTts,
      sessionUuid: p.sessionUuid,
      llmFallbackFn: kit.generate,
      ...over,
    });

  /** Keeps a clip for training when the learner agreed. Must run before the clip is wiped. */
  const keepForTraining = async (p: Prepared, { analysis }: DualVoiceTurnResult) => {
    // Without a rating there is nothing to learn from the clip
    if (!p.turn.optInDataset || !p.turn.audio || analysis.intelligibility_pct === null) return;
    const ruleIds = analysis.words
      .filter((w) => w.score < 80) // well said words carry their sound's rule too
      .map((w) => w.uz_rule_id)
      .filter((id): id is number => typeof id === 'number' && id >= 1 && id <= 12);
    await saveOptInTrainingSample({
      baseDir: env.TRAINING_DATA_DIR,
      sessionUuid: p.sessionUuid,
      audioBuffer: p.turn.audio,
      expectedText: p.turn.expectedText,
      heardTranscript: analysis.heard_transcript,
      intendedEnglish: analysis.intended_english,
      uzRuleIds: [...new Set(ruleIds)],
      intelligibilityPct: analysis.intelligibility_pct,
      spokenFeedbackUz: analysis.spoken_feedback_localized,
      nativeDemoPhrase: analysis.native_demo_phrase,
      targetAccent: p.turn.targetAccent,
      uiLang: p.turn.uiLang,
      region: p.user.region ?? undefined,
      cefrLevel: p.user.cefrLevel,
    });
  };

  /** Everything a finished analysis changes: sounds, words, mistakes, level and streak. */
  const recordTurn = async (p: Prepared, result: DualVoiceTurnResult) => {
    const { analysis } = result;
    const hasAudio = p.turn.audio !== null;
    const userId = p.user.id;
    // Typed text has no pronunciation to score
    if (hasAudio) {
      await kit.recordSounds(
        userId,
        analysis.words.flatMap((w) =>
          w.uz_rule_id ? [{ ruleId: w.uz_rule_id, score: w.score }] : [],
        ),
      );
    }

    // Drill sentences and phrases the app suggested are not the learner's own language
    const said = hasAudio ? analysis.heard_transcript : p.turn.textInput;
    const last = p.thread?.turnsJson.at(-1);
    const isOwnLanguage =
      !p.turn.expectedText &&
      isOwnLanguageSample(said, [
        p.turn.repairTarget,
        last?.betterVariant,
        last?.nativeDemoPhrase,
        ...(last?.alternativeVariants ?? []).map((v) => v.english),
        ...(last?.nextReplyIdeas ?? []).map((idea) => idea.english),
        ...(last?.givenPhrases ?? []),
      ]);
    // Only what the learner really said is a mistake, and only in their own sentences
    const found = isOwnLanguage ? realMistakes(analysis.mistakes, said, 2) : [];
    // One is enough to think about; the other one waits in the notebook
    const notebook = found.length > 0 || last?.practises ? await readNotebook(store, userId) : [];
    const chosen = chooseMistake(found, notebook);
    analysis.mistakes = chosen ? [{ ...chosen, hint: hintFor(chosen, p.turn.uiLang) }] : [];
    await noteMistakes(store, userId, found, 'talk');
    if (chosen && analysis.turn_status === 'needs_repair') {
      // The phrase to repeat would be the answer the learner is about to find
      Object.assign(analysis, { turn_status: 'continue_chat', retry_target: '' });
    }
    const practised = ruleOf(last?.practises);
    const isRight =
      practised !== undefined &&
      isOwnLanguage &&
      analysis.practised === 'right' &&
      !found.some((mistake) => mistake.rule === practised.id);
    if (isRight) await creditRule(store, userId, practised.id);

    await store.createConversationSession({
      userId,
      mode: 'FREE_TALK',
      scenarioSlug: 'live-dual-voice-coach',
      llmProvider: result.providers.analyzer,
      accentProvider: `${result.providers.feedbackTts}+${result.providers.englishDemoTts}`,
      activeSpeechSec: p.seconds,
      overallScore: analysis.intelligibility_pct,
      examBandScore: analysis.estimated_cefr,
      feedbackJson: analysis,
    });
    const usedWords = await kit.recordVocabUsage(
      userId,
      `${analysis.heard_transcript} ${analysis.intended_english}`,
      p.personal.allWords,
    );
    const userProgress = await applyUserTurnProgression(store, userId, {
      estimatedCefr: (isOwnLanguage && analysis.estimated_cefr) || undefined,
      intelligibilityPct: (hasAudio ? analysis.intelligibility_pct : null) ?? undefined,
      activeSpeechSec: p.seconds,
      turnStatus: analysis.turn_status,
      vocabBonusCount: usedWords.length,
    });
    return {
      userProgress,
      practisedRule: isRight ? practised.name[p.turn.uiLang] : null,
      usedLearnedWords: usedWords.map((w) => ({
        id: w.id,
        word: w.word,
        usageCountInChat: w.usageCountInChat,
      })),
    };
  };

  /**
   * Runs a turn and tells what happens as soon as it is known: what was heard, the partner's answer,
   * and later the corrections. The partner does not wait for the analysis. Wipes the clip.
   */
  const run = async (p: Prepared, tell: (event: TalkEvent) => void): Promise<void> => {
    try {
      const start = performance.now();
      const { audio } = p.turn;
      const notebook = readNotebook(store, p.user.id).catch(() => []);
      let practises: string | undefined;
      const spoken = audio
        ? kit
            .transcribe({
              audioBuffer: audio,
              mimeType: p.turn.mimeType,
              sessionUuid: p.sessionUuid,
            })
            .then((stt) => stt.transcript.trim())
        : Promise.resolve(p.turn.textInput);
      const analysis = analyse(p, {
        analysisOnly: true,
        skipTts: true,
        // When the analyser cannot hear the clip itself, the words are on their way already
        transcribeFallbackFn: async () => ({
          provider: 'groq-whisper',
          transcript: await spoken,
          latencyMs: 0,
          sessionUuid: p.sessionUuid,
        }),
      }).then(
        (result) => ({ result }),
        (error: unknown) => ({ error }),
      );

      const { heard, answer } = await kit.refundOnFailure(p.user.id, p.charge, async () => {
        const words = await spoken.catch(async (err: unknown) => {
          const done = await analysis; // it listens with another service
          if ('result' in done) return done.result.analysis.heard_transcript;
          throw err;
        });
        if (!words) throw new NoSpeechError();
        tell({ type: 'heard', text: words });
        const turns = p.thread?.turnsJson ?? [];
        // Somebody who keeps asking what was meant is spoken to more simply
        const practice = ruleToPractise({ turns, notebook: await notebook });
        const isLost = turns.slice(-LATELY).filter((turn) => turn.simpler).length >= LOST_AFTER;
        const answered = await replyAsPartner({
          partner: p.partner,
          heard: words,
          context: p.context || 'daily_life',
          history: p.history,
          earlier: p.earlier,
          cefrLevel: isLost ? levelBelow(p.user.cefrLevel) : p.user.cefrLevel,
          saidSimpler: turns.at(-1)?.simpler?.text,
          practice,
          targetAccent: p.turn.targetAccent,
          uiLang: p.turn.uiLang,
          memory: p.memoryForPrompt,
          targetWords: p.personal.targetVocab.map((w) => w.word),
          repairTarget: p.turn.repairTarget,
          sessionUuid: p.sessionUuid,
          generate: kit.generate,
        }).then(
          (reply) => {
            practises = practice?.rule.id;
            return reply;
          },
          async () => {
            // The slower way gives both at once
            const { preset, own } = splitContext(p.context);
            const { name, manner } = p.partner;
            const { analysis: full, providers } = await analyse(p, {
              skipTts: true,
              conversationContext: `${preset}: ${own ? `${own}. ` : ''}In the talk you are ${name}, ${manner}`,
            });
            if (!full.ai_partner_reply) throw httpError(503, 'Suhbatdosh hozir javob bera olmadi.');
            return {
              reply: full.ai_partner_reply,
              ideas: full.next_reply_ideas,
              provider: providers.analyzer,
            };
          },
        );
        return { heard: words, answer: answered };
      });

      const { thread, turnId } = await openTurn(store, {
        userId: p.user.id,
        threadId: p.thread?.id,
        context: p.context || 'daily_life',
        partner: p.partner.id,
        targetAccent: p.turn.targetAccent,
        heard,
        answer,
        practises,
        typed: !audio,
      });
      tell({
        type: 'reply',
        turnId,
        text: answer.reply,
        ideas: answer.ideas,
        thread: threadInfo(thread),
        quota: p.charge.quota,
        latencyMs: Math.round(performance.now() - start),
      });

      const done = await analysis;
      if ('error' in done) {
        console.warn(
          '[Talk] Tahlil olinmadi:',
          done.error instanceof Error ? done.error.message : done.error,
        );
        // The learner did speak today, even if nobody could look at the language
        const userProgress = await applyUserTurnProgression(store, p.user.id, {
          activeSpeechSec: p.seconds,
        });
        tell({
          type: 'analysis',
          turnId,
          analysis: null,
          userProgress,
          usedLearnedWords: [],
          practisedRule: null,
        });
        return;
      }
      await keepForTraining(p, done.result);
      const recorded = await recordTurn(p, done.result);
      await completeTurn(store, {
        userId: p.user.id,
        threadId: thread.id,
        turnId,
        analysis: done.result.analysis,
        latencyMs: Math.round(performance.now() - start),
      });
      tell({ type: 'analysis', turnId, analysis: done.result.analysis, ...recorded });
    } finally {
      p.turn.audio?.fill(0);
    }
  };

  return { prepare, analyse, keepForTraining, recordTurn, run };
}

export type Talk = ReturnType<typeof createTalk>;
