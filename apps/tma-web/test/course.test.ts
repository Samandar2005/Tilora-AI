import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UZBEK_L1_RULES } from '../../api/src/domain/phonetics.ts';
import { getSoundCourse } from '../../api/src/domain/soundCourse.ts';
import { SoundsView } from '../src/components/SoundsView.tsx';
import { WordSentence } from '../src/components/WordSentence.tsx';
import { TRANSLATIONS } from '../src/i18n/translations.ts';
import { ApiError, askToWrite, synthesizeSpeechWithMeta } from '../src/lib/apiClient.ts';
import { COURSE_STEPS, nextStep, pickSome, quizOf } from '../src/lib/course.ts';
import { errorText } from '../src/lib/errorText.ts';
import { PAIRS, poseOf } from '../src/lib/soundName.ts';
import type { PhoneticRule, UserVocabWord } from '../src/types.ts';

const nothing = () => undefined;
afterEach(() => vi.unstubAllGlobals());

describe('A course of a sound', () => {
  it('goes on where the learner left off', () => {
    expect(nextStep([])).toBe('listen');
    expect(nextStep(['listen', 'word'])).toBe('tell');
    expect(nextStep(COURSE_STEPS)).toBe('talk');
  });

  it('says both words of a pair equally often, never three times the same side', () => {
    const { pairs } = getSoundCourse(10)!;
    for (let run = 0; run < 60; run += 1) {
      const rounds = quizOf(pairs, 8);
      expect(rounds).toHaveLength(8);
      expect(rounds.filter((round) => round.said === 0)).toHaveLength(4);
      expect(new Set(rounds.map((round) => round.pair.join())).size).toBe(8);
      expect(new Set(rounds.map((round) => round.speaker)).size).toBe(4);
      const sides = rounds.map((round) => round.said).join('');
      expect(sides).not.toMatch(/000|111/);
    }
  });

  it('picks other words the next time', () => {
    const first = pickSome(10, 5);
    expect(first).toHaveLength(5);
    expect(first).toEqual([...first].sort((a, b) => a - b));
    expect(pickSome(10, 5, first).some((i) => first.includes(i))).toBe(false);
    expect(pickSome(3, 1, [0, 1])).toEqual([2]);
    expect(pickSome(3, 5)).toEqual([0, 1, 2]);
  });

  it('shows the position of the sound that was meant, not the one that was heard', () => {
    for (const [ruleId, pair] of Object.entries(PAIRS)) {
      expect(pair.map((sound) => poseOf(Number(ruleId), sound))).toEqual([0, 1]);
    }
    expect(poseOf(1, 'θ')).toBeNull();
    expect(poseOf(3, 'x')).toBeNull();
    expect(poseOf(3, undefined)).toBeNull();
  });

  it('is offered with the sound, and shows how far one has come', () => {
    const t = TRANSLATIONS.uz_latn;
    const page = (courses: ComponentProps<typeof SoundsView>['courses']) =>
      renderToStaticMarkup(
        createElement(SoundsView, {
          token: 't',
          targetAccent: 'US',
          uiLang: 'uz_latn',
          sentences: [],
          rules: UZBEK_L1_RULES as unknown as PhoneticRule[],
          stats: [],
          courses,
          quota: null,
          focusRuleId: 1,
          accountButton: null,
          onQuotaUpdated: nothing,
          onProgressUpdated: nothing,
          onShare: nothing,
          onOpenWaitlist: nothing,
          onCourseProgress: nothing,
          onTalk: nothing,
        }),
      );
    expect(page([])).toContain(t.courseStart);
    const begun = page([{ ruleId: 1, passed: ['listen', 'tell'] }]);
    expect(begun).toContain(t.courseContinue);
    expect(begun.match(new RegExp(t.coursePassed(2), 'g'))).toHaveLength(2); // the sound and its tile
    expect(page([{ ruleId: 1, passed: [...COURSE_STEPS] }])).toContain(t.courseRepeat);
    expect(begun).toContain(t.tuneTitle);
  });
});

describe('Speech clips', () => {
  const request = { token: 't', text: 'ship', targetAccent: 'US' as const };

  it('are fetched once for each text and speaker, and again after a failure', async () => {
    const bodies: Array<{ text: string; speaker?: string }> = [];
    let isDown = true;
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return isDown ? new Response('', { status: 503 }) : new Response('RIFF');
    });
    await expect(synthesizeSpeechWithMeta(request)).rejects.toBeInstanceOf(ApiError);
    isDown = false;
    await Promise.all([synthesizeSpeechWithMeta(request), synthesizeSpeechWithMeta(request)]);
    await synthesizeSpeechWithMeta({ ...request, speaker: 'man' });
    await synthesizeSpeechWithMeta({ ...request, speed: 0.75 });
    await synthesizeSpeechWithMeta(request);
    expect(bodies).toHaveLength(4);
    expect(bodies.map((body) => body.speaker)).toEqual([undefined, undefined, 'man', undefined]);
  });
});

describe('A sentence of one’s own', () => {
  const word = {
    id: 'w1',
    word: 'reliable',
    meaningLocalized: 'ishonchli',
    ownSentence: null,
    examplesJson: [],
  } as unknown as UserVocabWord;
  const show = (over: Partial<UserVocabWord> = {}) =>
    renderToStaticMarkup(
      createElement(WordSentence, {
        token: 't',
        word: { ...word, ...over },
        t: TRANSLATIONS.uz_latn,
        say: { say: async () => undefined, isSaying: () => false },
        onChecked: nothing,
        onQuotaUpdated: nothing,
        onProgressUpdated: nothing,
      }),
    );

  it('is asked for, and the last one is shown', () => {
    expect(show()).toContain(TRANSLATIONS.uz_latn.ownSentence);
    expect(show({ ownSentence: 'This bus is reliable.' })).toContain('This bus is reliable.');
  });

  it('gets its own words when it was too short or too long', () => {
    const t = TRANSLATIONS.uz_latn;
    expect(errorText(new ApiError(422, 'ANSWER_TOO_SHORT', ''), t)).toBe(t.errTooShort);
    expect(errorText(new ApiError(413, 'ANSWER_TOO_LONG', ''), t)).toBe(t.errTooLong);
    expect(errorText(new ApiError(422, 'NO_SPEECH', ''), t)).toBe(t.errNoSpeech);
  });
});

describe('Reminders', () => {
  const telegram = (over: object) =>
    vi.stubGlobal('window', { Telegram: { WebApp: { initData: 'x', ...over } } });

  it('ask Telegram first whether the bot may write', async () => {
    expect(await askToWrite()).toBe(true); // in a browser there is nobody to ask
    telegram({ isVersionAtLeast: () => false, requestWriteAccess: () => undefined });
    expect(await askToWrite()).toBe(true);
    telegram({
      isVersionAtLeast: () => true,
      requestWriteAccess: (done: (allowed: boolean) => void) => done(false),
    });
    expect(await askToWrite()).toBe(false);
  });
});
