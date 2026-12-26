/**
 * Small 3D things for topics and scenes: a truck, a passport, the Registan. Each is put together
 * from soft blocks, tubes and balls, which are all one shape (a superquadric) with other numbers,
 * so a whole object is a few lines of data. Some parts are painted with the ikat of the silk.
 */
import {
  compile,
  followPointer,
  oncePerGpu,
  openGpu,
  perform,
  photograph,
  type Program,
} from './gpu.ts';
import type { SolidName } from './solidNames.ts';

export type Triple = [number, number, number];
export interface Part {
  at: Triple;
  size: Triple;
  /** Roundness up and around (0.15 is a block, 1 a ball), and how wide the top is. */
  form: Triple;
  turn?: Triple;
  color: string;
  /** Diamonds of the ikat pattern along the part. */
  dye?: number;
  gloss?: number;
}
type Extra = Partial<Pick<Part, 'form' | 'turn' | 'dye' | 'gloss' | 'size'>>;

export const LAPIS = '#2c42dc';
export const NIGHT = '#141d6b';
export const IVORY = '#fff8ea';
export const SAFFRON = '#ffb01c';
export const POMEGRANATE = '#e2234f';
export const SKY = '#a9b8ff';
export const INK = '#1a2050';
export const STEEL = '#cdd5ff';
export const TURQUOISE = '#16b1b4';
export const SAND = '#f0cd96';
export const WOOD = '#b9743a';

export const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, more: Extra = {}): Part => ({
  at: [x, y, z], size: [w, h, d], form: [0.16, 0.16, 1], color, ...more,
}); // prettier-ignore
/** Upright cylinder; a third number of `form` below 1 makes it a cone. */
export const tube = (x: number, y: number, z: number, r: number, h: number, color: string, more: Extra = {}): Part => ({
  at: [x, y, z], size: [r, h, r], form: [0.14, 1, 1], color, ...more,
}); // prettier-ignore
/** Cylinder that faces the viewer. */
export const disc = (x: number, y: number, z: number, r: number, d: number, color: string, more: Extra = {}): Part =>
  tube(x, y, z, r, d, color, { turn: [Math.PI / 2, 0, 0], ...more }); // prettier-ignore
export const ball = (x: number, y: number, z: number, r: number, color: string, more: Extra = {}): Part => ({
  at: [x, y, z], size: [r, r, r], form: [1, 1, 1], color, gloss: 0.7, ...more,
}); // prettier-ignore
export const each = <T>(list: T[], make: (item: T, i: number) => Part | Part[]): Part[] =>
  list.flatMap(make);

