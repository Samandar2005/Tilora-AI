import type { AccentTarget, UiLang } from '../domain/phonetics.js';
import { NoSpeechError } from '../integrations/sttRouter.js';
import {
  findWords,
  ownLanguageOf,
  saySimpler,
  type HowToSay,
  type SimplerLine,
} from '../integrations/talkHelper.js';
import { httpError, type RouteKit } from '../routes/routeKit.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import type { ChatThreadRecord, ChatTurnRecord, UserRecord } from '../store/tiloraStore.js';
import { inThreadOrder } from './talkThread.js';

/** A question of up to this many seconds costs as much as one that was typed. */
const SECONDS_A_HELP = 20;
/** Phrases given for one answer that are remembered as not the learner's own. */
const MAX_GIVEN = 8;

export interface HelpRequest {
  threadId: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
}

/**
 * Help in the middle of a talk: how to say something, and what the partner meant. It costs neither
 * the seconds nor the messages of a talk, because those who need it most have the fewest to spare;
 * it is counted with the other small helps of the AI.
 */
export function createHelp(kit: RouteKit) {
  const { store } = kit;

  /** Changes one turn of a talk, whatever else is being saved to it at the moment. */
  const changeTurn = (
    userId: string,
    threadId: string,
    turnId: string,
    change: (turn: ChatTurnRecord) => void,
  ) =>
    inThreadOrder(threadId, async () => {
      const thread = await store.getChatThread(userId, threadId);
      const turn = thread?.turnsJson.find((item) => item.id === turnId);
      if (!thread || !turn) return; // deleted meanwhile
      change(turn);
      await store.upsertChatThread({ id: thread.id, userId, turnsJson: thread.turnsJson });
    });

  const contextOf = (thread: ChatThreadRecord | null) =>
    thread ? [thread.contextPreset, thread.customContext].filter(Boolean).join(': ') : 'daily_life';

  /** "How do I say this?", asked aloud or in writing in the learner's own language. Wipes the clip. */
  const howToSay = async (
    user: UserRecord,
    request: HelpRequest & { audio: Buffer | null; mimeType: string; text: string },
  ): Promise<HowToSay & { heard: string }> => {
    const { audio, uiLang } = request;
    try {
      const thread = request.threadId ? await store.getChatThread(user.id, request.threadId) : null;
      const seconds = audio ? await kit.measureTurnAudio(audio, request.mimeType, 1) : 0;
      const amount = Math.max(1, Math.ceil(seconds / SECONDS_A_HELP));
      const quota = await kit.quotaGuard.consume(user.id, user.isPro, 'vocabAiUsed', amount);
      const last = thread?.turnsJson.at(-1);
      const sessionUuid = createAnonymousSessionUuid();

      const found = await kit.refundOnFailure(
        user.id,
        { quota, metric: 'vocabAiUsed', amount },
        async () => {
          let heard = request.text;
          if (audio) {
            const stt = await kit
              .transcribe({
                audioBuffer: audio,
                mimeType: request.mimeType,
                language: ownLanguageOf(uiLang),
                sessionUuid,
              })
              .catch(() => {
                throw httpError(503, 'Hozir ovozni tushuna olmadim.', 'WRITE_INSTEAD');
              });
            heard = stt.transcript.trim();
            if (!heard) throw new NoSpeechError();
          }
          const words = await findWords({
            text: heard,
            partnerLine: last?.aiReply ?? '',
            context: contextOf(thread),
            cefrLevel: user.cefrLevel,
            targetAccent: request.targetAccent,
            uiLang,
            sessionUuid,
            generate: kit.generate,
          });
          if (words.phrases.length === 0) {
            throw httpError(422, 'Nima demoqchi ekaningizni tushunmadim.', 'NOT_UNDERSTOOD');
          }
          return { heard, ...words };
        },
      );
      if (thread && last) {
        // Said back, they show nothing about the learner's own level
        await changeTurn(user.id, thread.id, last.id, (turn) => {
          turn.givenPhrases = [
            ...found.phrases.map((phrase) => phrase.english),
            ...(turn.givenPhrases ?? []),
          ].slice(0, MAX_GIVEN);
        });
      }
      return found;
    } finally {
      audio?.fill(0);
    }
  };

  /** "I did not understand": the partner's line in easier words. Asked for once, it is kept. */
  const simpler = async (
    user: UserRecord,
    request: HelpRequest & { turnId: string },
  ): Promise<SimplerLine> => {
    const thread = await store.getChatThread(user.id, request.threadId);
    const turn = thread?.turnsJson.find((item) => item.id === request.turnId);
    if (!thread || !turn?.aiReply) {
      throw httpError(404, 'Suhbat topilmadi.', 'THREAD_NOT_FOUND');
    }
    if (turn.simpler) return turn.simpler;
    const quota = await kit.quotaGuard.consume(user.id, user.isPro, 'vocabAiUsed');
    const line = await kit.refundOnFailure(
      user.id,
      { quota, metric: 'vocabAiUsed', amount: 1 },
      () =>
        saySimpler({
          line: turn.aiReply,
          cefrLevel: user.cefrLevel,
          targetAccent: request.targetAccent,
          uiLang: request.uiLang,
          sessionUuid: createAnonymousSessionUuid(),
          generate: kit.generate,
        }),
    );
    await changeTurn(user.id, thread.id, turn.id, (item) => {
      item.simpler = line;
    });
    return line;
  };

  return { howToSay, simpler };
}

export type Help = ReturnType<typeof createHelp>;
