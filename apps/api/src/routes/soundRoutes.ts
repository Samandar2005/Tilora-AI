import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isSilentWav, transcodeToWavInRam } from '../audio/ramTranscoder.js';
import { countWords, firstSeconds } from '../audio/speechRhythm.js';
import {
  COURSE_STEPS,
  getSoundCourse,
  isPassed,
  passedSteps,
  plainText,
  rateSound,
  trainedWords,
  withResult,
  type CourseBest,
  type CourseStep,
  type SoundCourse,
} from '../domain/soundCourse.js';
import { NoSpeechError } from '../integrations/sttRouter.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import { applyUserTurnProgression } from '../services/accountService.js';
import { creditHomework } from '../services/homework.js';
import type { TiloraStore } from '../store/tiloraStore.js';
import { httpError, readClip, type Charge, type RouteKit } from './routeKit.js';

const RuleParams = z.object({ ruleId: z.coerce.number().int() });
/** Longest recording of each step; Azure listens to 30 seconds at most. */
const MAX_SEC = { word: 20, sentence: 20, talk: 40 } as const;
const LISTENED_SEC = 28;
const MIN_ANSWER_WORDS = 4;

const SayFields = z.object({
  step: z.enum(['word', 'sentence', 'talk']),
  /** Which words, sentence or question of the course, by their place in it. */
  items: z
    .string()
    .regex(/^\d+(,\d+)*$/)
    .transform((list) => list.split(',').map(Number)),
});

const showProgress = (best: CourseBest) => ({ best, passed: passedSteps(best) });

/** Keeps the best result of a step. */
async function saveResult(
  store: TiloraStore,
  userId: string,
  ruleId: number,
  step: CourseStep,
  score: number,
) {
  const before = (await store.listSoundCourses(userId)).find((item) => item.ruleId === ruleId);
  const best = withResult(before?.best ?? {}, step, score);
  await store.saveSoundCourse(userId, ruleId, best);
  const progress = showProgress(best);
  const done = (progress.passed.length / COURSE_STEPS.length) * 100;
  if (done > 0) await creditHomework(store, userId, { kind: 'sound', ruleId, score: done });
  return progress;
}

/** The course of a sound: hearing it, telling it apart, then saying it in words, sentences and talk. */
export function registerSoundRoutes(app: FastifyInstance, kit: RouteKit): void {
  const { store } = kit;

  const courseOf = (params: unknown): SoundCourse => {
    const course = getSoundCourse(RuleParams.parse(params).ruleId);
    if (!course) throw httpError(404, 'Bunday tovush yo‘q.', 'SOUND_NOT_FOUND');
    return course;
  };

  app.get('/api/v1/sounds/:ruleId/course', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const course = courseOf(req.params);
    const saved = (await store.listSoundCourses(sub)).find((it) => it.ruleId === course.ruleId);
    return { course, progress: showProgress(saved?.best ?? {}) };
  });

  // Hearing and telling apart need no microphone and no AI: the app marks them itself
  app.post('/api/v1/sounds/:ruleId/steps', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const { ruleId } = courseOf(req.params);
    const { step, score } = z
      .object({ step: z.enum(['listen', 'tell']), score: z.number().min(0).max(100) })
      .parse(req.body ?? {});
    return { progress: await saveResult(store, sub, ruleId, step, score) };
  });

  /** One recording: some words, a sentence, or a free answer. Only the practised sound is rated. */
  app.post('/api/v1/sounds/:ruleId/say', async (req) => {
    const user = await kit.requireUser(req);
    const course = courseOf(req.params);
    const { ruleId } = course;
    const { audio, mimeType, fields } = await readClip(req);
    try {
      const { step, items } = SayFields.parse(fields);
      const list = { word: course.words, sentence: course.sentences, talk: course.questions }[step];
      const asked = items.map((item) => list[item]);
      if (asked.length > 10 || asked.some((text) => text === undefined)) {
        throw httpError(400, 'Bunday mashq yo‘q.', 'UNKNOWN_TASK');
      }
      if (isSilentWav(audio)) throw new NoSpeechError();
      const seconds = await kit.measureTurnAudio(audio, mimeType, 0);
      if (seconds > MAX_SEC[step]) {
        throw httpError(413, 'Yozuv juda uzun.', 'ANSWER_TOO_LONG');
      }
      const quota = await kit.quotaGuard.consumeVoiceSeconds(user.id, user.isPro, seconds);
      const charge: Charge = { quota, metric: 'voiceSecUsed', amount: seconds };
      const sessionUuid = createAnonymousSessionUuid();

      const { heard, checked } = await kit.refundOnFailure(user.id, charge, async () => {
        const { wavBuffer } = await transcodeToWavInRam(audio, mimeType);
        const sample = firstSeconds(wavBuffer, LISTENED_SEC);
        try {
          const isAnswer = step === 'talk';
          const heard = isAnswer
            ? (
                await kit.transcribe({ audioBuffer: sample, mimeType: 'audio/wav', sessionUuid })
              ).transcript.trim()
            : '';
          if (isAnswer && countWords(heard) < MIN_ANSWER_WORDS) {
            if (!heard) throw new NoSpeechError();
            throw httpError(422, 'Javob juda qisqa, to‘liq gap ayting.', 'ANSWER_TOO_SHORT');
          }
          const checked = await kit.measureSounds({
            wav: sample,
            text: isAnswer ? heard : asked.map(plainText).join(step === 'word' ? '. ' : ' '),
            isTranscript: isAnswer,
            uiLang: user.uiLang,
            sessionUuid,
          });
          return { heard, checked };
        } finally {
          sample.fill(0);
          if (wavBuffer !== audio) wavBuffer.fill(0);
        }
      });

      const trained = step === 'talk' ? undefined : trainedWords(asked.join(' '));
      const { words, score } = rateSound(checked.words, ruleId, trained);
      await kit.recordSounds(user.id, checked.sounds);
      await store.createConversationSession({
        userId: user.id,
        mode: 'FREE_TALK',
        scenarioSlug: `sound:${ruleId}`,
        llmProvider: 'none',
        accentProvider: checked.provider,
        activeSpeechSec: seconds,
      });
      const userProgress = await applyUserTurnProgression(store, user.id, {
        activeSpeechSec: seconds,
      });
      return {
        heard,
        words,
        /** `null` when the sound did not occur in the answer. */
        score,
        isPassed: isPassed(step, score),
        progress: await saveResult(store, user.id, ruleId, step, score ?? 0),
        quota,
        userProgress,
      };
    } finally {
      audio.fill(0);
    }
  });
}
