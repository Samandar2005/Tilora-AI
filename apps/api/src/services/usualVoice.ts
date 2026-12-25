import type { AccentTarget } from '../domain/phonetics.js';
import { DEFAULT_SPEAKER, type Speaker } from '../domain/voices.js';
import type {
  synthesizeWithFallback,
  TtsProviderName,
  TtsResult,
} from '../integrations/ttsRouter.js';

const KEPT_MS = 30 * 60_000;

/**
 * Every speech service has its own voices. When one of them fails in the middle of a talk another
 * takes over, and it should go on speaking: a partner whose voice changes back and forth is not
 * one person. So the service each learner heard last is asked first.
 */
export class UsualVoice {
  private readonly last = new Map<string, { provider: TtsProviderName; at: number }>();

  constructor(
    private readonly synthesize: typeof synthesizeWithFallback,
    private readonly now: () => number = Date.now,
  ) {}

  async speakTo(
    userId: string,
    params: Parameters<typeof synthesizeWithFallback>[0],
  ): Promise<TtsResult> {
    const accent: AccentTarget = params.targetAccent ?? 'US';
    const speaker: Speaker = params.speaker ?? DEFAULT_SPEAKER;
    const key = `${userId}:${accent}:${speaker}`;
    const known = this.last.get(key);
    const isFresh = known && this.now() - known.at < KEPT_MS;
    const result = await this.synthesize({
      ...params,
      ...(isFresh ? { preferred: known.provider } : {}),
    });
    if (result.voiceOf) {
      this.last.delete(key); // put back at the end: heard last, forgotten last
      this.last.set(key, { provider: result.voiceOf, at: this.now() });
      if (this.last.size > 20_000) this.last.delete(this.last.keys().next().value ?? '');
    }
    return result;
  }
}