export const SOLIDS = {
  truck: [
    box(0.3, 0.2, 0, 0.72, 0.42, 0.36, IVORY, { dye: 3 }),
    box(0.3, -0.29, 0, 0.74, 0.06, 0.26, INK),
    box(-0.68, 0.04, 0, 0.25, 0.4, 0.33, POMEGRANATE, { gloss: 0.8 }),
    box(-0.64, 0.5, 0, 0.18, 0.1, 0.27, POMEGRANATE, { gloss: 0.8 }),
    box(-0.9, 0.2, 0, 0.06, 0.16, 0.26, SKY, { gloss: 1 }),
    box(-0.72, 0.2, 0.32, 0.12, 0.12, 0.03, SKY, { gloss: 1 }),
    box(-0.93, -0.26, 0, 0.07, 0.08, 0.31, STEEL),
    ball(-0.94, -0.08, 0.2, 0.05, SAFFRON),
    ball(-0.94, -0.08, -0.2, 0.05, SAFFRON),
    ...each([-0.62, 0.46, 0.84], (x) => [
      disc(x, -0.37, 0.3, 0.18, 0.07, INK),
      disc(x, -0.37, 0.37, 0.08, 0.03, STEEL),
      disc(x, -0.37, -0.3, 0.18, 0.07, INK),
    ]),
  ],
  warehouse: [
    box(-0.1, 0.02, -0.1, 0.8, 0.5, 0.46, IVORY),
    box(-0.1, 0.55, -0.1, 0.88, 0.08, 0.54, LAPIS),
    box(-0.1, 0.36, 0.37, 0.62, 0.07, 0.03, IVORY, { dye: 5 }),
    ...each([-0.62, -0.1, 0.42], (x, i) =>
      box(x, -0.18, 0.37, 0.19, 0.27, 0.03, i === 1 ? SAFFRON : SKY),
    ),
    box(-0.1, -0.5, 0.46, 0.82, 0.05, 0.16, INK),
    disc(0.66, 0.34, 0.52, 0.36, 0.06, POMEGRANATE, { gloss: 0.8 }),
    disc(0.66, 0.34, 0.57, 0.29, 0.05, IVORY),
    box(0.66, 0.42, 0.64, 0.022, 0.12, 0.012, INK),
    box(0.74, 0.34, 0.64, 0.09, 0.022, 0.012, INK),
    ball(0.66, 0.34, 0.65, 0.035, POMEGRANATE),
  ],
  cone: [
    box(-0.32, -0.5, 0.05, 0.44, 0.06, 0.44, POMEGRANATE),
    tube(-0.32, 0.06, 0.05, 0.31, 0.54, POMEGRANATE, { form: [0.14, 1, 0.2], gloss: 0.6 }),
    tube(-0.32, 0.12, 0.05, 0.235, 0.09, IVORY, { form: [0.14, 1, 0.76] }),
    tube(-0.32, -0.24, 0.05, 0.3, 0.07, IVORY, { form: [0.14, 1, 0.86] }),
    disc(0.52, -0.16, -0.05, 0.4, 0.15, INK, { form: [0.4, 1, 1] }),
    disc(0.52, -0.16, 0.09, 0.2, 0.05, STEEL, { gloss: 1 }),
    ...each([0, 1, 2, 3, 4], (i) =>
      ball(0.52 + 0.11 * Math.cos(i * 1.257), -0.16 + 0.11 * Math.sin(i * 1.257), 0.15, 0.028, INK),
    ),
    box(0.1, -0.5, 0.62, 0.3, 0.035, 0.06, STEEL, { turn: [0, 0.4, 0], gloss: 1 }),
    disc(0.4, -0.5, 0.5, 0.1, 0.035, STEEL, { turn: [0, 0, 0], gloss: 1 }),
  ],
  mic: [
    tube(0, -0.55, 0, 0.44, 0.07, INK),
    tube(0, -0.45, 0, 0.34, 0.05, IVORY, { dye: 8 }),
    tube(0, -0.3, 0, 0.055, 0.16, STEEL, { gloss: 1 }),
    box(0, 0.26, 0, 0.37, 0.48, 0.25, STEEL, {
      form: [0.5, 0.6, 1],
      turn: [-0.14, 0, 0],
      gloss: 1,
    }),
    ...each([0.63, 0.54, 0.45, 0.02, -0.07, -0.15], (y) =>
      box(0, y, 0.2 - (y - 0.26) * 0.14, 0.27 - Math.abs(y - 0.26) * 0.16, 0.022, 0.06, INK, {
        form: [0.4, 0.4, 1],
      }),
    ),
    box(0, 0.26, 0.02, 0.385, 0.1, 0.262, SAFFRON, {
      form: [0.2, 0.6, 1],
      turn: [-0.14, 0, 0],
      gloss: 0.9,
    }),
    disc(0, 0.27, 0.27, 0.075, 0.03, POMEGRANATE, { gloss: 0.9 }),
  ],
  cue: [
    box(-0.22, 0.04, -0.05, 0.52, 0.62, 0.04, IVORY, { turn: [0, 0.1, 0.09] }),
    box(-0.26, 0.42, 0.02, 0.36, 0.06, 0.02, IVORY, { turn: [0, 0.1, 0.09], dye: 4 }),
    ...each([0, 1, 2, 3], (i) => [
      ball(-0.53 + i * 0.014, 0.17 - i * 0.16, 0.05, 0.04, POMEGRANATE),
      box(-0.16 + i * 0.014, 0.2 - i * 0.16, 0.0, 0.27, 0.026, 0.02, SKY, { turn: [0, 0.1, 0.09] }),
    ]),
    disc(0.56, -0.18, 0.26, 0.38, 0.09, SAFFRON, { gloss: 0.9 }),
    disc(0.56, -0.18, 0.34, 0.3, 0.04, IVORY),
    tube(0.56, 0.26, 0.26, 0.07, 0.06, INK),
    box(0.56, -0.08, 0.4, 0.022, 0.12, 0.012, INK),
    box(0.64, -0.18, 0.4, 0.09, 0.022, 0.012, POMEGRANATE),
    ball(0.56, -0.18, 0.41, 0.035, INK),
  ],
  cap: [
    box(0, -0.48, 0, 0.66, 0.09, 0.46, IVORY, { dye: 4 }),
    box(0.03, -0.29, 0.02, 0.6, 0.1, 0.42, POMEGRANATE, { turn: [0, 0.14, 0] }),
    box(0.06, -0.29, 0.05, 0.585, 0.07, 0.42, IVORY, { turn: [0, 0.14, 0] }),
    tube(0, 0.0, 0, 0.4, 0.2, NIGHT, { form: [0.16, 1, 1.06] }),
    box(0, 0.24, 0, 0.62, 0.045, 0.62, LAPIS, { turn: [0, 0.785, 0], gloss: 0.6 }),
    ball(0, 0.3, 0, 0.06, SAFFRON),
    box(0.3, 0.3, 0.18, 0.34, 0.016, 0.024, SAFFRON, { turn: [0, -0.54, 0] }),
    tube(0.6, 0.12, 0.36, 0.022, 0.18, SAFFRON),
    tube(0.6, -0.12, 0.36, 0.075, 0.12, SAFFRON, { form: [0.2, 1, 0.5] }),
  ],
  frames: [
    box(-0.42, 0.08, 0.12, 0.44, 0.52, 0.05, SAFFRON, { turn: [0, 0.3, 0.05], gloss: 0.8 }),
    box(-0.41, 0.08, 0.15, 0.36, 0.44, 0.045, SKY, { turn: [0, 0.3, 0.05] }),
    ...each(
      [
        [-0.6, 0.22],
        [-0.45, 0.34],
        [-0.3, 0.17],
      ],
      ([x, h]) => box(x, -0.28 + h, 0.26 - (x + 0.6) * 0.3, 0.06, h, 0.02, INK),
    ),
    ball(-0.26, 0.36, 0.2, 0.06, POMEGRANATE),
    box(0.46, -0.02, -0.06, 0.44, 0.52, 0.05, LAPIS, { turn: [0, -0.3, -0.05], gloss: 0.8 }),
    box(0.45, -0.02, -0.03, 0.36, 0.44, 0.045, IVORY, { turn: [0, -0.3, -0.05] }),
    ball(0.6, 0.2, 0.08, 0.09, SAFFRON, { size: [0.09, 0.09, 0.03] }),
    ball(0.36, -0.3, 0.0, 0.2, TURQUOISE, { size: [0.21, 0.17, 0.04] }),
    ball(0.6, -0.34, 0.08, 0.2, TURQUOISE, { size: [0.2, 0.12, 0.04] }),
  ],
  scales: [
    tube(0, -0.55, 0, 0.38, 0.06, INK),
    tube(0, -0.02, 0, 0.055, 0.52, SAFFRON, { gloss: 1 }),
    ball(0, 0.56, 0, 0.09, POMEGRANATE),
    box(0, 0.44, 0, 0.78, 0.035, 0.045, SAFFRON, { turn: [0, 0, 0.14], gloss: 1 }),
    ...each([-1, 1], (side) => {
      const top = 0.44 + side * 0.105;
      return [
        ...each([-0.18, 0.18], (x) =>
          tube(side * 0.74 + x * 0.55, top - 0.27, 0, 0.011, 0.27, STEEL, {
            turn: [0, 0, (x > 0 ? 1 : -1) * 0.36],
          }),
        ),
        tube(side * 0.74, top - 0.56, 0, 0.24, 0.045, LAPIS, { form: [0.3, 1, 1.35] }),
      ];
    }),
    ball(-0.74, -0.07, 0, 0.14, POMEGRANATE),
    box(0.74, 0.12, 0, 0.13, 0.12, 0.13, IVORY, { dye: 2 }),
  ],
  passport: [
    box(-0.15, 0.04, -0.04, 0.5, 0.67, 0.05, IVORY, { turn: [0, 0.16, 0.1] }),
    box(-0.17, 0.04, 0.02, 0.52, 0.69, 0.045, LAPIS, { turn: [0, 0.16, 0.1], gloss: 0.6 }),
    disc(-0.18, 0.2, 0.07, 0.2, 0.02, SAFFRON, { turn: [Math.PI / 2, 0, 0.16], gloss: 1 }),
    disc(-0.18, 0.2, 0.09, 0.13, 0.02, LAPIS, { turn: [Math.PI / 2, 0, 0.16] }),
    ball(-0.17, 0.2, 0.11, 0.07, SAFFRON, { size: [0.07, 0.07, 0.02] }),
    box(-0.13, -0.2, 0.07, 0.27, 0.03, 0.016, SAFFRON, { turn: [0, 0.16, 0.1] }),
    box(-0.12, -0.46, 0.07, 0.4, 0.075, 0.016, IVORY, { turn: [0, 0.16, 0.1], dye: 4 }),
    tube(0.62, -0.46, 0.3, 0.25, 0.09, INK),
    tube(0.62, -0.23, 0.3, 0.07, 0.17, WOOD),
    ball(0.62, 0.0, 0.3, 0.15, POMEGRANATE),
  ],
  plane: [
    ball(0.02, 0.44, 0.1, 0.13, IVORY, { size: [0.62, 0.14, 0.14], turn: [0, 0, 0.16] }),
    box(0.04, 0.42, 0.1, 0.13, 0.022, 0.62, LAPIS, { turn: [0, 0.32, 0.16] }),
    box(-0.5, 0.48, 0.1, 0.09, 0.15, 0.02, POMEGRANATE, { turn: [0, 0, 0.4] }),
    box(-0.5, 0.38, 0.1, 0.07, 0.016, 0.24, POMEGRANATE, { turn: [0, 0.3, 0.16] }),
    ball(0.5, 0.55, 0.1, 0.09, SKY, { size: [0.08, 0.07, 0.12] }),
    box(0.02, -0.25, 0, 0.54, 0.27, 0.2, IVORY, { dye: 3 }),
    ...each([-0.36, 0.4], (x) => box(x, -0.25, 0, 0.05, 0.285, 0.215, POMEGRANATE, { gloss: 0.7 })),
    box(0.02, 0.08, 0, 0.15, 0.022, 0.03, INK),
    ...each([-0.12, 0.16], (x) => box(x, 0.04, 0, 0.022, 0.05, 0.03, INK)),
    ...each([-0.38, 0.42], (x) => disc(x, -0.54, 0.08, 0.05, 0.04, INK)),
  ],
  laptop: [
    box(0, -0.42, 0.24, 0.74, 0.045, 0.46, STEEL, { gloss: 0.7 }),
    box(0, -0.372, 0.14, 0.62, 0.012, 0.24, INK),
    box(0, -0.372, 0.52, 0.17, 0.01, 0.11, SKY),
    box(0, 0.12, -0.27, 0.74, 0.48, 0.035, INK, { turn: [-0.16, 0, 0], gloss: 0.6 }),
    box(0, 0.13, -0.235, 0.67, 0.41, 0.016, LAPIS, { turn: [-0.16, 0, 0] }),
    ...each(
      [
        [-0.32, 0.36, 0.2, SAFFRON],
        [-0.1, 0.23, 0.3, IVORY],
        [-0.2, 0.1, 0.18, SKY],
        [-0.02, -0.03, 0.34, IVORY],
        [-0.34, -0.16, 0.16, POMEGRANATE],
      ] as Array<[number, number, number, string]>,
      ([x, y, w, color]) =>
        box(x, y, -0.215 - (y - 0.13) * 0.16, w, 0.032, 0.014, color, { turn: [-0.16, 0, 0] }),
    ),
    box(0.5, 0.3, -0.19, 0.1, 0.07, 0.03, POMEGRANATE, { turn: [-0.16, 0, 0], gloss: 0.8 }),
  ],
  coins: [
    box(0.32, 0.14, -0.22, 0.4, 0.56, 0.035, IVORY, { turn: [0, -0.18, -0.09] }),
    ...each([0, 1, 2, 3], (i) =>
      box(
        0.32 + i * 0.013,
        0.46 - i * 0.15,
        -0.16,
        i === 0 ? 0.28 : 0.3,
        i === 0 ? 0.045 : 0.024,
        0.016,
        i === 0 ? LAPIS : SKY,
        { turn: [0, -0.18, -0.09] },
      ),
    ),
    disc(0.5, -0.18, -0.1, 0.11, 0.03, POMEGRANATE, { gloss: 0.8 }),
    ...each([0, 1, 2, 3, 4], (i) =>
      tube(-0.46 + (i % 2) * 0.02, -0.53 + i * 0.115, 0.12, 0.29, 0.052, SAFFRON, { gloss: 1 }),
    ),
    ...each([0, 1], (i) =>
      tube(0.1 - i * 0.02, -0.53 + i * 0.115, 0.42, 0.27, 0.052, SAFFRON, { gloss: 1 }),
    ),
  ],
  registan: [
    box(0, -0.52, 0.1, 1.02, 0.05, 0.5, IVORY),
    box(0, 0.06, 0, 0.44, 0.54, 0.2, SAND),
    box(0, -0.12, 0.17, 0.25, 0.34, 0.06, NIGHT),
    ball(0, 0.2, 0.17, 0.25, NIGHT, { size: [0.25, 0.2, 0.06], gloss: 0.1 }),
    box(0, 0.51, 0.18, 0.42, 0.075, 0.04, IVORY, { dye: 4 }),
    ...each([-1, 1], (side) => [
      box(side * 0.38, -0.02, 0.19, 0.045, 0.44, 0.03, TURQUOISE),
      box(side * 0.68, -0.18, -0.06, 0.27, 0.3, 0.15, SAND),
      box(side * 0.68, -0.22, 0.08, 0.1, 0.2, 0.03, LAPIS),
      tube(side * 0.64, 0.16, -0.08, 0.17, 0.07, SAND),
      ball(side * 0.64, 0.24, -0.08, 0.2, TURQUOISE, { size: [0.2, 0.25, 0.2] }),
      tube(side * 0.97, 0.08, 0.0, 0.1, 0.6, SAND, { form: [0.14, 1, 0.78] }),
      tube(side * 0.97, 0.68, 0.0, 0.1, 0.06, TURQUOISE, { form: [0.2, 1, 1.25] }),
      tube(side * 0.97, 0.2, 0.0, 0.094, 0.05, LAPIS),
    ]),
  ],
  piyola: [
    tube(0, -0.5, 0, 0.66, 0.035, IVORY, { form: [0.3, 1, 1.18], gloss: 0.9 }),
    tube(0, -0.4, 0, 0.24, 0.06, IVORY, { gloss: 0.9 }),
    tube(0, -0.1, 0, 0.35, 0.27, IVORY, { form: [0.4, 1, 1.75], dye: 8, gloss: 1 }),
    tube(0, 0.16, 0, 0.6, 0.02, IVORY, { form: [0.5, 1, 1], gloss: 1 }),
    tube(0, 0.175, 0, 0.545, 0.014, '#b4561c', { gloss: 1 }),
    box(0.6, -0.4, 0.42, 0.08, 0.07, 0.08, SKY, { turn: [0.1, 0.5, 0.1], gloss: 1 }),
    box(0.44, -0.4, 0.58, 0.07, 0.07, 0.07, IVORY, { turn: [0, 0.2, 0], gloss: 1 }),
  ],
  bubbles: [
    box(-0.22, 0.24, -0.08, 0.6, 0.36, 0.13, LAPIS, { form: [0.36, 0.36, 1], gloss: 0.8 }),
    tube(-0.52, -0.16, -0.08, 0.05, 0.16, LAPIS, { form: [0.2, 1, 2.6], turn: [0, 0, -0.5] }),
    ...each([-0.48, -0.22, 0.04], (x) => ball(x, 0.24, 0.07, 0.075, IVORY)),
    box(0.4, -0.22, 0.24, 0.46, 0.27, 0.12, SAFFRON, { form: [0.36, 0.36, 1], gloss: 0.8 }),
    tube(0.66, -0.53, 0.24, 0.04, 0.13, SAFFRON, { form: [0.2, 1, 2.6], turn: [0, 0, 0.5] }),
    box(0.34, -0.15, 0.37, 0.27, 0.03, 0.014, INK),
    box(0.28, -0.28, 0.37, 0.2, 0.03, 0.014, INK),
  ],
  deck: [
    box(-0.26, -0.02, -0.12, 0.42, 0.58, 0.035, POMEGRANATE, { turn: [0, 0.08, 0.3], gloss: 0.6 }),
    box(-0.02, 0.02, -0.02, 0.42, 0.58, 0.035, SAFFRON, { turn: [0, 0.04, 0.06], gloss: 0.6 }),
    box(0.24, 0.0, 0.1, 0.42, 0.58, 0.035, IVORY, { turn: [0, 0, -0.18] }),
    box(0.27, 0.2, 0.15, 0.3, 0.17, 0.014, IVORY, { turn: [0, 0, -0.18], dye: 2 }),
    box(0.21, -0.14, 0.15, 0.24, 0.035, 0.014, INK, { turn: [0, 0, -0.18] }),
    box(0.17, -0.27, 0.15, 0.17, 0.026, 0.014, SKY, { turn: [0, 0, -0.18] }),
  ],
  diploma: [
    box(0, 0.04, -0.02, 0.74, 0.52, 0.03, IVORY, { turn: [0, 0.14, 0.07] }),
    ...each([0.43, -0.35], (y) =>
      box(-0.02 - y * 0.07, y, 0.02, 0.7, 0.055, 0.016, IVORY, { turn: [0, 0.14, 0.07], dye: 7 }),
    ),
    box(-0.03, 0.24, 0.03, 0.34, 0.045, 0.012, LAPIS, { turn: [0, 0.14, 0.07] }),
    box(-0.02, 0.09, 0.03, 0.5, 0.02, 0.012, SKY, { turn: [0, 0.14, 0.07] }),
    box(-0.01, 0.0, 0.03, 0.42, 0.02, 0.012, SKY, { turn: [0, 0.14, 0.07] }),
    box(0.38, -0.42, 0.08, 0.05, 0.16, 0.014, POMEGRANATE, { turn: [0, 0.14, 0.32] }),
    box(0.54, -0.42, 0.08, 0.05, 0.16, 0.014, POMEGRANATE, { turn: [0, 0.14, -0.28] }),
    ...each([0, 1, 2, 3, 4, 5, 6, 7], (i) =>
      ball(
        0.46 + 0.14 * Math.cos(i * 0.785),
        -0.24 + 0.14 * Math.sin(i * 0.785),
        0.1,
        0.055,
        SAFFRON,
        {
          size: [0.055, 0.055, 0.03],
        },
      ),
    ),
    disc(0.46, -0.24, 0.11, 0.15, 0.035, SAFFRON, { gloss: 1 }),
    disc(0.46, -0.24, 0.15, 0.095, 0.02, POMEGRANATE, { gloss: 0.9 }),
  ],
  notebook: [
    box(-0.1, 0.0, -0.06, 0.5, 0.62, 0.05, LAPIS, { turn: [0, 0.18, 0.08], gloss: 0.6 }),
    box(-0.08, 0.01, 0.0, 0.47, 0.58, 0.04, IVORY, { turn: [0, 0.18, 0.08] }),
    ...each([0.46, 0.3, 0.14, -0.02, -0.18, -0.34], (y) =>
      disc(-0.58 - y * 0.08, y, 0.07, 0.05, 0.03, SAFFRON, { turn: [0, 0, Math.PI / 2], gloss: 1 }),
    ),
    box(-0.06, 0.32, 0.05, 0.3, 0.02, 0.012, SKY, { turn: [0, 0.18, 0.08] }),
    box(-0.05, 0.18, 0.05, 0.34, 0.02, 0.012, SKY, { turn: [0, 0.18, 0.08] }),
    box(-0.04, 0.18, 0.065, 0.36, 0.014, 0.01, POMEGRANATE, { turn: [0, 0.18, 0.13] }),
    box(-0.03, 0.02, 0.05, 0.28, 0.026, 0.012, TURQUOISE, { turn: [0, 0.18, 0.08] }),
    box(-0.02, -0.12, 0.05, 0.32, 0.02, 0.012, SKY, { turn: [0, 0.18, 0.08] }),
    tube(0.52, -0.02, 0.24, 0.07, 0.42, POMEGRANATE, { turn: [0.1, 0, -0.5], gloss: 0.8 }),
    tube(0.3, -0.42, 0.2, 0.07, 0.07, SAND, {
      turn: [0.1, 0, -0.5 + Math.PI],
      form: [0.14, 1, 0.2],
    }),
    tube(0.735, 0.375, 0.285, 0.073, 0.05, IVORY, { turn: [0.1, 0, -0.5], gloss: 0.6 }),
  ],
  headset: [
    ...each([-4, -3, -2, -1, 0, 1, 2, 3, 4], (i) =>
      box(
        0.58 * Math.sin(i * 0.36),
        0.02 + 0.58 * Math.cos(i * 0.36),
        0,
        0.135,
        0.05,
        0.1,
        i % 4 === 0 && i !== 0 ? SAFFRON : LAPIS,
        {
          form: [0.4, 0.4, 1],
          turn: [0, 0, -i * 0.36],
          gloss: 0.9,
        },
      ),
    ),
    ...each([-1, 1], (side) => [
      disc(side * 0.6, -0.16, 0, 0.27, 0.09, LAPIS, { turn: [0, 0, Math.PI / 2], gloss: 0.9 }),
      disc(side * 0.5, -0.16, 0, 0.25, 0.07, INK, { turn: [0, 0, Math.PI / 2], form: [0.5, 1, 1] }),
      disc(side * 0.69, -0.16, 0, 0.17, 0.03, IVORY, { turn: [0, 0, Math.PI / 2], gloss: 0.8 }),
    ]),
    tube(-0.56, -0.42, 0.16, 0.026, 0.12, STEEL, { turn: [0.9, 0.2, 0], gloss: 1 }),
    tube(-0.4, -0.52, 0.32, 0.026, 0.16, STEEL, { turn: [1.57, 1.1, 0], gloss: 1 }),
    ball(-0.22, -0.52, 0.41, 0.085, POMEGRANATE, { size: [0.11, 0.075, 0.075], gloss: 0.8 }),
  ],
  key: [
    disc(-0.36, 0.36, 0, 0.36, 0.09, SAFFRON, { gloss: 1 }),
    disc(-0.36, 0.36, 0.05, 0.19, 0.06, NIGHT),
    box(0.27, -0.2, 0, 0.5, 0.075, 0.07, SAFFRON, { turn: [0, 0, -0.72], gloss: 1 }),
    box(0.36, -0.5, 0, 0.06, 0.15, 0.06, SAFFRON, { turn: [0, 0, -0.72], gloss: 1 }),
    box(0.55, -0.65, 0, 0.06, 0.12, 0.06, SAFFRON, { turn: [0, 0, -0.72], gloss: 1 }),
    disc(-0.62, 0.02, 0.06, 0.09, 0.03, STEEL, { gloss: 1 }),
    box(-0.6, -0.42, 0.06, 0.25, 0.37, 0.05, POMEGRANATE, { turn: [0, 0, 0.14], gloss: 0.7 }),
    box(-0.56, -0.7, 0.115, 0.23, 0.055, 0.012, IVORY, { turn: [0, 0, 0.14], dye: 3 }),
    disc(-0.61, -0.36, 0.115, 0.13, 0.012, IVORY, { turn: [Math.PI / 2, 0, 0] }),
  ],
  medicine: [
    box(0, -0.12, 0, 0.74, 0.5, 0.26, IVORY, { gloss: 0.7 }),
    box(0, -0.55, 0, 0.75, 0.07, 0.27, LAPIS, { dye: 6 }),
    box(0, 0.35, 0, 0.75, 0.035, 0.27, SKY),
    box(-0.24, 0.45, 0, 0.045, 0.09, 0.06, POMEGRANATE),
    box(0.24, 0.45, 0, 0.045, 0.09, 0.06, POMEGRANATE),
    box(0, 0.55, 0, 0.29, 0.05, 0.075, POMEGRANATE, { gloss: 0.8 }),
    box(0, -0.06, 0.27, 0.3, 0.1, 0.03, POMEGRANATE, { gloss: 0.8 }),
    box(0, -0.06, 0.27, 0.1, 0.3, 0.03, POMEGRANATE, { gloss: 0.8 }),
    ball(0.56, -0.52, 0.42, 0.1, SAFFRON, { size: [0.13, 0.1, 0.1], gloss: 1 }),
    ball(0.72, -0.5, 0.42, 0.1, TURQUOISE, { size: [0.13, 0.1, 0.1], gloss: 1 }),
  ],
  bag: [
    box(0, -0.22, 0, 0.52, 0.52, 0.25, LAPIS, { gloss: 0.5 }),
    box(0, -0.24, 0.255, 0.5, 0.17, 0.012, IVORY, { dye: 4 }),
    box(0, 0.29, 0, 0.53, 0.035, 0.26, SKY),
    ...each([0.14, -0.14], (z) => [
      box(-0.2, 0.46, z, 0.03, 0.17, 0.03, SAFFRON),
      box(0.2, 0.46, z, 0.03, 0.17, 0.03, SAFFRON),
      box(0, 0.64, z, 0.23, 0.032, 0.032, SAFFRON),
    ]),
    ball(-0.24, 0.4, 0, 0.17, POMEGRANATE, { gloss: 0.9 }),
    tube(-0.24, 0.58, 0, 0.05, 0.05, POMEGRANATE, { form: [0.3, 1, 1.5] }),
    tube(0.12, 0.5, 0, 0.1, 0.3, SAND, { form: [0.7, 1, 1], turn: [0, 0, -0.24] }),
    tube(0.32, 0.42, -0.02, 0.09, 0.24, WOOD, { form: [0.7, 1, 1], turn: [0, 0, -0.42] }),
  ],
  phone: [
    box(0, 0, -0.03, 0.43, 0.8, 0.05, IVORY, {
      form: [0.16, 0.3, 1],
      dye: 7,
      turn: [0, 0.2, 0.08],
    }),
    box(0, 0, 0.03, 0.42, 0.79, 0.04, INK, {
      form: [0.16, 0.3, 1],
      turn: [0, 0.2, 0.08],
      gloss: 1,
    }),
    box(0.01, 0.01, 0.075, 0.37, 0.71, 0.012, LAPIS, { turn: [0, 0.2, 0.08], gloss: 0.9 }),
    ball(-0.01, 0.31, 0.12, 0.16, SAND, { size: [0.16, 0.16, 0.05] }),
    ball(-0.01, 0.38, 0.17, 0.07, WOOD, { size: [0.075, 0.075, 0.04] }),
    ...each([-0.2, -0.1, 0, 0.1, 0.2], (x) =>
      box(
        x + 0.02,
        -0.08,
        0.12,
        0.024,
        [0.06, 0.13, 0.18, 0.11, 0.05][Math.round(x * 10) + 2],
        0.016,
        SAFFRON,
      ),
    ),
    disc(-0.13, -0.47, 0.13, 0.11, 0.03, POMEGRANATE, { gloss: 1 }),
    disc(0.19, -0.44, 0.07, 0.11, 0.03, TURQUOISE, { gloss: 1 }),
  ],
  thread: [
    tube(-0.1, -0.5, 0, 0.42, 0.06, WOOD, { gloss: 0.6 }),
    tube(-0.1, 0.5, 0, 0.42, 0.06, WOOD, { gloss: 0.6 }),
    tube(-0.1, 0.57, 0, 0.13, 0.03, INK),
    ...each([-4, -3, -2, -1, 0, 1, 2, 3, 4], (i) =>
      tube(
        -0.1,
        i * 0.098,
        0,
        0.36 - Math.abs(i) * 0.006,
        0.058,
        i % 3 === 0 ? '#ff5478' : POMEGRANATE,
        {
          form: [0.8, 1, 1],
          gloss: 0.7,
        },
      ),
    ),
    box(0.55, 0.02, 0.3, 0.022, 0.6, 0.022, STEEL, {
      turn: [0, 0, -0.42],
      form: [0.5, 1, 1],
      gloss: 1,
    }),
    ball(0.76, 0.49, 0.3, 0.06, STEEL, {
      size: [0.045, 0.09, 0.02],
      turn: [0, 0, -0.42],
      gloss: 1,
    }),
    ...each([0, 1, 2, 3, 4, 5], (i) =>
      ball(0.3 + i * 0.09, 0.3 - Math.sin(i * 0.62) * 0.16 + i * 0.045, 0.3, 0.03, POMEGRANATE, {
        size: [0.062, 0.024, 0.024],
        turn: [0, 0, 0.42 - Math.cos(i * 0.62) * 0.75],
      }),
    ),
  ],
  weather: [
    ball(0.34, 0.32, -0.26, 0.34, SAFFRON, { gloss: 0.9 }),
    ...each([0, 1, 2, 3, 4, 5, 6, 7], (i) =>
      box(
        0.34 + 0.5 * Math.cos(i * 0.785),
        0.32 + 0.5 * Math.sin(i * 0.785),
        -0.26,
        0.08,
        0.032,
        0.032,
        SAFFRON,
        { turn: [0, 0, i * 0.785], form: [0.6, 0.6, 1], gloss: 0.9 },
      ),
    ),
    ball(-0.52, -0.02, 0.05, 0.26, IVORY, { gloss: 0.4 }),
    ball(-0.16, 0.14, 0.08, 0.36, IVORY, { gloss: 0.4 }),
    ball(0.26, 0.0, 0.1, 0.28, IVORY, { gloss: 0.4 }),
    box(-0.13, -0.14, 0.08, 0.6, 0.14, 0.22, IVORY, { form: [0.9, 0.9, 1], gloss: 0.4 }),
    ...each([-0.48, -0.12, 0.24], (x, i) =>
      ball(x, -0.45 - (i % 2) * 0.09, 0.12, 0.06, SKY, {
        size: [0.05, 0.1, 0.05],
        turn: [0, 0, -0.25],
        gloss: 1,
      }),
    ),
  ],
  watch: [
    ...each([-1, 1], (side) => [
      box(0, side * 0.47, -0.04, 0.2, 0.2, 0.04, POMEGRANATE, { turn: [side * 0.22, 0, 0] }),
      box(0, side * 0.74, -0.12, 0.17, 0.16, 0.035, POMEGRANATE, { turn: [side * 0.4, 0, 0] }),
      box(0, side * 0.5, 0.0, 0.05, 0.2, 0.012, IVORY, { turn: [side * 0.22, 0, 0] }),
    ]),
    disc(0, 0, 0, 0.44, 0.09, SAFFRON, { gloss: 1 }),
    disc(0, 0, 0.07, 0.36, 0.05, IVORY),
    disc(0.46, 0, 0, 0.055, 0.05, SAFFRON, { turn: [0, 0, Math.PI / 2], gloss: 1 }),
    ...each([0, 1, 2, 3], (i) =>
      box(0.28 * Math.sin(i * 1.571), 0.28 * Math.cos(i * 1.571), 0.125, 0.02, 0.045, 0.01, LAPIS, {
        turn: [0, 0, -i * 1.571],
      }),
    ),
    box(-0.06, 0.055, 0.13, 0.026, 0.1, 0.012, INK, { turn: [0, 0, 0.85] }),
    box(0.075, 0.07, 0.14, 0.02, 0.13, 0.012, INK, { turn: [0, 0, -0.85] }),
    ball(0, 0, 0.145, 0.035, POMEGRANATE),
  ],
  vase: [
    tube(0, -0.53, 0, 0.2, 0.05, IVORY, { gloss: 0.9 }),
    ball(0, -0.2, 0, 0.37, IVORY, { size: [0.38, 0.35, 0.38], dye: 7, gloss: 1 }),
    tube(0, 0.16, 0, 0.13, 0.12, LAPIS, { form: [0.3, 1, 1.2], gloss: 1 }),
    tube(0, 0.29, 0, 0.19, 0.03, SAFFRON, { gloss: 1 }),
    tube(-0.14, 0.46, 0, 0.018, 0.2, TURQUOISE, { turn: [0, 0, 0.42] }),
    tube(0.13, 0.5, 0, 0.018, 0.24, TURQUOISE, { turn: [0, 0, -0.36] }),
    ball(0.02, 0.42, 0.1, 0.08, TURQUOISE, { size: [0.13, 0.05, 0.05], turn: [0, 0, 0.7] }),
    ...each(
      [
        [-0.26, 0.66, POMEGRANATE],
        [0.24, 0.74, SAFFRON],
      ] as Array<[number, number, string]>,
      ([x, y, color]) => [
        ...each([0, 1, 2, 3, 4], (i) =>
          ball(x + 0.1 * Math.cos(i * 1.257), y + 0.1 * Math.sin(i * 1.257), 0.05, 0.075, color, {
            size: [0.075, 0.075, 0.045],
          }),
        ),
        ball(x, y, 0.1, 0.055, color === SAFFRON ? POMEGRANATE : SAFFRON),
      ],
    ),
  ],
  house: [
    box(0, -0.2, 0, 0.56, 0.36, 0.42, IVORY),
    box(-0.32, 0.33, 0, 0.44, 0.055, 0.52, POMEGRANATE, { turn: [0, 0, 0.66], gloss: 0.6 }),
    box(0.32, 0.33, 0, 0.44, 0.055, 0.52, POMEGRANATE, { turn: [0, 0, -0.66], gloss: 0.6 }),
    ...each([0, 1, 2, 3], (i) => box(0, 0.2 + i * 0.1, 0, 0.46 - i * 0.125, 0.056, 0.41, IVORY)),
    box(0.34, 0.56, -0.12, 0.075, 0.17, 0.075, SAND),
    box(-0.2, -0.3, 0.42, 0.13, 0.25, 0.03, LAPIS, { gloss: 0.6 }),
    ball(-0.12, -0.3, 0.46, 0.025, SAFFRON),
    box(0.24, -0.16, 0.42, 0.16, 0.14, 0.03, SAFFRON, { gloss: 0.8 }),
    box(0.24, -0.16, 0.455, 0.16, 0.014, 0.008, IVORY),
    box(0.24, -0.16, 0.455, 0.014, 0.14, 0.008, IVORY),
    disc(0, 0.3, 0.42, 0.085, 0.02, SKY, { gloss: 1 }),
    box(0, -0.57, 0.08, 0.78, 0.035, 0.6, TURQUOISE),
    ball(0.7, -0.42, 0.34, 0.14, TURQUOISE),
  ],
  rocket: [
    box(0, 0.06, 0, 0.27, 0.5, 0.27, IVORY, {
      form: [0.7, 1, 0.86],
      turn: [0, 0, -0.42],
      gloss: 0.8,
    }),
    ball(0.216, 0.545, 0, 0.2, POMEGRANATE, {
      size: [0.185, 0.27, 0.185],
      turn: [0, 0, -0.42],
      gloss: 0.9,
    }),
    box(-0.075, -0.108, 0, 0.29, 0.09, 0.29, IVORY, {
      form: [0.3, 1, 1],
      turn: [0, 0, -0.42],
      dye: 7,
    }),
    disc(0.07, 0.2, 0.235, 0.12, 0.04, SAFFRON, { gloss: 1 }),
    disc(0.07, 0.2, 0.262, 0.085, 0.04, LAPIS, { gloss: 1 }),
    box(-0.4, -0.18, 0, 0.09, 0.23, 0.035, POMEGRANATE, { turn: [0, 0, -0.85], gloss: 0.8 }),
    box(0.14, -0.43, 0, 0.09, 0.23, 0.035, POMEGRANATE, { turn: [0, 0, 0.05], gloss: 0.8 }),
    tube(-0.19, -0.41, 0, 0.14, 0.05, INK, { turn: [0, 0, -0.42] }),
    ball(-0.27, -0.58, 0, 0.14, SAFFRON, {
      size: [0.13, 0.2, 0.13],
      turn: [0, 0, -0.42],
      gloss: 1,
    }),
    ball(-0.25, -0.54, 0.05, 0.08, IVORY, { size: [0.07, 0.12, 0.1], turn: [0, 0, -0.42] }),
    ...each(
      [
        [-0.62, 0.42, 0.04],
        [0.66, -0.1, 0.05],
        [-0.45, 0.66, 0.028],
      ] as Triple[],
      ([x, y, r]) => ball(x, y, 0.1, r, SAFFRON, { gloss: 1 }),
    ),
  ],
  ring: [
    ...each([...Array(18).keys()], (i) =>
      ball(0.42 * Math.sin(i * 0.349), -0.14 + 0.42 * Math.cos(i * 0.349), 0, 0.09, SAFFRON, {
        size: [0.15, 0.062, 0.1],
        turn: [0, 0, -i * 0.349],
        gloss: 1,
      }),
    ),
    tube(0, 0.35, 0, 0.17, 0.05, SAFFRON, { form: [0.3, 1, 1.3], gloss: 1 }),
    tube(0, 0.47, 0, 0.2, 0.09, POMEGRANATE, { form: [0.12, 1, 1.5], gloss: 1 }),
    tube(0, 0.6, 0, 0.255, 0.045, '#ff5478', { form: [0.12, 1, 0.7], gloss: 1 }),
    ball(0.5, 0.62, 0.1, 0.03, IVORY, { gloss: 1 }),
    ball(-0.44, 0.72, 0.1, 0.022, IVORY, { gloss: 1 }),
  ],
  pan: [
    tube(-0.24, -0.28, 0.1, 0.5, 0.1, INK, { form: [0.3, 1, 1.12], gloss: 0.9 }),
    tube(-0.24, -0.172, 0.1, 0.49, 0.012, '#39427f', { gloss: 0.8 }),
    ball(-0.28, -0.15, 0.12, 0.3, IVORY, { size: [0.34, 0.03, 0.3], gloss: 0.8 }),
    ball(-0.02, -0.15, 0.24, 0.14, IVORY, { size: [0.16, 0.03, 0.15], gloss: 0.8 }),
    ball(-0.27, -0.11, 0.12, 0.13, SAFFRON, { size: [0.14, 0.09, 0.14], gloss: 1 }),
    box(0.56, -0.13, 0.0, 0.3, 0.04, 0.07, POMEGRANATE, {
      form: [0.5, 0.5, 1],
      turn: [0, 0.12, 0.14],
      gloss: 0.8,
    }),
    ball(0.79, -0.09, -0.03, 0.03, STEEL, { gloss: 1 }),
    ...each(
      [
        [-0.42, 0.2],
        [-0.2, 0.32],
        [0.02, 0.2],
      ] as Array<[number, number]>,
      ([x, y]) => [
        ball(x, y, 0.08, 0.04, SKY, { size: [0.028, 0.11, 0.028], turn: [0, 0, 0.35] }),
        ball(x + 0.03, y + 0.17, 0.08, 0.04, SKY, {
          size: [0.024, 0.09, 0.024],
          turn: [0, 0, -0.35],
        }),
      ],
    ),
  ],
  pen: [
    tube(0.06, 0.12, 0, 0.115, 0.42, LAPIS, { turn: [0, 0, -0.66], gloss: 1 }),
    tube(0.335, 0.473, 0, 0.12, 0.05, SAFFRON, { turn: [0, 0, -0.66], gloss: 1 }),
    ball(0.38, 0.53, 0, 0.11, LAPIS, { size: [0.112, 0.09, 0.112], turn: [0, 0, -0.66], gloss: 1 }),
    box(0.35, 0.3, 0.12, 0.024, 0.25, 0.022, SAFFRON, { turn: [0, 0, -0.66], gloss: 1 }),
    tube(-0.215, -0.233, 0, 0.12, 0.035, SAFFRON, { turn: [0, 0, -0.66], gloss: 1 }),
    tube(-0.28, -0.316, 0, 0.1, 0.08, INK, {
      turn: [0, 0, -0.66 + Math.PI],
      form: [0.14, 1, 0.72],
    }),
    tube(-0.372, -0.434, 0, 0.066, 0.085, SAFFRON, {
      turn: [0, 0, -0.66 + Math.PI],
      form: [0.14, 1, 0.1],
      gloss: 1,
    }),
    ...each([0, 1, 2, 3, 4, 5, 6], (i) =>
      ball(-0.3 + i * 0.12, -0.55 + 0.05 * Math.sin(i * 1.8), 0.1, 0.03, POMEGRANATE, {
        size: [0.075, 0.022, 0.022],
        turn: [0, 0, 0.6 * Math.cos(i * 1.8)],
      }),
    ),
  ],
  ship: [
    box(0, -0.3, 0, 0.62, 0.17, 0.25, POMEGRANATE, { form: [0.2, 0.75, 1.3], gloss: 0.7 }),
    box(0, -0.12, 0, 0.8, 0.03, 0.32, IVORY, { form: [0.2, 0.75, 1] }),
    box(0.02, 0.03, 0, 0.46, 0.13, 0.19, IVORY, { gloss: 0.6 }),
    box(0.06, 0.24, 0, 0.3, 0.09, 0.15, IVORY, { gloss: 0.6 }),
    ...each([-0.28, -0.06, 0.16, 0.38], (x) =>
      disc(x, 0.04, 0.19, 0.055, 0.02, LAPIS, { gloss: 1 }),
    ),
    ...each([-0.08, 0.2], (x) => [
      tube(x, 0.48, 0, 0.09, 0.17, LAPIS, { gloss: 0.8 }),
      tube(x, 0.56, 0, 0.094, 0.04, SAFFRON),
    ]),
    ...each([-0.8, -0.4, 0, 0.4, 0.8], (x, i) =>
      ball(x, -0.5, 0.2 - (i % 2) * 0.08, 0.2, i % 2 ? SKY : TURQUOISE, {
        size: [0.27, 0.1, 0.22],
        gloss: 1,
      }),
    ),
  ],
  sheep: [
    ...each(
      [
        [-0.4, 0.02],
        [-0.14, 0.17],
        [0.14, 0.14],
        [-0.3, -0.18],
        [0.0, -0.2],
        [0.24, -0.1],
      ] as Array<[number, number]>,
      ([x, y]) => ball(x, y, 0.13, 0.25, IVORY, { gloss: 0.15 }),
    ),
    ...each(
      [
        [-0.32, 0.05],
        [0.0, 0.1],
        [0.2, -0.05],
      ] as Array<[number, number]>,
      ([x, y]) => ball(x, y, -0.14, 0.27, IVORY, { gloss: 0.15 }),
    ),
    ball(0.56, 0.14, 0.05, 0.2, INK, { size: [0.17, 0.22, 0.16], turn: [0, 0, 0.35], gloss: 0.5 }),
    ball(0.46, 0.34, 0.05, 0.15, IVORY, { size: [0.17, 0.12, 0.16], gloss: 0.15 }),
    ball(0.42, 0.2, 0.24, 0.08, INK, { size: [0.11, 0.045, 0.05], turn: [0, 0.4, 0.5] }),
    ball(0.64, 0.19, 0.19, 0.04, IVORY),
    ball(0.655, 0.19, 0.224, 0.02, INK),
    ...each(
      [
        [-0.34, 0.16],
        [0.18, 0.16],
        [-0.26, -0.18],
        [0.24, -0.16],
      ] as Array<[number, number]>,
      ([x, z]) => tube(x, -0.48, z, 0.055, 0.13, INK),
    ),
  ],
} satisfies Record<SolidName, Part[]>;

