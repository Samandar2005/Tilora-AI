import type { Exchange } from '../domain/liveExchanges.js';
import { presetOf, readPreset, type MateFact } from '../domain/mate.js';
import { ScriptStream, tidyLatin, toCyrillic } from '../domain/uzbekScript.js';
import {
  takeNotes,
  type MateLine,
  type MateSetting,
  type Meeting,
} from '../integrations/mateTalker.js';
import { buildMateLivePrompt, cueToFinishInUzbek, MATE_CUES } from '../prompts/mateLivePrompt.js';
import type { RouteKit } from '../routes/routeKit.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import type { ChatTurnRecord, UserRecord } from '../store/tiloraStore.js';
import type { LiveHost, SavedCall } from './liveHost.js';
import { createMate, MAX_LINES, titleOf, type MateRequest } from './mateTalk.js';
import { inThreadOrder, newTurn } from './talkThread.js';

export interface MateCallRequest extends MateRequest {
  /** A talk that the call goes on with; empty for a new one. */
  threadId: string;
}

/** A call is longer than one line, and there is more to remember from it. */
const MOST_NOTES = 4;
/** Lines of an earlier talk that the voice is told word for word. */
const RETOLD = 16;

/** The Uzbek companion on the phone. */
export class MateHost implements LiveHost {
  readonly cues = MATE_CUES;
  readonly ratedAccent = null;
  /** The words come in pieces, and in Latin letters. */
  private readonly scripts = { heard: new ScriptStream(), said: new ScriptStream() };

  private constructor(
    private readonly kit: RouteKit,
    private readonly user: UserRecord,
    private readonly request: MateCallRequest,
    private readonly meeting: Meeting,
    private readonly known: readonly MateFact[],
    private readonly before: readonly MateLine[],
  ) {}

  static async find(kit: RouteKit, user: UserRecord, asked: MateCallRequest): Promise<MateHost> {
    const found = asked.threadId ? await kit.store.getChatThread(user.id, asked.threadId) : null;
    const thread = found?.kind === 'mate' ? found : null; // deleted meanwhile: a new talk
    const request: MateCallRequest = thread
      ? {
          ...asked,
          ...readPreset(thread.contextPreset),
          person: thread.partner,
          topic: thread.customContext,
          isPrivate: false,
        }
      : { ...asked, threadId: '' };
    const { meeting, facts } = await createMate(kit).meet(user, request, new Date());
    return new MateHost(kit, user, request, meeting, facts, thread?.historyJson ?? []);
  }

  private get setting(): MateSetting {
    return this.meeting.setting;
  }

  isClosed(): Promise<boolean> {
    return Promise.resolve(false);
  }

  prepare(soFar: readonly Exchange[]) {
    const { person } = this.setting;
    const { system, begin } = buildMateLivePrompt({
      meeting: this.meeting,
      before: this.before.slice(-RETOLD),
      soFar,
    });
    return Promise.resolve({ voice: { system, uzbekVoice: person.liveVoice }, begin });
  }

  onBegun(): Promise<void> {
    return Promise.resolve();
  }

  cueToFinish(said: string): string {
    return cueToFinishInUzbek(said);
  }

  show(who: 'heard' | 'said', piece: string | null): string {
    if (this.setting.uiLang !== 'uz_cyrl') return piece ?? '';
    const script = this.scripts[who];
    return piece === null ? script.end() : script.push(piece);
  }

  async save(exchanges: readonly Exchange[], isQuick: boolean): Promise<SavedCall | null> {
    const { kit, user, request, setting } = this;
    if (request.isPrivate) return null;
    const written = (text: string) =>
      setting.uiLang === 'uz_cyrl' ? toCyrillic(text) : tidyLatin(text);
    const lines = exchanges.map(({ id, heard, said }) => ({
      id,
      heard: written(heard),
      said: written(said),
    }));
    const turns: ChatTurnRecord[] = lines.map(({ id, heard, said }) =>
      newTurn(heard, said, { id, live: true }),
    );
    const history: MateLine[] = lines.flatMap(({ heard, said }) => [
      ...(heard ? [{ role: 'user' as const, text: heard }] : []),
      ...(said ? [{ role: 'ai' as const, text: said }] : []),
    ]);
    const store = async () => {
      const thread = request.threadId
        ? await kit.store.getChatThread(user.id, request.threadId)
        : null;
      return kit.store.upsertChatThread({
        id: thread?.id, // it may have been deleted meanwhile
        userId: user.id,
        kind: 'mate',
        title: thread
          ? undefined
          : titleOf(request.topic, lines.find((line) => line.heard)?.heard ?? ''),
        contextPreset: presetOf(request.mode, request.side),
        customContext: request.topic,
        partner: setting.person.id,
        turnsJson: [...(thread?.turnsJson ?? []), ...turns].slice(-MAX_LINES / 2),
        historyJson: [...(thread?.historyJson ?? []), ...history].slice(-MAX_LINES),
      });
    };
    const [thread, learned] = await Promise.all([
      request.threadId ? inThreadOrder(request.threadId, store) : store(),
      isQuick ? [] : this.remember(lines.map((line) => line.heard).filter(Boolean)),
    ]);
    return { threadId: thread.id, goalsDone: [], learned };
  }

  private async remember(said: readonly string[]): Promise<MateFact[]> {
    const { kit, user, known } = this;
    try {
      const notes = await takeNotes({
        setting: this.setting,
        said,
        most: MOST_NOTES,
        sessionUuid: createAnonymousSessionUuid(),
        generate: kit.generate,
      });
      return await createMate(kit).remember(user.id, known, notes, new Date(), MOST_NOTES);
    } catch (err) {
      console.warn('[MateLive] Eslab qolinmadi:', err instanceof Error ? err.message : err);
      return []; // the talk itself is saved
    }
  }

  /** It is no practice of English. */
  count(): Promise<void> {
    return Promise.resolve();
  }
}
