import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { SCENARIO_SEEDS } from '../../api/src/domain/scenarios.ts';
import { SCENE_THINGS, sceneOfCatalog, sceneOfOwn } from '../../api/src/domain/scenes.ts';
import { SceneRoom } from '../src/components/SceneRoom.tsx';
import { ScenesView } from '../src/components/ScenesView.tsx';
import { loadLanguage, TRANSLATIONS } from '../src/i18n/translations.ts';
import { isPhraseUsed, openingOf, savedGoals, toSavedRoleplay } from '../src/lib/roleplay.ts';
import { SOLID_NAMES } from '../src/lib/solidNames.ts';
import { SOLIDS } from '../src/lib/solids.ts';
import { thingOf } from '../src/lib/things.ts';
import type { ScenarioItem, UserProfile } from '../src/types.ts';

await Promise.all((['uz_cyrl', 'ru', 'en'] as const).map(loadLanguage));
const nothing = () => undefined;
const user = { id: 'u1', displayName: 'Dilnoza', cefrLevel: 'B1', isPro: true } as UserProfile;
const catalogue = SCENARIO_SEEDS.map((seed) => sceneOfCatalog(seed)) as unknown as ScenarioItem[];
const broker = catalogue.find((scene) => scene.slug === 'dispatch-rate-negotiation')!;
const own = sceneOfOwn({
  id: 'abc',
  request: 'shifokorga boraman',
  createdAt: '',
  scene: {
    title: 'Shifokor qabulida',
    situation: 'Tomog‘ingiz og‘riyapti.',
    role: 'You are Doctor Lee.',
    speaker: 'man',
    thing: 'medicine',
    cefr: 'A2',
    opening: 'What brings you in today?',
    goals: [{ id: 'g1', en: 'says what hurts', text: 'Nima og‘riyotganini ayting' }],
    phrases: [{ english: 'sore throat', meaning: 'tomoq og‘rig‘i' }],
  },
}) as unknown as ScenarioItem;

describe('A scene', () => {
  const room = (over: Partial<ComponentProps<typeof SceneRoom>> = {}) =>
    renderToStaticMarkup(
      createElement(SceneRoom, {
        token: 't',
        user,
        uiLang: 'uz_latn',
        targetAccent: 'US',
        scenario: broker,
        savedThreadId: null,
        quota: null,
        onSaved: nothing,
        onBack: nothing,
        onQuotaUpdated: nothing,
        onProgressUpdated: nothing,
        onCallCounted: nothing,
        onPractiseSound: nothing,
        onOpenWaitlist: nothing,
        ...over,
      }),
    );
  const t = TRANSLATIONS.uz_latn;

  it('begins with the other person, the goals and phrases that help', () => {
    const html = room();
    expect(html).toContain('this is Mike');
    for (const goal of broker.goals) expect(html).toContain(goal.text.uz_latn);
    expect(html).toContain(t.goalsReached(0, 4));
    expect(html).toContain('What does it pay?');
    expect(html).not.toContain(t.talkFinish);
    expect(html).not.toContain(t.sceneDelete);
  });

  it('shows the task itself where there are no goals, as in exam parts', () => {
    const html = room({ scenario: catalogue.find((scene) => scene.mode === 'IELTS')! });
    expect(html).toContain(t.sceneTask);
    expect(html).not.toContain(t.sceneGoals);
    expect(html).not.toContain('stitches');
  });

  it('can be deleted when it is the learner’s own', () => {
    const html = room({ scenario: own, onDelete: nothing });
    expect(html).toContain('What brings you in today?');
    expect(html).toContain('tomoq og‘rig‘i');
    expect(html).toContain(t.sceneDelete);
  });
});

describe('Saved scenes', () => {
  it('keep the goals that were reached', () => {
    const turns = [...openingOf(broker), { role: 'user' as const, text: 'How heavy is it?' }];
    const saved = toSavedRoleplay(turns, 'B1', ['g1', 'g3']);
    expect(saved.historyJson).toHaveLength(2);
    expect(savedGoals(saved.turnsJson, broker)).toEqual(['g1', 'g3']);
    expect(savedGoals(saved.turnsJson, own)).toEqual(['g1']); // goals the scene does not have are dropped
    expect(savedGoals([], broker)).toEqual([]);
  });

  it('notice phrases whatever the punctuation, but only whole words', () => {
    expect(isPhraseUsed('What does it pay?', ['OK. What does it pay, Mike'])).toBe(true);
    expect(isPhraseUsed('My rate is', ['my rate is forty'])).toBe(true);
    expect(isPhraseUsed('sore throat', ['I have a soar throat'])).toBe(false);
    expect(isPhraseUsed('rate', ['we are separate'])).toBe(false);
  });
});

describe('The scenes page', () => {
  it('invites to make a scene and lists the learner’s own with their things', () => {
    vi.stubGlobal('window', {});
    const page = (ownScenes: ScenarioItem[]) =>
      renderToStaticMarkup(
        createElement(ScenesView, {
          token: 't',
          user,
          uiLang: 'uz_latn',
          targetAccent: 'US',
          scenarios: catalogue,
          ownScenes,
          onOwnScenes: nothing,
          quota: null,
          startExam: null,
          onExamOpened: nothing,
          givenScenes: [],
          startScene: null,
          onSceneOpened: nothing,
          accountButton: null,
          onQuotaUpdated: nothing,
          onProgressUpdated: nothing,
          onCallCounted: nothing,
          onPractiseSound: nothing,
          onOpenWaitlist: nothing,
        }),
      );
    expect(page([])).toContain(TRANSLATIONS.uz_latn.ownScene);
    expect(page([])).not.toContain('own-scenes');
    expect(page([own])).toContain('Shifokor qabulida');
    vi.unstubAllGlobals();
  });

  it('has a 3D thing for every name the AI may choose', () => {
    expect(Object.keys(SOLIDS).sort()).toEqual([...SOLID_NAMES].sort());
    for (const thing of SCENE_THINGS) {
      expect(thingOf({ ...own, thing })).toBe(thing);
    }
    expect(thingOf({ ...own, thing: 'spaceship' })).toBe('bubbles');
    expect(thingOf(broker)).toBe('truck');
  });
});