/** The GPU gets all parts of a thing at once: five numbers of four for each of them. */
export const MAX_PARTS = 26;

const VERTEX = `#version 300 es
precision highp float;
in vec2 a;
uniform vec4 uParts[${MAX_PARTS * 5}];
uniform vec3 uTurn;
uniform float uAspect, uGrow;
out vec3 n, w, p;
flat out vec3 tint, skin; // colour; gloss, ikat, shadow
const float PI = 3.14159265;

float bent(float c, float m) { return sign(c) * pow(max(abs(c), 1e-5), m); }
mat3 around(vec3 r) {
  vec3 c = cos(r), s = sin(r);
  mat3 x = mat3(1.0, 0.0, 0.0, 0.0, c.x, s.x, 0.0, -s.x, c.x);
  mat3 y = mat3(c.y, 0.0, -s.y, 0.0, 1.0, 0.0, s.y, 0.0, c.y);
  mat3 z = mat3(c.z, s.z, 0.0, -s.z, c.z, 0.0, 0.0, 0.0, 1.0);
  return z * y * x;
}
void main() {
  int part = gl_InstanceID * 5;
  vec3 uAt = uParts[part].xyz, uSize = uParts[part + 1].xyz, uForm = uParts[part + 2].xyz;
  vec3 uSpin = uParts[part + 3].xyz;
  tint = uParts[part + 4].xyz;
  skin = vec3(uParts[part].w, uParts[part + 1].w, uParts[part + 2].w);
  float up = a.y * PI * 0.5, turn_ = a.x * PI;
  vec4 k = vec4(cos(up), sin(up), cos(turn_), sin(turn_));
  float wide = bent(k.x, uForm.x);
  p = vec3(wide * bent(k.z, uForm.y), bent(k.y, uForm.x), wide * bent(k.w, uForm.y));
  float flat_ = bent(k.x, 2.0 - uForm.x);
  vec3 m = vec3(flat_ * bent(k.z, 2.0 - uForm.y), bent(k.y, 2.0 - uForm.x), flat_ * bent(k.w, 2.0 - uForm.y));
  float narrow = mix(1.0, uForm.z, p.y * 0.5 + 0.5);
  m = normalize(m / uSize);
  m.y += (1.0 - uForm.z) * 0.5 * uSize.x / uSize.y * length(m.xz);
  mat3 own = around(uSpin);
  mat3 whole = around(vec3(uTurn.y, 0.0, 0.0)) * around(vec3(0.0, uTurn.x, 0.0));
  vec3 s = own * (vec3(p.x * narrow, p.y, p.z * narrow) * uSize) + uAt;
  w = whole * (s * uGrow);
  n = whole * (own * m);
  float depth = uTurn.z - w.z;
  gl_Position = vec4(w.x * 3.75 / uAspect, w.y * 3.75, depth * 1.02 - 0.3, depth);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 n, w, p;
flat in vec3 tint, skin;
out vec4 color;

vec3 ikat(vec2 k) {
  float x = k.x * skin.y * 0.5, thread = floor(x * 26.0);
  float facing = abs(fract((thread + 0.5) / 26.0) * 2.0 - 1.0);
  float loose = (fract(sin(thread * 127.1) * 43758.5453) - 0.5) * 0.13;
  float y = abs(k.y) + loose;
  float soft = 0.03 + fwidth(k.y);
  vec3 c = vec3(0.13, 0.21, 0.78);
  c = mix(c, vec3(1.0, 0.97, 0.91), smoothstep(facing * 1.02 + soft, facing * 1.02 - soft, y));
  c = mix(c, vec3(1.0, 0.68, 0.1), smoothstep(facing * 0.7 + soft, facing * 0.7 - soft, y));
  c = mix(c, vec3(0.87, 0.1, 0.28), smoothstep(facing * 0.43 + soft, facing * 0.43 - soft, y));
  return mix(c, vec3(0.07, 0.1, 0.42), smoothstep(facing * 0.17 + soft, facing * 0.17 - soft, y));
}
void main() {
  if (skin.z > 0.0) {
    float alpha = skin.z * smoothstep(1.0, 0.1, length(p.xz));
    color = vec4(vec3(0.02, 0.03, 0.17) * alpha, alpha);
    return;
  }
  vec3 base = skin.y > 0.0 ? ikat(p.xy) : tint;
  vec3 view = normalize(vec3(0.0, 0.0, 4.4) - w);
  vec3 normal = normalize(n);
  if (dot(normal, view) < 0.0) normal = -normal;
  vec3 key = normalize(vec3(-0.55, 0.95, 0.75));
  vec3 halfway = normalize(key + view);
  float light = clamp((dot(normal, key) + 0.35) / 1.35, 0.0, 1.0);
  vec3 sky = mix(vec3(0.3, 0.27, 0.56), vec3(0.62, 0.68, 1.0), normal.y * 0.5 + 0.5) * 0.62;
  vec3 c = base * (sky + vec3(1.0, 0.97, 0.9) * light * 0.86);
  float gleam = max(0.0, dot(normal, halfway));
  c += pow(gleam, 48.0) * skin.x * 0.55 + pow(gleam, 9.0) * 0.07;
  float rim = pow(clamp(1.0 - dot(normal, view), 0.0, 1.0), 3.0);
  c += rim * vec3(0.45, 0.54, 1.0) * (0.22 + 0.25 * skin.x);
  color = vec4(c, 1.0);
}`;

