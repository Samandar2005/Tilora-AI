import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SCENARIO_SEEDS } from '../../api/src/domain/scenarios.ts';
import { UZBEK_L1_RULES } from '../../api/src/domain/phonetics.ts';
import { CountUp } from '../src/components/CountUp.tsx';
import { SoundsView } from '../src/components/SoundsView.tsx';
import { loadLanguage, TRANSLATIONS } from '../src/i18n/translations.ts';
import { celebrate, flightOf, heldAt, throwCard } from '../src/lib/motion.ts';
import { PAIRS, soundName } from '../src/lib/soundName.ts';
import { MAX_PARTS, SOLIDS } from '../src/lib/solids.ts';
import { solidOfSound, symbolOf, thingsOfSound } from '../src/lib/soundThings.ts';
import { thingOf } from '../src/lib/things.ts';
import type { PhoneticRule, ScenarioItem, UiLang } from '../src/types.ts';

await Promise.all((['uz_cyrl', 'ru', 'en'] as const).map(loadLanguage));
afterEach(() => vi.unstubAllGlobals());

describe('3D things', () => {
  it('fit into one drawing, together with their shadow, and stay small', () => {
    for (const [name, parts] of Object.entries(SOLIDS)) {
      expect(parts.length + 1, name).toBeLessThanOrEqual(MAX_PARTS);
      for (const part of parts) {
        expect(part.color, name).toMatch(/^#[0-9a-f]{6}$/);
        expect([...part.at, ...part.size, ...part.form].every(Number.isFinite), name).toBe(true);
        expect(Math.min(...part.size), name).toBeGreaterThan(0);
      }
    }
  });

  it('give every scenario of the API a thing of its own', () => {
    const things = SCENARIO_SEEDS.map((seed) => thingOf(seed as unknown as ScenarioItem));
    expect(new Set(things).size).toBe(SCENARIO_SEEDS.length);
    expect(thingOf({ slug: 'added-tomorrow' } as ScenarioItem)).toBe('bubbles');
  });
});

describe('The 12 sounds', () => {
  const rules = UZBEK_L1_RULES as unknown as PhoneticRule[];
  const render = (uiLang: UiLang, over: Partial<ComponentProps<typeof SoundsView>> = {}) =>
    renderToStaticMarkup(
      createElement(SoundsView, {
        token: 't',
        targetAccent: 'US',
        uiLang,
        sentences: [],
        rules,
        stats: [],
        courses: [],
        quota: null,
        focusRuleId: null,
        accountButton: null,
        onQuotaUpdated: () => undefined,
        onProgressUpdated: () => undefined,
        onShare: () => undefined,
        onOpenWaitlist: () => undefined,
        onCourseProgress: () => undefined,
        onTalk: () => undefined,
        ...over,
      }),
    );

  it('have a thing of their own whose name has the sound, and pairs have two', () => {
    const things = rules.flatMap(({ id }) => thingsOfSound(id));
    expect(new Set(things.map((thing) => thing.solid)).size).toBe(things.length);
    for (const { solid, word } of things) {
      expect(SOLIDS[solid]).toBeDefined();
      expect(word).toMatch(/\{[a-z]+\}/);
    }
    for (const rule of rules) {
      expect(thingsOfSound(rule.id), `rule ${rule.id}`).toHaveLength(PAIRS[rule.id] ? 2 : 1);
    }
    expect([solidOfSound(10, 1), solidOfSound(1, 1)]).toEqual(['sheep', 'thread']);
    expect([symbolOf(rules[2], 1), symbolOf(rules[0], 0)]).toEqual(['/v/', '/θ/']);
  });

  it('starts with the weakest sound, and with the one the learner came for', () => {
    const weak = [
      { ruleId: 6, attempts: 3, avgScore: 48, lastScore: 48 },
      { ruleId: 2, attempts: 3, avgScore: 70, lastScore: 70 },
      { ruleId: 1, attempts: 0, avgScore: 0, lastScore: null },
    ];
    for (const uiLang of ['uz_latn', 'uz_cyrl', 'ru', 'en'] as const) {
      expect(render(uiLang, { stats: weak })).toContain(rules[5].tip[uiLang]);
      expect(render(uiLang, { stats: weak, focusRuleId: 9 })).toContain(rules[8].tip[uiLang]);
      expect(render(uiLang)).toContain(rules[0].tip[uiLang]);
    }
  });

  it('names every tile and says whether a sound needs the voice', () => {
    const t = TRANSLATIONS.uz_latn;
    const html = render('uz_latn', { focusRuleId: 1 });
    expect(html.match(/class="sound-tile"/g)).toHaveLength(12);
    for (const rule of rules) {
      expect(html).toContain(`aria-label="${soundName(rule.title.uz_latn)}"`);
    }
    expect(html).toContain(t.airOnly);
    expect(render('uz_latn', { focusRuleId: 2 })).toContain(t.withVoice);
    // Both words of a pair can be heard, and the first one is shown
    const pair = render('uz_latn', { focusRuleId: 5 });
    expect(pair).toContain('/p/');
    expect(pair).toContain('aria-label="Eshitish: plane"');
    expect(pair).toContain('aria-label="Eshitish: phone"');
  });
});

describe('Cards in the hand', () => {
  it('fly where they were pulled, and fall back after a small move', () => {
    expect(flightOf(140, 10)).toBe('right');
    expect(flightOf(-140, 60)).toBe('left');
    expect(flightOf(20, -160)).toBe('up');
    expect(flightOf(40, -60)).toBeNull();
    expect(flightOf(0, 200)).toBeNull();
    expect(heldAt(0, 0)).toBe('translate3d(0px, 0px, 40px) rotateX(0deg) rotateZ(0deg)');
  });

  it('start their flight from the finger', async () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
    const animate = vi.fn(() => ({ finished: Promise.resolve(), cancel: () => undefined }));
    await throwCard({ animate } as never, 'right', heldAt(120, -8)).gone;
    const [frames] = animate.mock.calls[0] as unknown as [Array<{ transform: string }>];
    expect(frames[0].transform).toContain('translate3d(120px, -8px, 40px)');
    expect(frames[1].transform).toContain('translate3d(130%');
  });

  it('are celebrated only where motion is welcome', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    const from = { animate: vi.fn(), getBoundingClientRect: vi.fn() };
    celebrate(from as never);
    celebrate(null);
    expect(from.getBoundingClientRect).not.toHaveBeenCalled();
  });
});

describe('Counting numbers', () => {
  it('tell the final number to screen readers from the start', () => {
    const html = renderToStaticMarkup(
      createElement(CountUp, { to: 79, text: TRANSLATIONS.ru.resultClear }),
    );
    expect(html).toContain(
      `<span class="visually-hidden">${TRANSLATIONS.ru.resultClear(79)}</span>`,
    );
  });
});
