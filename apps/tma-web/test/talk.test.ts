import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KeepPhrase, MistakeCard, Why } from '../src/components/Correction.tsx';
import { Feedback } from '../src/components/Feedback.tsx';
import { loadLanguage, TRANSLATIONS } from '../src/i18n/translations.ts';
import { ApiError, readLines, sendTalkTurn } from '../src/lib/apiClient.ts';
import type { Say } from '../src/lib/useSay.ts';
import type { ChatTurnItem, TalkEvent, UiLang } from '../src/types.ts';

await Promise.all((['uz_cyrl', 'ru', 'en'] as const).map(loadLanguage));
afterEach(() => vi.unstubAllGlobals());

const LANGS: UiLang[] = ['uz_latn', 'uz_cyrl', 'ru', 'en'];
const say = { say: async () => undefined, isSaying: () => false } as unknown as Say;

/** A response whose body arrives in the given pieces. */
function inPieces(pieces: Uint8Array[]): Response {
  return new Response(
    new ReadableStream({
      async start(controller) {
        for (const piece of pieces) {
          controller.enqueue(piece);
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        controller.close();
      },
    }),
    { headers: { 'content-type': 'application/x-ndjson' } },
  );
}

describe('An answer that comes in lines', () => {
  it('is put together however the network cuts it', async () => {
    const whole = new TextEncoder().encode('{"a":"ko‘cha"}\n{"b":2}\n\n{"c":3}');
    for (const size of [1, 3, 7, 100]) {
      const pieces = Array.from({ length: Math.ceil(whole.length / size) }, (_, i) =>
        whole.slice(i * size, (i + 1) * size),
      );
      const lines: string[] = [];
      await readLines(inPieces(pieces), (line) => lines.push(line));
      expect(lines, `pieces of ${size}`).toEqual(['{"a":"ko‘cha"}', '{"b":2}', '{"c":3}']);
    }
  });

  const params = {
    token: 't',
    textInput: ' I like tea ',
    history: [],
    activeSpeechSec: 0,
    targetAccent: 'US' as const,
    uiLang: 'uz_latn' as const,
    optInDataset: false,
  };
  const answerWith = (events: object[]) => {
    const text = events.map((event) => `${JSON.stringify(event)}\n`).join('');
    const send = vi.fn(async () => new Response(text));
    vi.stubGlobal('fetch', send);
    return send;
  };

  it('tells each piece in order, and sends only what is known', async () => {
    const send = answerWith([
      { type: 'heard', text: 'I like tea' },
      { type: 'reply', turnId: 't1', text: 'Green or black?' },
      { type: 'analysis', turnId: 't1', analysis: null },
    ]);
    const events: TalkEvent[] = [];
    await sendTalkTurn(params, (event) => events.push(event));
    expect(events.map((event) => event.type)).toEqual(['heard', 'reply', 'analysis']);
    const [url, options] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/api/v1/coach/turn');
    const form = options.body as FormData;
    expect(form.get('textInput')).toBe('I like tea');
    expect([...form.keys()]).not.toContain('threadId');
    expect([...form.keys()]).not.toContain('audio');
  });

  it('fails with the reason the server gave, also in the middle', async () => {
    answerWith([
      { type: 'heard', text: 'x' },
      { type: 'error', status: 503, error: 'INTERNAL_ERROR', message: 'busy' },
    ]);
    const heard: string[] = [];
    const failure = await sendTalkTurn(params, (event) => heard.push(event.type)).catch(
      (err: unknown) => err,
    );
    expect(heard).toEqual(['heard']);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ status: 503, code: 'INTERNAL_ERROR' });
  });
});

describe('Feedback on a turn', () => {
  const turn: ChatTurnItem = {
    id: 't1',
    heardText: 'I go to work yesterday',
    intendedEnglish: 'I went to work yesterday.',
    betterVariant: 'I went to work yesterday.',
    upgradeReasonUz: 'Tabiiyroq',
    alternativeVariants: [{ style: 'Kundalik', english: 'I was at work yesterday.' }],
    mistakes: [{ said: 'I go', correct: 'I went', why: 'O‘tgan zamon', kind: 'grammar' }],
    aiReply: 'How was it?',
    turnStatus: 'continue_chat',
    retryTarget: '',
    intelligibilityPct: 82,
    cefr: 'B1',
  };
  const show = (over: Partial<ChatTurnItem>, uiLang: UiLang = 'uz_latn') =>
    renderToStaticMarkup(
      createElement(Feedback, {
        token: 't',
        turn: { ...turn, ...over },
        t: TRANSLATIONS[uiLang],
        say,
        onReplayFeedback: async () => undefined,
        onPlayMine: () => undefined,
        onKept: () => undefined,
      }),
    );

  it('shows each mistake with its reason, a question and a way to keep phrases', () => {
    for (const uiLang of LANGS) {
      const t = TRANSLATIONS[uiLang];
      const html = show({}, uiLang);
      expect(html).toContain('<s>I go</s>');
      expect(html).toContain('<b>I went</b>');
      expect(html.split(t.why)).toHaveLength(3); // for the mistake and for the better version
      expect(html).toContain(`aria-label="${t.keep}: I was at work yesterday."`);
    }
  });

  it('says that the corrections are on their way instead of "not rated"', () => {
    const t = TRANSLATIONS.uz_latn;
    const html = show({ pending: true, intelligibilityPct: null, mistakes: undefined });
    expect(html).toContain(t.analysing);
    expect(html).not.toContain(t.notRated);
    expect(show({ intelligibilityPct: null })).toContain(t.notRated);
  });

  it('gives every button a name', () => {
    const t = TRANSLATIONS.ru;
    const mistake = turn.mistakes![0];
    const html = [
      createElement(MistakeCard, { token: 't', t, say, mistake }),
      createElement(Why, { token: 't', t, said: 'a', better: 'b' }),
      createElement(KeepPhrase, {
        token: 't',
        t,
        text: 'look forward to',
        onKept: () => undefined,
      }),
    ]
      .map((part) => renderToStaticMarkup(part))
      .join('');
    for (const [button, content] of html.matchAll(/<button[^>]*>(.*?)<\/button>/gs)) {
      const text = (content ?? '').replace(/<[^>]+>/g, '').trim();
      expect(text !== '' || button.includes('aria-label='), button).toBe(true);
    }
  });
});
