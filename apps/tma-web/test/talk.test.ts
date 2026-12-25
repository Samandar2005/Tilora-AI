import type { TranslationPack } from '../src/i18n/translations.ts';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KeepPhrase, MistakeCard, Why } from '../src/components/Correction.tsx';
import { Feedback, SpokenLine } from '../src/components/Feedback.tsx';
import { FindMistake, FixingStrip, SettledMistake } from '../src/components/OwnMistake.tsx';
import { AskingStrip, GivenPhrases, SimplerLines } from '../src/components/TalkHelp.tsx';
import { TalkStart } from '../src/components/TalkStart.tsx';
import { loadLanguage, TRANSLATIONS } from '../src/i18n/translations.ts';
import { ApiError, readLines, sendTalkTurn } from '../src/lib/apiClient.ts';
import { errorText, micText } from '../src/lib/errorText.ts';
import { openMistake, wrongWords } from '../src/lib/ownMistake.ts';
import { isRunning } from '../src/lib/talkAge.ts';
import type { Say } from '../src/lib/useSay.ts';
import type { ChatThreadSummary, ChatTurnItem, Partner, TalkEvent, UiLang } from '../src/types.ts';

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
  const show = (over: Partial<ChatTurnItem>, uiLang: UiLang = 'uz_latn', find: ReactNode = null) =>
    renderToStaticMarkup(
      createElement(Feedback, {
        token: 't',
        turn: { ...turn, ...over },
        t: TRANSLATIONS[uiLang],
        say,
        onReplayFeedback: async () => undefined,
        onPlayMine: () => undefined,
        onKept: () => undefined,
        find,
      }),
    );

  it('does not tell the answer while the learner may still find it', () => {
    const open = {
      spokenFeedbackLocalized: '“went” kerak edi',
      pinpointFixes: [{ word: 'work', wrong_part: 'w', how_to_fix_uz: 'Lab' }],
      userAudioUrl: 'blob:x',
    };
    const html = show(open, 'uz_latn', 'HINT');
    expect(html).toContain('HINT');
    expect(html).not.toContain('went');
    expect(html).not.toContain('I was at work');
    expect(html).toContain('Lab'); // the sounds are another matter
    expect(show(open)).toContain('“went” kerak edi');
  });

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

