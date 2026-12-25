import type { Subject } from '../components/Model.tsx';
import type { HomeworkItem, HomeworkTask, ScenarioItem } from '../types.ts';
import { solidOfSound } from './soundThings.ts';
import { thingOf } from './things.ts';

/** "K7M2PX" is easier to read out as "K7M 2PX". */
export const spacedCode = (code: string): string => `${code.slice(0, 3)} ${code.slice(3)}`.trim();

/** The 3D thing next to a homework. */
export function thingOfHomework(task: HomeworkTask, scenarios: ScenarioItem[]): Subject {
  switch (task.kind) {
    case 'speak':
      return { solid: 'mic' };
    case 'scene': {
      const scene = scenarios.find((item) => item.slug === task.slug);
      return { solid: scene ? thingOf(scene) : 'bubbles' };
    }
    case 'sound':
      return { solid: solidOfSound(task.ruleId) };
    case 'words':
      return { solid: 'deck' };
    case 'exam':
      return { solid: task.exam === 'IELTS' ? 'headset' : 'diploma' };
  }
}

/** Nothing below this is a finished homework, as long as there is time to do better. */
const GOOD_ENOUGH = 60;
export const isOpenHomework = (item: Pick<HomeworkItem, 'isLate' | 'result'>): boolean =>
  !item.isLate && (item.result?.score ?? 0) < GOOD_ENOUGH;
