import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isSilentWav } from '../audio/ramTranscoder.js';
import { countWords } from '../audio/speechRhythm.js';
import { checkSentence } from '../integrations/sentenceCheck.js';
import { NoSpeechError } from '../integrations/sttRouter.js';
import { describePhrase } from '../integrations/talkPartner.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import { applyUserTurnProgression } from '../services/accountService.js';
import { noteMistakes } from '../services/mistakeNotebook.js';
import { getTashkentDateKey } from '../services/quotaGuard.js';
import type { UserVocabWordRecord } from '../store/tiloraStore.js';
import { httpError, readClip, type Charge, type RouteKit } from './routeKit.js';

const IdParams = z.object({ id: z.string().min(1).max(80) });
const MAX_SENTENCE_SEC = 30;

/** The learner's own words and the sentences they make with them. */
export function registerWordRoutes(app: FastifyInstance, kit: RouteKit): void {
  const { store } = kit;

  /** Keeps a word or phrase the learner chose. Its meaning is looked up unless it is given. */
  app.post('/api/v1/vocab/words', async (req) => {
    const user = await kit.requireUser(req);
    const body = z
      .object({
        text: z.string().trim().min(1).max(120).regex(/[a-z]/i, 'Inglizcha so‘z yozing'),
        meaning: z.string().trim().max(200).default(''),
        context: z.string().trim().max(400).default(''),
      })
      .parse(req.body ?? {});
    const text =
      body.text.replace(/\s+/g, ' ').replace(/^["'“‘(]+|["'”’).,!?;:]+$/g, '') || body.text;
    const known = (await store.listVocabWords(user.id)).find(
      (word) => word.word.toLowerCase() === text.toLowerCase(),
    );
    if (known) return { word: known, added: false };

    const described = body.meaning
      ? null
      : await kit.quotaGuard.consume(user.id, user.isPro, 'vocabAiUsed').then(() =>
          describePhrase({
            text,
            context: body.context,
            uiLang: user.uiLang,
            sessionUuid: createAnonymousSessionUuid(),
            generate: kit.generate,
          }),
        );
    const word: UserVocabWordRecord = await store.upsertVocabWord({
      userId: user.id,
      assignedDate: getTashkentDateKey(),
      word: text,
      source: 'own',
      ipa: described?.ipa ?? '',
      partOfSpeech: described?.part_of_speech ?? 'phrase',
      cefrLevel: described?.cefr ?? user.cefrLevel,
      topic: 'own',
      meaningLocalized: body.meaning || described?.meaning || '',
      examplesJson: described?.example
        ? [{ english: described.example.english, localized: described.example.meaning }]
        : body.context
          ? [{ english: body.context, localized: '' }]
          : [],
    });
    return { word, added: true };
  });

  /** A sentence with the word, spoken or typed, and what is right or wrong in it. */
  app.post('/api/v1/vocab/words/:id/sentence', async (req) => {
    const user = await kit.requireUser(req);
    const { id } = IdParams.parse(req.params);
    const clip = req.isMultipart() ? await readClip(req) : null;
    try {
      const word = await store.getVocabWordById(user.id, id);
      if (!word) throw httpError(404, 'So‘z topilmadi.', 'WORD_NOT_FOUND');
      const typed = clip
        ? ''
        : z.object({ text: z.string().trim().min(1).max(400) }).parse(req.body ?? {}).text;
      let seconds = 0;
      let charge: Charge;
      if (clip) {
        if (isSilentWav(clip.audio)) throw new NoSpeechError();
        seconds = await kit.measureTurnAudio(clip.audio, clip.mimeType, 0);
        if (seconds > MAX_SENTENCE_SEC) throw httpError(413, 'Yozuv juda uzun.', 'ANSWER_TOO_LONG');
        const quota = await kit.quotaGuard.consumeVoiceSeconds(user.id, user.isPro, seconds);
        charge = { quota, metric: 'voiceSecUsed', amount: seconds };
      } else {
        const quota = await kit.quotaGuard.consume(user.id, user.isPro, 'textTurnsUsed');
        charge = { quota, metric: 'textTurnsUsed', amount: 1 };
      }

      const sessionUuid = createAnonymousSessionUuid();
      const { said, check } = await kit.refundOnFailure(user.id, charge, async () => {
        const said = clip
          ? (
              await kit.transcribe({
                audioBuffer: clip.audio,
                mimeType: clip.mimeType,
                sessionUuid,
              })
            ).transcript.trim()
          : typed;
        if (!said) throw new NoSpeechError();
        if (countWords(said) < 3) {
          throw httpError(422, 'Javob juda qisqa, to‘liq gap ayting.', 'ANSWER_TOO_SHORT');
        }
        const check = await checkSentence({
          word: word.word,
          meaning: word.meaningLocalized,
          said,
          spoken: clip !== null,
          cefrLevel: user.cefrLevel,
          uiLang: user.uiLang,
          sessionUuid,
          generate: kit.generate,
        });
        return { said, check };
      });

      await noteMistakes(store, user.id, check.mistakes, 'sentence');
      const used = check.usesWord
        ? await kit.recordVocabUsage(user.id, said, await store.listVocabWords(user.id))
        : [];
      const counted = used.find((item) => item.id === word.id) ?? word;
      const userProgress = await applyUserTurnProgression(store, user.id, {
        activeSpeechSec: seconds,
        vocabBonusCount: used.length,
      });
      return {
        said,
        check,
        // The learner's own sentence is what they will remember the word by
        word: check.usesWord
          ? await store.upsertVocabWord({
              userId: user.id,
              assignedDate: counted.assignedDate,
              word: counted.word,
              meaningLocalized: counted.meaningLocalized,
              ownSentence: check.correct,
            })
          : counted,
        quota: charge.quota,
        userProgress,
      };
    } finally {
      clip?.audio.fill(0);
    }
  });
}