describe('Before a talk', () => {
  const partners: Partner[] = [
    {
      id: 'emma',
      name: 'Emma',
      speaker: 'woman',
      thing: 'piyola',
      about: { uz_latn: 'Samimiy.', uz_cyrl: 'Самимий.', ru: 'Добрая.', en: 'Warm.' },
    },
    {
      id: 'leo',
      name: 'Leo',
      speaker: 'man2',
      thing: 'truck',
      about: { uz_latn: 'Quvnoq.', uz_cyrl: 'Қувноқ.', ru: 'Весёлый.', en: 'Cheerful.' },
    },
  ];
  const last = {
    id: 'thr_1',
    partner: 'leo',
    lastMessagePreview: 'Do you like football?',
  } as ChatThreadSummary;
  const show = (over: object = {}, uiLang: UiLang = 'uz_latn') =>
    renderToStaticMarkup(
      createElement(TalkStart, {
        t: TRANSLATIONS[uiLang],
        uiLang,
        partners,
        partnerId: 'leo',
        onPartner: () => undefined,
        topics: [
          { id: 'daily_life', label: 'Kundalik' },
          { id: 'work_it', label: 'Ish' },
        ],
        topic: 'daily_life',
        ownTopic: '',
        onTopic: () => undefined,
        last,
        onGoOn: () => undefined,
        ...over,
      }),
    );
  const pressed = (html: string) =>
    [...html.matchAll(/<button[^>]*aria-pressed="true"[^>]*>(.*?)<\/button>/gs)].map((found) =>
      (found[1] ?? '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    );

  it('offers somebody to talk to, a topic, and the last talk', () => {
    for (const uiLang of LANGS) {
      const html = show({}, uiLang);
      expect(html).toContain(partners[0]!.about[uiLang]);
      expect(pressed(html)).toEqual([`Leo ${partners[1]!.about[uiLang]}`, 'Kundalik']);
      expect(html).toContain('Do you like football?');
      expect(TRANSLATIONS[uiLang].partnerBegin('Leo')).toContain('Leo');
    }
  });

  it('works without a list of partners, and shows the learner’s own topic as chosen', () => {
    const html = show({ partners: [], topic: null, ownTopic: 'my new flat', last: undefined });
    expect(pressed(html)).toEqual(['my new flat']);
    expect(html).not.toContain(TRANSLATIONS.uz_latn.partnerPickTitle);
    expect(html).not.toContain(TRANSLATIONS.uz_latn.talkGoOn);
  });

  it('goes on with a talk of this morning, but not with one of yesterday', () => {
    const now = Date.parse('2026-12-25T18:00:00Z');
    expect(isRunning({ updatedAt: '2026-12-25T13:00:00Z' }, now)).toBe(true);
    expect(isRunning({ updatedAt: '2026-12-25T11:59:00Z' }, now)).toBe(false);
  });
});

describe('Help in the middle of a talk', () => {
  const nothing = () => undefined;
  const line: ChatTurnItem = {
    id: 't1',
    heardText: '',
    intendedEnglish: '',
    betterVariant: '',
    upgradeReasonUz: '',
    aiReply: 'I had to put off my trip.',
    turnStatus: 'continue_chat',
    retryTarget: '',
    intelligibilityPct: null,
    cefr: '',
  };
  const under = (turn: ChatTurnItem, uiLang: UiLang = 'uz_latn', busy = false) =>
    renderToStaticMarkup(
      createElement(SimplerLines, {
        token: 't',
        t: TRANSLATIONS[uiLang],
        say,
        turn,
        busy,
        onAsk: nothing,
        onKept: nothing,
      }),
    );

  it('offers to say a line more simply, and keeps the meaning until it is asked for', () => {
    for (const uiLang of LANGS) {
      const t = TRANSLATIONS[uiLang];
      expect(under(line, uiLang)).toContain(t.simplerAsk);
      const html = under(
        {
          ...line,
          simpler: {
            text: 'I cannot travel now.',
            meaning: 'Safarimni qoldirdim.',
            words: [{ english: 'put off', meaning: 'kechiktirmoq' }],
          },
        },
        uiLang,
      );
      expect(html).toContain('I cannot travel now.');
      expect(html).toContain(`aria-label="${t.listenSlow}: I cannot travel now."`);
      expect(html).toContain('kechiktirmoq');
      expect(html).toContain(t.simplerMeaning);
      expect(html).not.toContain('Safarimni');
      expect(html).not.toContain(t.simplerAsk);
    }
    expect(under(line, 'uz_latn', true)).toContain('disabled');
  });

  it('shows what was understood, and lets each phrase be heard, kept and sent', () => {
    const t = TRANSLATIONS.uz_latn;
    const long = `I ${'really '.repeat(20)}cannot come.`;
    const html = renderToStaticMarkup(
      createElement(GivenPhrases, {
        token: 't',
        t,
        say,
        given: {
          heard: 'Ertaga kela olmayman',
          phrases: [
            { label_localized: 'Oson', english: 'I can’t come tomorrow.', level: 'A2' },
            { label_localized: 'Tabiiyroq', english: long, level: 'B1' },
          ],
          note: 'can’t = cannot',
        },
        busy: false,
        onSend: nothing,
        onKept: nothing,
        onClose: nothing,
      }),
    );
    for (const text of [t.howNow, 'Ertaga kela olmayman', 'can’t = cannot']) {
      expect(html).toContain(text);
    }
    for (const label of [t.listen, t.keep, t.ideaSend]) {
      expect(html).toContain(`aria-label="${label}: I can’t come tomorrow."`);
    }
    expect(html).not.toContain(`${t.keep}: ${long}`); // too long to be a phrase to learn
  });

  it('asks for the learner’s own language, aloud or in writing', () => {
    const show = (uiLang: UiLang, typing: boolean) =>
      renderToStaticMarkup(
        createElement(AskingStrip, { t: TRANSLATIONS[uiLang], typing, onClose: nothing }),
      );
    expect(show('ru', false)).toContain('по-русски');
    expect(show('uz_cyrl', true)).toContain('Ўзбекча ёзинг');
    expect(show('en', false)).toContain('in Uzbek');
    for (const uiLang of LANGS) {
      const t = TRANSLATIONS[uiLang];
      expect(errorText(new ApiError(503, 'WRITE_INSTEAD', 'x'), t)).toBe(t.errWriteInstead);
      expect(errorText(new ApiError(422, 'NOT_UNDERSTOOD', 'x'), t)).toBe(t.errNotUnderstood);
    }
  });
});

describe('A mistake the learner finds', () => {
  const nothing = () => undefined;
  const mistake = {
    said: 'I go to',
    correct: 'I went to',
    why: 'O‘tgan zamon kerak',
    kind: 'grammar' as const,
    hint: 'Bu qachon bo‘lgan?',
  };
  const turn = {
    id: 't1',
    heardText: 'Yesterday, I go to work',
    mistakes: [mistake],
  } as ChatTurnItem;

  it('is open until it is settled, and in old talks never', () => {
    expect(openMistake(turn)).toBe(mistake);
    expect(openMistake({ ...turn, fix: { by: null, tries: 1 } })).toBe(mistake);
    expect(openMistake({ ...turn, fix: { by: 'self', tries: 1 } })).toBeNull();
    expect(openMistake({ ...turn, mistakes: [{ ...mistake, hint: undefined }] })).toBeNull();
    expect(openMistake({ ...turn, mistakes: [] })).toBeNull();
  });

  it('is marked where it stands', () => {
    expect([...wrongWords('Yesterday, I go to work', 'I go to')]).toEqual([1, 2, 3]);
    expect([...wrongWords('He don’t like it.', "don't like")]).toEqual([1, 2]);
    expect(wrongWords('Something else', 'I go to').size).toBe(0);
    expect(wrongWords('Something else', '').size).toBe(0);
    expect(
      renderToStaticMarkup(
        createElement(SpokenLine, { text: turn.heardText, marked: new Set([2]) }),
      ).split('marked'),
    ).toHaveLength(2);
  });

  it('comes with a hint and a choice, and the answer only at the end', () => {
    for (const uiLang of LANGS) {
      const t = TRANSLATIONS[uiLang];
      const find = (over: Partial<ChatTurnItem>, isFixing = false) =>
        renderToStaticMarkup(
          createElement(FindMistake, {
            t,
            turn: { ...turn, ...over },
            mistake,
            disabled: false,
            isFixing,
            onFix: nothing,
            onShow: nothing,
          }),
        );
      expect(find({})).toContain(mistake.hint);
      expect(find({})).toContain(t.fixMine);
      expect(find({})).toContain(t.fixShow);
      expect(find({})).not.toContain('went');
      expect(find({ nextHint: 'I w… to' }, true)).toContain('I w… to');
      expect(find({}, true)).not.toContain('<button');

      const settled = (by: 'self' | 'shown') =>
        renderToStaticMarkup(
          createElement(SettledMistake, { t, turn: { ...turn, fix: { by, tries: 1 } }, mistake }),
        );
      expect(settled('self')).toContain(t.fixSelf);
      expect(settled('self')).not.toContain(mistake.why);
      expect(settled('shown')).toContain(mistake.why);
      expect(settled('shown')).toContain('I went to');
      const strip = renderToStaticMarkup(
        createElement(FixingStrip, {
          t,
          typing: true,
          said: mistake.said,
          hint: mistake.hint,
          onClose: nothing,
        }),
      );
      expect(strip).toContain(t.fixType);
      expect(strip).not.toContain('went');
      expect(t.practised('X')).toContain('X');
    }
  });
});

describe('A microphone that cannot be used', () => {
  const page = (isFramed: boolean, isAllowed?: boolean) => {
    const own = {};
    vi.stubGlobal('window', { self: own, top: isFramed ? {} : own });
    vi.stubGlobal(
      'document',
      isAllowed === undefined ? {} : { featurePolicy: { allowsFeature: () => isAllowed } },
    );
  };
  const t = { micDenied: 'turn it on', micNotHere: 'open it on the phone' } as TranslationPack;

  it('is explained by what the learner can do about it', () => {
    page(true, false); // Telegram Web: the frame may never use it
    expect(micText(t)).toBe('open it on the phone');
    page(true, true);
    expect(micText(t)).toBe('turn it on');
    page(false, false); // switched off in the browser
    expect(micText(t)).toBe('turn it on');
    page(true); // a browser that does not tell
    expect(micText(t)).toBe('turn it on');
    vi.unstubAllGlobals();
  });
});