const UNIFORMS = ['uParts', 'uTurn', 'uAspect', 'uGrow'] as const;
export type SolidKit = Program<(typeof UNIFORMS)[number]>;

export const prepareSolids = oncePerGpu<SolidKit>(({ gl }) =>
  compile(gl, { vertex: VERTEX, fragment: FRAGMENT, uniforms: UNIFORMS }, [48, 20]),
);

/** "#1e32b4" as the GPU wants it. */
function paintOf(hex: string): Triple {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const NUMBERS = 20; // for one part: five vectors of four

/** Parts as the shader reads them. The first one is only a shadow, as dark as `shadow` says. */
export function packParts(parts: Part[], shadow: number): Float32Array {
  return new Float32Array(
    parts.flatMap((part, i) => [
      ...part.at, part.gloss ?? 0.35,
      ...part.size, part.dye ?? 0,
      ...part.form, i === 0 ? shadow : 0,
      ...(part.turn ?? [0, 0, 0]), 0,
      ...paintOf(part.color), 0,
    ]),
  ); // prettier-ignore
}

const packed = new Map<SolidName, Float32Array>();
function pack(name: SolidName): Float32Array {
  let numbers = packed.get(name);
  if (!numbers) {
    const ground = tube(0, -0.62, 0.05, 1, 0.002, INK, { size: [1.18, 0.002, 0.86] });
    numbers = packParts([ground, ...(SOLIDS[name] as Part[])], 0.42);
    packed.set(name, numbers);
  }
  return numbers;
}

/** Where things stand when nobody turns them. */
const YAW = -0.46;
const PITCH = 0.24;

/** Draws packed parts. More than fit into one drawing are drawn in several. */
export function drawParts(
  gl: WebGL2RenderingContext,
  kit: SolidKit,
  parts: Float32Array,
  view: { yaw: number; pitch: number; grow: number; aspect: number },
): void {
  const { at } = kit;
  kit.use();
  gl.uniform3f(at.uTurn, view.yaw, view.pitch, 4.3 / Math.min(1, view.aspect * 0.86));
  gl.uniform1f(at.uAspect, view.aspect);
  gl.uniform1f(at.uGrow, view.grow);
  gl.enable(gl.DEPTH_TEST);
  for (let from = 0; from < parts.length; from += MAX_PARTS * NUMBERS) {
    const some = parts.subarray(from, from + MAX_PARTS * NUMBERS);
    gl.uniform4fv(at.uParts, some);
    kit.draw(some.length / NUMBERS);
  }
}

/** Lets a thing turn slowly in `host`; the finger can turn it too. */
export function showSolid(
  host: HTMLElement,
  kit: SolidKit,
  name: SolidName,
  options: { still: boolean; onLost: () => void },
): (() => void) | null {
  const gpu = openGpu();
  if (!gpu) return null;
  const pointer = followPointer(host);
  let seconds = 0;
  let yaw = YAW;
  let pitch = PITCH;
  const takeDown = perform(host, gpu, {
    still: options.still,
    onLost: options.onLost,
    isBusy: () => pointer.over || seconds < 1.2,
    paint: ({ elapsed, aspect }) => {
      const dt = elapsed / 1000;
      seconds += dt;
      const swing = 0.42 * Math.sin(seconds * 0.8);
      const toYaw = YAW + (pointer.over ? pointer.x * 0.6 : swing) + pointer.dragX * 0.9;
      const toPitch = PITCH - (pointer.over ? pointer.y * 0.2 : 0);
      const follow = 1 - Math.exp(-dt * 6);
      yaw += (toYaw - yaw) * follow;
      pitch += (toPitch - pitch) * follow;
      // A small hop when it comes alive
      const grow = 1 + 0.09 * Math.exp(-seconds * 4) * Math.sin(seconds * 13);
      drawParts(gpu.gl, kit, pack(name), {
        yaw,
        pitch,
        grow: options.still ? 1 : grow,
        aspect,
      });
    },
  });
  if (!takeDown) {
    pointer.release();
    return null;
  }
  return () => {
    takeDown();
    pointer.release();
  };
}

export function photographSolid(target: HTMLCanvasElement, kit: SolidKit, name: SolidName): void {
  const gpu = openGpu();
  if (!gpu) return;
  photograph(gpu, target, ({ aspect }) =>
    drawParts(gpu.gl, kit, pack(name), { yaw: YAW, pitch: PITCH, grow: 1, aspect }),
  );
}
