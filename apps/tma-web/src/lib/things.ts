import type { ScenarioItem } from '../types.ts';
import { SOLID_NAMES, type SolidName } from './solidNames.ts';

const THINGS: Record<string, SolidName> = {
  'ielts-part1-hometown': 'mic',
  'ielts-part2-cuecard-tech': 'cue',
  'ielts-part3-education': 'cap',
  'dtm-b2-picture-city': 'frames',
  'dtm-c1-problem-monologue': 'scales',
  'dispatch-rate-negotiation': 'truck',
  'dispatch-detention-layover': 'warehouse',
  'dispatch-dot-breakdown': 'cone',
  'visa-us-f1-student': 'passport',
  'visa-us-j1-wat': 'plane',
  'it-swe-interview': 'laptop',
  'it-upwork-client-pricing': 'coins',
  'tourism-samarkand-guide': 'registan',
  'free-talk-daily': 'piyola',
};
/** The 3D thing on the card of a scene. */
export const thingOf = (scenario: Pick<ScenarioItem, 'slug' | 'thing'>): SolidName =>
  SOLID_NAMES.find((name) => name === scenario.thing) ?? THINGS[scenario.slug] ?? 'bubbles';
