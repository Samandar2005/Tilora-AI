/**
 * Pictures for exam questions: small stages with people, built from the same soft blocks as the 3D
 * things. They need no photographs, no licences and only a few kilobytes.
 */
import { openGpu, photograph } from './gpu.ts';
import {
  ball,
  box,
  disc,
  drawParts,
  each,
  INK,
  IVORY,
  LAPIS,
  NIGHT,
  packParts,
  POMEGRANATE,
  SAFFRON,
  SAND,
  SKY,
  STEEL,
  tube,
  TURQUOISE,
  WOOD,
  type Part,
  type SolidKit,
  type Triple,
} from './solids.ts';

const GRASS = '#7cbf6a';
const LEAF = '#3f9d5f';
const ROAD = '#6a719c';
const PAVING = '#d9dcf0';
const PARQUET = '#e3b57c';
const SKIN = '#f2c39b';
const TAN = '#d99f70';
const GREY = '#e9e9f2';

/** A post, an arm or a rail between two points. */
function limb(from: Triple, to: Triple, r: number, color: string): Part {
  const along: Triple = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const length = Math.hypot(...along);
  return tube((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2, r, length / 2, color, {
    turn: [Math.acos(along[1] / length), Math.atan2(along[0], along[2]), 0],
    form: [0.4, 1, 1],
  }); // prettier-ignore
}

/** Puts parts made around the origin somewhere on the stage, turned and made bigger or smaller. */
function put(parts: Part[], x: number, z: number, yaw = 0, scale = 1, y = 0): Part[] {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  return parts.map((part) => {
    const [a, b, g] = part.turn ?? [0, 0, 0];
    // The part's own turn followed by `yaw`, written as three angles again
    const [ca, sa, cb, sb, cg, sg] = [a, b, g].flatMap((angle) => [
      Math.cos(angle),
      Math.sin(angle),
    ]);
    const m = [
      [cg * cb, cg * sb * sa - sg * ca, cg * sb * ca + sg * sa],
      [sg * cb, sg * sb * sa + cg * ca, sg * sb * ca - cg * sa],
      [-sb, cb * sa, cb * ca],
    ];
    const top = m[0].map((value, i) => c * value + s * m[2][i]);
    const low = m[0].map((value, i) => -s * value + c * m[2][i]);
    const turn: Triple = [
      Math.atan2(low[1], low[2]),
      Math.asin(Math.max(-1, Math.min(1, -low[0]))),
      Math.atan2(m[1][0], top[0]),
    ];
    const [px, py, pz] = part.at;
    return {
      ...part,
      at: [x + (px * c + pz * s) * scale, y + py * scale, z + (-px * s + pz * c) * scale],
      size: part.size.map((size) => size * scale) as Triple,
      turn,
    };
  });
}

type Pose = 'stand' | 'walk' | 'run' | 'sit' | 'give' | 'wave' | 'desk' | 'ride';
interface Look {
  shirt: string;
  legs?: string;
  skin?: string;
  hair?: string;
  long?: boolean;
  /** The four-sided cap of Uzbek men. */
  doppi?: boolean;
}

/** Where hands and feet are, left and right; sitting people have knees as well. */
const POSES: Record<Pose, { hands: [Triple, Triple]; feet: [Triple, Triple]; knees?: [Triple, Triple] }> = {
  stand: { hands: [[-0.17, 0.27, 0.03], [0.17, 0.27, 0.03]], feet: [[-0.06, 0.03, 0], [0.06, 0.03, 0]] },
  walk: { hands: [[-0.16, 0.3, -0.1], [0.16, 0.3, 0.12]], feet: [[-0.05, 0.03, 0.12], [0.05, 0.04, -0.12]] },
  run: { hands: [[-0.17, 0.4, -0.15], [0.16, 0.45, 0.17]], feet: [[-0.05, 0.1, 0.2], [0.05, 0.05, -0.18]] },
  give: { hands: [[-0.1, 0.4, 0.22], [0.1, 0.4, 0.22]], feet: [[-0.06, 0.03, 0], [0.06, 0.03, 0]] },
  wave: { hands: [[-0.17, 0.27, 0.03], [0.25, 0.72, 0.05]], feet: [[-0.06, 0.03, 0], [0.06, 0.03, 0]] },
  sit: { hands: [[-0.09, 0.32, 0.17], [0.09, 0.32, 0.17]], knees: [[-0.07, 0.28, 0.2], [0.07, 0.28, 0.2]], feet: [[-0.07, 0.03, 0.2], [0.07, 0.03, 0.2]] },
  desk: { hands: [[-0.08, 0.42, 0.22], [0.08, 0.42, 0.22]], knees: [[-0.07, 0.28, 0.2], [0.07, 0.28, 0.2]], feet: [[-0.07, 0.03, 0.2], [0.07, 0.03, 0.2]] },
  ride: { hands: [[-0.1, 0.45, 0.3], [0.1, 0.45, 0.3]], knees: [[-0.07, 0.24, 0.17], [0.07, 0.17, 0.13]], feet: [[-0.07, 0.02, 0.1], [0.07, -0.06, 0.03]] },
}; // prettier-ignore

/** Somebody about 0.75 high who looks towards the viewer. */
function person(look: Look, pose: Pose = 'stand'): Part[] {
  const { hands, feet, knees } = POSES[pose];
  const { shirt, legs = NIGHT, skin = SKIN, hair = INK } = look;
  const shoulders: [Triple, Triple] = [[-0.1, 0.5, 0], [0.1, 0.5, 0]]; // prettier-ignore
  const hips: [Triple, Triple] = [[-0.05, 0.29, 0], [0.05, 0.29, 0]]; // prettier-ignore
  return [
    tube(0, 0.4, 0, 0.115, 0.15, shirt, { form: [0.45, 1, 0.9] }),
    ball(0, 0.65, 0.005, 0.09, skin, { gloss: 0.3 }),
    ball(0, 0.685, -0.018, 0.09, hair, { size: [0.097, 0.075, 0.095], gloss: 0.4 }),
    ...(look.long
      ? [ball(0, 0.59, -0.055, 0.1, hair, { size: [0.09, 0.13, 0.055], gloss: 0.4 })]
      : []),
    ...(look.doppi ? [box(0, 0.75, -0.01, 0.075, 0.03, 0.075, NIGHT, { dye: 2 })] : []),
    ...hands.map((hand, i) => limb(shoulders[i], hand, 0.034, shirt)),
    ...hands.map((hand) => ball(...hand, 0.037, skin, { gloss: 0.3 })),
    ...feet.flatMap((foot, i) =>
      knees
        ? [limb(hips[i], knees[i], 0.05, legs), limb(knees[i], foot, 0.045, legs)]
        : [limb(hips[i], foot, 0.05, legs)],
    ),
  ];
}

const tree = (x: number, z: number, scale = 1, color = LEAF): Part[] =>
  put(
    [
      tube(0, 0.14, 0, 0.035, 0.15, WOOD),
      ball(0, 0.42, 0, 0.2, color, { size: [0.2, 0.22, 0.2], gloss: 0.2 }),
      ball(0.1, 0.32, 0.06, 0.12, color, { gloss: 0.2 }),
    ],
    x,
    z,
    0,
    scale,
  );
const table = (w: number, d: number, h: number, color: string, legs = color): Part[] => [
  box(0, h, 0, w, 0.022, d, color),
  box(-w * 0.86, h / 2, 0, 0.022, h / 2, d * 0.8, legs),
  box(w * 0.86, h / 2, 0, 0.022, h / 2, d * 0.8, legs),
];
const chair = (color: string): Part[] => [
  box(0, 0.12, -0.01, 0.12, 0.12, 0.11, color),
  box(0, 0.38, -0.13, 0.12, 0.17, 0.018, color),
];
const house = (wall: string, roof: string): Part[] => [
  box(0, 0.17, 0, 0.23, 0.17, 0.19, wall),
  box(0, 0.45, 0, 0.28, 0.12, 0.24, roof, { form: [0.16, 0.16, 0.12] }),
  box(0.07, 0.12, 0.19, 0.05, 0.11, 0.012, WOOD),
  box(-0.1, 0.2, 0.19, 0.055, 0.055, 0.012, SKY, { gloss: 0.9 }),
];
const car = (color: string): Part[] => [
  box(0, 0.12, 0, 0.27, 0.075, 0.13, color, { form: [0.3, 0.3, 1], gloss: 0.9 }),
  box(-0.02, 0.22, 0, 0.16, 0.06, 0.11, SKY, { form: [0.3, 0.3, 0.75], gloss: 1 }),
  ...each([-0.16, 0.16], (x) => disc(x, 0.05, 0.12, 0.055, 0.02, INK)),
];
const laptop: Part[] = [
  box(0, 0.012, 0.03, 0.12, 0.01, 0.08, STEEL),
  box(0, 0.09, -0.06, 0.12, 0.08, 0.008, INK, { turn: [-0.2, 0, 0], gloss: 0.8 }),
  box(0, 0.09, -0.05, 0.105, 0.065, 0.006, SKY, { turn: [-0.2, 0, 0], gloss: 1 }),
];
const parcel = (color = SAND): Part[] => [
  box(0, 0.09, 0, 0.12, 0.09, 0.1, color),
  box(0, 0.09, 0, 0.024, 0.093, 0.103, SAFFRON),
];
const present = (color: string, bow: string): Part[] => [
  box(0, 0.08, 0, 0.09, 0.08, 0.09, color),
  box(0, 0.08, 0, 0.018, 0.084, 0.094, bow),
  ball(0, 0.18, 0, 0.035, bow),
];
const cup = (x: number, y: number, z: number, color = IVORY): Part =>
  tube(x, y + 0.03, z, 0.028, 0.03, color, { form: [0.3, 1, 1.3], gloss: 0.8 });
const sun = ball(0.95, 0.98, -0.75, 0.13, SAFFRON, { gloss: 0 });
const plant = (x: number, z: number): Part[] => [
  tube(x, 0.08, z, 0.07, 0.08, POMEGRANATE, { form: [0.2, 1, 1.25] }),
  ball(x, 0.28, z, 0.12, LEAF, { size: [0.11, 0.15, 0.11], gloss: 0.2 }),
];
const sheep = (): Part[] => [
  ball(0, 0.13, 0, 0.1, IVORY, { size: [0.13, 0.09, 0.09], gloss: 0.1 }),
  ball(0.13, 0.17, 0, 0.045, INK),
  ...each([-0.07, 0.07], (x) => tube(x, 0.03, 0, 0.018, 0.04, INK)),
];

/** The ground everything stands on, and what is behind it. */
type Scene = { ground: string; parts: Part[] };

export const PICTURES = {
  'bus-stop': {
    ground: PAVING,
    parts: [
      box(0, 0.004, 0.42, 1.22, 0.008, 0.38, ROAD),
      ...each([-0.8, 0, 0.8], (x) => box(x, 0.014, 0.44, 0.17, 0.004, 0.016, IVORY)),
      // the shelter
      box(-0.62, 0.86, -0.4, 0.5, 0.025, 0.24, LAPIS),
      ...each([-1.06, -0.18], (x) => box(x, 0.43, -0.58, 0.022, 0.43, 0.022, INK)),
      box(-0.62, 0.5, -0.6, 0.42, 0.28, 0.008, SKY, { gloss: 1 }),
      box(-0.62, 0.2, -0.5, 0.36, 0.022, 0.08, WOOD),
      ...put(person({ shirt: SAFFRON, long: true }), -0.75, -0.24, 0.3, 0.92),
      ...put(person({ shirt: TURQUOISE, legs: INK, skin: TAN }, 'walk'), -0.3, -0.14, 0.9, 0.95),
      ...put(person({ shirt: IVORY, doppi: true, legs: ROAD }), -1.02, -0.1, 0.1, 0.92),
      // the bus
      box(0.62, 0.4, 0.3, 0.56, 0.28, 0.2, POMEGRANATE, { gloss: 0.8 }),
      box(0.62, 0.49, 0.3, 0.565, 0.1, 0.205, SKY, { gloss: 1 }),
      box(0.62, 0.24, 0.3, 0.563, 0.035, 0.204, IVORY, { dye: 6 }),
      ...each([0.28, 0.58, 0.88], (x) => box(x, 0.49, 0.505, 0.018, 0.1, 0.006, POMEGRANATE)),
      ...each([0.26, 0.98], (x) => disc(x, 0.12, 0.47, 0.1, 0.035, INK)),
      box(0.04, 0.49, 0.3, 0.012, 0.1, 0.17, SKY, { gloss: 1 }),
    ],
  },
  cycling: {
    ground: GRASS,
    parts: [
      box(0, 0.004, 0.3, 1.22, 0.008, 0.2, SAND),
      ...tree(-0.92, -0.45, 1.25),
      ...tree(-0.38, -0.62, 1),
      ...tree(0.6, -0.55, 1.35),
      ...tree(1.02, -0.2, 0.9),
      sun,
      // the bicycle, seen from its side
      ...put(
        [
          ...put(person({ shirt: POMEGRANATE, legs: LAPIS }, 'ride'), 0, -0.06, 0, 1, 0.24),
          ...each([-0.25, 0.33], (z) => [
            tube(0, 0.15, z, 0.15, 0.014, INK, { turn: [0, 0, Math.PI / 2] }),
            tube(0, 0.15, z, 0.115, 0.017, IVORY, { turn: [0, 0, Math.PI / 2] }),
          ]),
          limb([0, 0.15, -0.25], [0, 0.42, -0.08], 0.016, SAFFRON),
          limb([0, 0.42, -0.08], [0, 0.44, 0.24], 0.016, SAFFRON),
          limb([0, 0.15, -0.02], [0, 0.44, 0.24], 0.016, SAFFRON),
          limb([0, 0.15, 0.33], [0, 0.58, 0.22], 0.016, STEEL),
          limb([-0.12, 0.6, 0.23], [0.12, 0.6, 0.23], 0.014, INK),
        ],
        0.05,
        0.32,
        1.35,
        1.15,
      ),
      ...each([-0.7, -0.5], (x) => box(x, 0.09, -0.12, 0.018, 0.09, 0.07, INK)),
      box(-0.6, 0.18, -0.12, 0.17, 0.014, 0.08, WOOD),
      box(-0.6, 0.29, -0.2, 0.17, 0.05, 0.014, WOOD),
    ],
  },
  airport: {
    ground: PAVING,
    parts: [
      box(0.35, 0.004, -0.42, 0.88, 0.008, 0.32, ROAD),
      ...each([-0.2, 0.3, 0.8], (x) => box(x, 0.014, -0.42, 0.14, 0.004, 0.018, IVORY)),
      // the tower
      tube(-0.88, 0.4, -0.48, 0.1, 0.4, IVORY, { form: [0.14, 1, 0.8] }),
      tube(-0.88, 0.87, -0.48, 0.13, 0.09, SKY, { form: [0.2, 1, 1.35], gloss: 1 }),
      tube(-0.88, 0.99, -0.48, 0.19, 0.022, POMEGRANATE),
      // the plane
      ...put(
        [
          ball(0, 0, 0, 0.1, IVORY, { size: [0.5, 0.105, 0.105] }),
          box(-0.02, -0.02, 0, 0.1, 0.014, 0.48, LAPIS, { turn: [0, 0.3, 0] }),
          box(-0.42, 0.13, 0, 0.07, 0.12, 0.014, POMEGRANATE, { turn: [0, 0, 0.4] }),
          box(-0.42, 0.04, 0, 0.05, 0.012, 0.17, POMEGRANATE, { turn: [0, 0.3, 0] }),
          ball(0.4, 0.05, 0, 0.05, SKY, { gloss: 1 }),
        ].map((part) => ({ ...part, turn: [part.turn?.[0] ?? 0, part.turn?.[1] ?? 0, (part.turn?.[2] ?? 0) + 0.3] as Triple, at: [part.at[0] * 0.955 - part.at[1] * 0.295, part.at[0] * 0.295 + part.at[1] * 0.955, part.at[2]] as Triple })),
        0.42,
        -0.42,
        0,
        1.05,
        0.78,
      ),
      ...put(person({ shirt: SAFFRON, legs: NIGHT, long: true }, 'wave'), 0.02, 0.36, 0.25, 1.05),
      box(0.42, 0.19, 0.4, 0.12, 0.17, 0.07, POMEGRANATE, { gloss: 0.7 }),
      box(0.42, 0.19, 0.4, 0.124, 0.02, 0.074, IVORY),
      ...each([0.36, 0.48], (x) => box(x, 0.46, 0.4, 0.01, 0.1, 0.01, INK)),
      box(0.42, 0.56, 0.4, 0.07, 0.014, 0.014, INK),
      // the sign
      box(-0.62, 0.34, 0.3, 0.018, 0.34, 0.018, INK),
      box(-0.62, 0.62, 0.32, 0.26, 0.1, 0.02, LAPIS),
      box(-0.67, 0.62, 0.345, 0.11, 0.018, 0.008, IVORY),
      box(-0.52, 0.62, 0.345, 0.05, 0.05, 0.008, IVORY, { form: [0.16, 0.16, 0.1], turn: [0, 0, -1.57] }),
    ],
  },
  'home-study': {
    ground: PARQUET,
    parts: [
      box(0, 0.5, -0.8, 1.2, 0.52, 0.03, SKY, { gloss: 0 }),
      box(-0.55, 0.62, -0.76, 0.26, 0.24, 0.014, IVORY),
      box(-0.55, 0.62, -0.745, 0.22, 0.2, 0.01, NIGHT, { gloss: 0.8 }),
      ball(-0.46, 0.72, -0.73, 0.045, SAFFRON, { size: [0.045, 0.045, 0.01], gloss: 0 }),
      box(0.62, 0.74, -0.7, 0.34, 0.018, 0.1, WOOD),
      ...each([[0.38, POMEGRANATE], [0.46, LAPIS], [0.55, SAFFRON], [0.64, TURQUOISE], [0.72, IVORY]] as Array<[number, string]>, ([x, color], i) => box(x, 0.85 - (i % 2) * 0.012, -0.7, 0.032, 0.1 - (i % 2) * 0.012, 0.07, color)),
      ...put(table(0.5, 0.24, 0.4, WOOD), 0.05, -0.05),
      ...put(laptop, 0.02, -0.08, Math.PI, 1.1, 0.42),
      ...put([...chair(LAPIS), ...person({ shirt: POMEGRANATE, legs: INK }, 'desk')], 0.02, -0.42),
      // lamp, books, cup
      tube(0.42, 0.43, -0.1, 0.06, 0.012, INK),
      limb([0.42, 0.43, -0.1], [0.38, 0.68, -0.1], 0.012, INK),
      tube(0.35, 0.68, -0.08, 0.07, 0.045, SAFFRON, { form: [0.2, 1, 0.5], gloss: 0.9 }),
      ...each([[0, POMEGRANATE], [1, IVORY], [2, LAPIS]] as Array<[number, string]>, ([i, color]) => box(-0.33, 0.442 + i * 0.036, -0.02, 0.1 - i * 0.008, 0.016, 0.075, color, { turn: [0, 0.2 - i * 0.16, 0] })),
      cup(0.24, 0.42, 0.06, TURQUOISE),
      ...plant(-0.98, -0.3),
      tube(0, 0.012, 0.28, 0.6, 0.008, IVORY, { size: [0.7, 0.008, 0.36], dye: 7 }),
    ],
  },
  classroom: {
    ground: PARQUET,
    parts: [
      box(0, 0.5, -0.8, 1.2, 0.52, 0.03, IVORY, { gloss: 0 }),
      box(0.1, 0.6, -0.755, 0.62, 0.28, 0.02, WOOD),
      box(0.1, 0.6, -0.74, 0.58, 0.245, 0.016, '#1f6b52'),
      box(-0.12, 0.7, -0.72, 0.26, 0.014, 0.006, IVORY),
      box(-0.18, 0.61, -0.72, 0.2, 0.014, 0.006, IVORY),
      box(0.44, 0.6, -0.72, 0.09, 0.09, 0.006, SAFFRON, { turn: [0, 0, 0.785] }),
      ...put(person({ shirt: LAPIS, legs: INK, long: true }, 'wave'), -0.72, -0.5, 0.55, 1.12),
      ...each([[-0.52, 0.1, SAFFRON], [0.12, 0.1, POMEGRANATE], [0.76, 0.1, TURQUOISE], [-0.2, 0.62, IVORY], [0.46, 0.62, SKY]] as Array<[number, number, string]>, ([x, z, shirt], i) => [
        box(x, 0.3, z - 0.18, 0.22, 0.02, 0.12, SAND),
        ...each([-0.17, 0.17], (dx) => box(x + dx, 0.15, z - 0.18, 0.014, 0.15, 0.09, WOOD)),
        // pupils from behind
        tube(x, 0.36, z + 0.06, 0.1, 0.14, shirt, { form: [0.45, 1, 0.9] }),
        ball(x, 0.6, z + 0.06, 0.085, i % 2 ? '#4a2c1d' : INK, { gloss: 0.4 }),
        box(x, 0.33, z - 0.17, 0.09, 0.008, 0.06, IVORY),
      ]),
    ],
  },
  interview: {
    ground: PAVING,
    parts: [
      box(0, 0.5, -0.8, 1.2, 0.52, 0.03, SKY, { gloss: 0 }),
      box(0.45, 0.66, -0.76, 0.24, 0.2, 0.014, IVORY),
      box(0.45, 0.66, -0.745, 0.2, 0.16, 0.01, POMEGRANATE, { dye: 2 }),
      disc(-0.5, 0.74, -0.74, 0.13, 0.014, IVORY),
      box(-0.5, 0.78, -0.72, 0.01, 0.05, 0.006, INK),
      box(-0.46, 0.74, -0.72, 0.045, 0.01, 0.006, INK),
      ...put(table(0.3, 0.42, 0.4, WOOD), 0, 0.02),
      ...put([...chair(LAPIS), ...person({ shirt: INK, legs: INK, skin: TAN }, 'desk')], -0.56, 0.02, Math.PI / 2, 1.1),
      ...put([...chair(POMEGRANATE), ...person({ shirt: IVORY, legs: NIGHT, long: true }, 'desk')], 0.56, 0.02, -Math.PI / 2, 1.1),
      ...put(laptop, -0.12, -0.1, -Math.PI / 2, 1, 0.42),
      box(0.12, 0.428, 0.08, 0.085, 0.006, 0.11, IVORY, { turn: [0, 0.2, 0] }),
      cup(-0.04, 0.42, 0.26, SAFFRON),
      cup(0.2, 0.42, -0.2, SAFFRON),
      ...plant(1.02, -0.42),
    ],
  },
  'family-meal': {
    ground: PARQUET,
    parts: [
      box(0, 0.5, -0.8, 1.2, 0.52, 0.03, SAND, { gloss: 0 }),
      box(0, 0.66, -0.76, 0.62, 0.24, 0.014, IVORY, { dye: 5 }),
      tube(0, 0.012, 0.1, 1, 0.008, POMEGRANATE, { size: [1.05, 0.008, 0.62] }),
      tube(0, 0.27, 0.1, 0.46, 0.02, WOOD),
      tube(0, 0.13, 0.1, 0.07, 0.13, WOOD),
      // plov, bread, tea
      tube(0, 0.31, 0.1, 0.2, 0.022, LAPIS, { form: [0.3, 1, 1.2], gloss: 0.9 }),
      ball(0, 0.34, 0.1, 0.15, SAFFRON, { size: [0.16, 0.075, 0.16], gloss: 0.3 }),
      ...each([0, 1, 2], (i) => ball(0.05 * Math.cos(i * 2.1), 0.41, 0.1 + 0.05 * Math.sin(i * 2.1), 0.03, WOOD)),
      ...each([[-0.3, 0.16], [0.27, 0.26]], ([x, z]) => tube(x, 0.305, z, 0.085, 0.014, SAND, { form: [0.5, 1, 1] })),
      ball(0.27, 0.36, -0.06, 0.07, IVORY, { size: [0.075, 0.07, 0.075], gloss: 1 }),
      limb([0.33, 0.35, -0.04], [0.4, 0.41, -0.02], 0.014, IVORY),
      cup(-0.13, 0.29, 0.36),
      cup(0.12, 0.29, 0.38),
      ...put([...chair(LAPIS), ...person({ shirt: TURQUOISE, doppi: true }, 'desk')], -0.66, 0.0, 1.35, 1.05),
      ...put([...chair(LAPIS), ...person({ shirt: POMEGRANATE, long: true }, 'desk')], 0.66, 0.0, -1.35, 1.05),
      ...put([...chair(LAPIS), ...person({ shirt: SAFFRON }, 'desk')], -0.24, -0.46, 0.2, 0.9),
      ...put([...chair(LAPIS), ...person({ shirt: SKY, long: true, hair: '#4a2c1d' }, 'desk')], 0.24, -0.46, -0.2, 0.85),
    ],
  },
  cafe: {
    ground: PAVING,
    parts: [
      box(0, 0.5, -0.8, 1.2, 0.52, 0.03, POMEGRANATE, { gloss: 0 }),
      box(-0.35, 0.62, -0.76, 0.44, 0.24, 0.014, SKY, { gloss: 1 }),
      box(0.62, 0.42, -0.76, 0.2, 0.42, 0.014, WOOD),
      box(0, 1.0, -0.62, 1.0, 0.05, 0.2, IVORY, { dye: 9, turn: [0.5, 0, 0] }),
      ...each([[-0.55, 0.12], [0.62, 0.3]], ([x, z]) => [
        tube(x, 0.36, z, 0.21, 0.018, IVORY, { gloss: 0.8 }),
        tube(x, 0.18, z, 0.022, 0.18, INK),
        tube(x, 0.014, z, 0.12, 0.012, INK),
        cup(x - 0.07, 0.375, z + 0.02, SAFFRON),
        cup(x + 0.08, 0.375, z - 0.05, TURQUOISE),
      ]),
      ...put([...chair(WOOD), ...person({ shirt: LAPIS }, 'sit')], -0.98, 0.12, Math.PI / 2, 1),
      ...put([...chair(WOOD), ...person({ shirt: SAFFRON, long: true }, 'sit')], -0.55, -0.32, 0, 1),
      ...put([...chair(WOOD), ...person({ shirt: TURQUOISE, skin: TAN, long: true }, 'sit')], 1.02, 0.3, -Math.PI / 2, 1),
      // the waiter with a tray
      ...put([...person({ shirt: IVORY, legs: INK }, 'give'), tube(0, 0.43, 0.27, 0.15, 0.01, STEEL, { gloss: 1 }), cup(-0.05, 0.44, 0.26), cup(0.07, 0.44, 0.28)], 0.08, -0.02, 0.35, 1.12),
    ],
  },
  birthday: {
    ground: PARQUET,
    parts: [
      box(0, 0.5, -0.8, 1.2, 0.52, 0.03, SKY, { gloss: 0 }),
      ...each([-0.96, -0.64, -0.32, 0, 0.32, 0.64, 0.96], (x, i) => box(x, 0.88 - 0.06 * Math.cos(x * 1.6), -0.75, 0.1, 0.075, 0.01, [SAFFRON, POMEGRANATE, LAPIS][i % 3], { form: [0.16, 0.16, 0.05], turn: [0, 0, Math.PI] })),
      ...put(table(0.42, 0.26, 0.36, IVORY, WOOD), 0, 0.12),
      tube(0, 0.42, 0.12, 0.17, 0.05, POMEGRANATE, { gloss: 0.7 }),
      tube(0, 0.51, 0.12, 0.12, 0.045, IVORY, { dye: 6 }),
      ...each([-0.05, 0, 0.05], (x) => [
        tube(x, 0.6, 0.12, 0.01, 0.045, LAPIS),
        ball(x, 0.665, 0.12, 0.018, SAFFRON, { size: [0.014, 0.024, 0.014], gloss: 0 }),
      ]),
      ...put(present(LAPIS, SAFFRON), -0.3, 0.16, 0.3, 1, 0.38),
      ...put(present(TURQUOISE, IVORY), 0.52, 0.56, -0.3, 1.5),
      ...put(present(SAFFRON, POMEGRANATE), 0.86, 0.44, 0.2, 1.1),
      ...put(person({ shirt: SAFFRON, long: true }, 'give'), 0, -0.34, 0, 1.08),
      ...put(person({ shirt: LAPIS, skin: TAN }, 'wave'), -0.7, -0.08, 0.7, 1.08),
      ...put(person({ shirt: POMEGRANATE, long: true, hair: '#4a2c1d' }, 'wave'), 0.68, -0.14, -0.6, 1.02),
      ...each([[-1.02, 0.92, POMEGRANATE], [-0.86, 1.06, SAFFRON], [1.0, 0.95, LAPIS]] as Array<[number, number, string]>, ([x, y, color]) => [
        ball(x, y, -0.3, 0.12, color, { size: [0.115, 0.14, 0.115], gloss: 1 }),
        limb([x, y - 0.14, -0.3], [x * 0.98, 0.1, -0.3], 0.005, INK),
      ]),
    ],
  },
  market: {
    ground: SAND,
    parts: [
      ...each([-0.82, 0.82], (x) => [box(x, 0.6, -0.34, 0.024, 0.6, 0.024, WOOD), box(x, 0.56, 0.24, 0.024, 0.56, 0.024, WOOD)]),
      box(0, 1.18, -0.05, 0.92, 0.03, 0.4, IVORY, { dye: 7, turn: [0.12, 0, 0] }),
      box(0, 0.2, 0.14, 0.8, 0.2, 0.2, WOOD),
      box(0, 0.42, 0.14, 0.84, 0.024, 0.24, SAND, { turn: [0.12, 0, 0] }),
      ...each([[-0.6, POMEGRANATE], [-0.2, SAFFRON], [0.2, LEAF], [0.6, '#f08a2c']] as Array<[number, string]>, ([x, color]) => [
        ...each([[-0.09, 0.06], [0.09, 0.06], [0, 0.1], [-0.09, 0.22], [0.09, 0.22]], ([dx, z]) => ball(x + dx, 0.5 - (z - 0.14) * 0.12, z, 0.068, color)),
        ball(x, 0.59, 0.14, 0.066, color),
      ]),
      ...put(person({ shirt: LAPIS, doppi: true, skin: TAN }, 'give'), -0.1, -0.2, 0.15, 1.2),
      ...put(person({ shirt: TURQUOISE, legs: POMEGRANATE, long: true }, 'give'), 0.5, 0.68, Math.PI - 0.35, 1.05),
      ...each([[-0.95, 0.62], [-0.62, 0.66]], ([x, z], i) => [
        tube(x, 0.09, z, 0.13, 0.09, WOOD, { form: [0.2, 1, 1.25] }),
        ball(x, 0.2, z, 0.12, i ? SAFFRON : LEAF, { size: [0.13, 0.07, 0.13] }),
      ]),
    ],
  },
  'online-shopping': {
    ground: PARQUET,
    parts: [
      box(0, 0.5, -0.8, 1.2, 0.52, 0.03, SAND, { gloss: 0 }),
      box(0.62, 0.64, -0.76, 0.26, 0.24, 0.014, IVORY),
      box(0.62, 0.64, -0.745, 0.22, 0.2, 0.01, SKY, { gloss: 0.9 }),
      tube(0, 0.012, 0.2, 1, 0.008, IVORY, { size: [1, 0.008, 0.5], dye: 8 }),
      // the sofa
      box(-0.2, 0.14, -0.42, 0.66, 0.13, 0.24, LAPIS, { form: [0.3, 0.3, 1] }),
      box(-0.2, 0.42, -0.62, 0.66, 0.2, 0.08, LAPIS, { form: [0.3, 0.3, 1] }),
      ...each([-0.86, 0.46], (x) => box(x, 0.26, -0.42, 0.08, 0.2, 0.24, NIGHT, { form: [0.4, 0.4, 1] })),
      box(-0.62, 0.4, -0.5, 0.13, 0.12, 0.05, SAFFRON, { form: [0.5, 0.5, 1], turn: [-0.3, 0, 0.15] }),
      ...put(person({ shirt: POMEGRANATE, legs: INK, long: true }, 'desk'), -0.1, -0.36, 0.1, 1.12, 0.02),
      ...put(laptop, -0.08, -0.1, Math.PI + 0.1, 1.15, 0.36),
      ...put(parcel(), 0.62, 0.2, 0.3, 1.25),
      ...put(parcel('#e9c08a'), 0.66, 0.2, -0.1, 0.95, 0.225),
      ...put(parcel(), 0.98, 0.42, -0.2, 0.9),
      ...put(parcel('#e9c08a'), -0.72, 0.42, 0.5, 1),
      tube(1.0, 0.45, -0.55, 0.016, 0.45, INK),
      tube(1.0, 0.92, -0.55, 0.13, 0.09, SAFFRON, { form: [0.2, 1, 0.65], gloss: 0.8 }),
    ],
  },
  helping: {
    ground: PAVING,
    parts: [
      box(0, 0.004, 0.18, 1.22, 0.008, 0.42, ROAD),
      ...each([-0.72, -0.42, -0.12, 0.18, 0.48], (x) => box(x, 0.016, 0.18, 0.09, 0.004, 0.36, IVORY)),
      ...tree(-0.96, -0.55, 1.2),
      ...tree(-0.45, -0.68, 0.95),
      box(0.62, 0.34, -0.66, 0.36, 0.34, 0.13, SAND),
      ...each([0.42, 0.62, 0.82], (x) => box(x, 0.42, -0.525, 0.055, 0.09, 0.012, SKY, { gloss: 0.9 })),
      box(0.62, 0.7, -0.66, 0.4, 0.03, 0.17, POMEGRANATE),
      ...put(car(LAPIS), 0.96, 0.24, Math.PI / 2, 1),
      // an old man with a stick, a young woman with his bags
      ...put([...person({ shirt: IVORY, legs: ROAD, hair: GREY, doppi: true, skin: TAN }, 'walk'), limb([0.18, 0.32, 0.14], [0.2, 0.02, 0.22], 0.014, WOOD)], -0.42, 0.26, 0.35, 1.05),
      ...put([...person({ shirt: SAFFRON, legs: LAPIS, long: true }, 'walk'), ...each([[-0.17, -0.1], [0.17, 0.12]], ([x, z]) => box(x, 0.17, z, 0.07, 0.09, 0.05, x < 0 ? POMEGRANATE : TURQUOISE))], 0.1, 0.24, 0.35, 1.1),
    ],
  },
  football: {
    ground: GRASS,
    parts: [
      ...each([-0.8, 0, 0.8], (x) => box(x, 0.004, 0, 0.2, 0.006, 0.8, '#8dcb78')),
      tube(0, 0.01, 0.1, 0.36, 0.004, IVORY),
      tube(0, 0.012, 0.1, 0.33, 0.004, GRASS),
      // the goal
      ...each([-0.32, 0.32], (x) => box(x + 0.4, 0.24, -0.66, 0.018, 0.24, 0.018, IVORY)),
      box(0.4, 0.48, -0.66, 0.34, 0.018, 0.018, IVORY),
      ...each([-0.16, 0, 0.16], (x) => box(x + 0.4, 0.24, -0.7, 0.004, 0.22, 0.004, IVORY)),
      ...each([0.14, 0.3], (y) => box(0.4, y, -0.7, 0.3, 0.004, 0.004, IVORY)),
      sun,
      ...tree(-0.98, -0.6, 1.1),
      ...tree(-0.6, -0.72, 0.85),
      ball(0.12, 0.08, 0.42, 0.075, IVORY, { gloss: 0.8 }),
      ball(0.13, 0.09, 0.48, 0.03, INK),
      ...put(person({ shirt: POMEGRANATE, legs: IVORY }, 'run'), -0.3, 0.36, 1.2, 0.98),
      ...put(person({ shirt: LAPIS, legs: IVORY, skin: TAN }, 'run'), 0.62, 0.3, -1.0, 0.98),
      ...put(person({ shirt: POMEGRANATE, legs: IVORY, hair: '#4a2c1d' }, 'run'), -0.74, -0.08, 0.8, 0.92),
      ...put(person({ shirt: SAFFRON, legs: INK }, 'wave'), 0.4, -0.5, 0, 0.88),
    ],
  },
  'video-games': {
    ground: PARQUET,
    parts: [
      box(0, 0.5, -0.8, 1.2, 0.52, 0.03, NIGHT, { gloss: 0 }),
      // the screen, seen a little from the side
      ...put([
        box(0, 0.62, 0, 0.42, 0.26, 0.03, INK, { gloss: 0.8 }),
        box(0, 0.62, 0.03, 0.385, 0.225, 0.01, SKY, { gloss: 0.5 }),
        ball(0.2, 0.74, 0.045, 0.05, SAFFRON, { size: [0.05, 0.05, 0.008], gloss: 0 }),
        box(-0.12, 0.45, 0.045, 0.26, 0.05, 0.008, LEAF),
        box(0.2, 0.5, 0.045, 0.07, 0.09, 0.008, POMEGRANATE),
        ball(-0.1, 0.56, 0.05, 0.05, POMEGRANATE, { size: [0.05, 0.05, 0.01] }),
        box(0, 0.17, 0, 0.46, 0.15, 0.12, WOOD),
      ], -0.62, -0.5, 0.75),
      tube(0.1, 0.012, 0.16, 1, 0.008, POMEGRANATE, { size: [0.8, 0.008, 0.5] }),
      // the sofa and the player
      ...put([
        box(0, 0.14, 0, 0.42, 0.13, 0.22, TURQUOISE, { form: [0.3, 0.3, 1] }),
        box(0, 0.4, -0.2, 0.42, 0.2, 0.08, TURQUOISE, { form: [0.3, 0.3, 1] }),
        ...each([-0.46, 0.46], (x) => box(x, 0.25, 0, 0.07, 0.19, 0.22, '#0e8b90', { form: [0.4, 0.4, 1] })),
        ...put(person({ shirt: SAFFRON, legs: INK }, 'desk'), 0, 0.04, 0, 1.1, 0.02),
        box(0, 0.49, 0.29, 0.1, 0.028, 0.045, IVORY, { form: [0.5, 0.5, 1] }),
        ...each([-0.06, 0.06], (x) => ball(x, 0.52, 0.29, 0.018, POMEGRANATE)),
      ], 0.56, -0.04, -1.0, 1.05),
      ...put(table(0.17, 0.13, 0.2, WOOD), 0.12, 0.62),
      cup(0.06, 0.22, 0.62, POMEGRANATE),
      ball(0.18, 0.25, 0.62, 0.05, SAFFRON, { size: [0.07, 0.035, 0.07] }),
    ],
  },
  stage: {
    ground: INK,
    parts: [
      box(0, 0.12, -0.36, 1.0, 0.12, 0.38, WOOD),
      box(0, 0.68, -0.76, 1.1, 0.5, 0.03, NIGHT, { gloss: 0 }),
      ...each([-0.86, 0.86], (x) => [
        box(x, 0.7, -0.62, 0.22, 0.48, 0.05, POMEGRANATE, { form: [0.3, 0.5, 1] }),
        box(x, 0.7, -0.56, 0.05, 0.47, 0.04, '#b0143a', { form: [0.3, 0.5, 1] }),
      ]),
      box(0, 1.12, -0.6, 1.1, 0.07, 0.08, IVORY, { dye: 11 }),
      tube(0, 0.248, -0.3, 0.34, 0.004, SAFFRON, { gloss: 0 }),
      ...put(person({ shirt: IVORY, legs: LAPIS, long: true }, 'wave'), 0, -0.34, 0.1, 1.15, 0.24),
      limb([0.02, 0.25, -0.12], [0.0, 0.86, -0.16], 0.012, STEEL),
      ball(0, 0.88, -0.17, 0.035, INK, { gloss: 1 }),
      tube(0.02, 0.25, -0.12, 0.07, 0.01, STEEL),
      // people from behind
      ...each([-0.9, -0.52, -0.14, 0.24, 0.62, 1.0], (x, i) => [
        tube(x, 0.14, 0.4 + (i % 2) * 0.1, 0.11, 0.14, [LAPIS, SAFFRON, TURQUOISE, POMEGRANATE, SKY, IVORY][i], { form: [0.45, 1, 0.9] }),
        ball(x, 0.38, 0.4 + (i % 2) * 0.1, 0.09, i % 3 === 1 ? '#4a2c1d' : NIGHT, { gloss: 0.4 }),
      ]),
    ],
  },
  village: {
    ground: GRASS,
    parts: [
      ball(-0.55, -0.1, -0.85, 0.6, '#5fae63', { size: [0.8, 0.55, 0.3], gloss: 0 }),
      ball(0.6, -0.1, -0.9, 0.6, '#4f9d62', { size: [0.75, 0.75, 0.25], gloss: 0 }),
      sun,
      box(0.1, 0.004, 0.3, 0.16, 0.006, 0.55, SAND, { turn: [0, 0.35, 0] }),
      ...put(house(IVORY, POMEGRANATE), -0.62, -0.18, 0.25, 1.15),
      ...put(house(SAND, LAPIS), 0.1, -0.36, -0.1, 1),
      ...put(house(IVORY, SAFFRON), 0.8, -0.2, -0.3, 1.05),
      ...tree(-1.04, 0.16, 0.95),
      ...tree(0.45, 0.0, 0.8, '#58b06a'),
      ...tree(1.08, 0.3, 0.9),
      ...put(sheep(), -0.42, 0.5, 0.4, 1.1),
      ...put(sheep(), -0.8, 0.58, 2.6, 1),
      ...put(sheep(), -0.6, 0.3, 0.1, 0.85),
      ...each([0.42, 0.62, 0.82, 1.02], (x) => box(x, 0.09, 0.62, 0.014, 0.09, 0.014, WOOD)),
      ...each([0.07, 0.14], (y) => box(0.72, y, 0.62, 0.32, 0.01, 0.01, WOOD)),
    ],
  },
  city: {
    ground: PAVING,
    parts: [
      ...each([[-0.95, 0.52, SKY, 3], [-0.52, 0.38, SAFFRON, 2], [-0.06, 0.62, LAPIS, 4], [0.42, 0.44, IVORY, 3], [0.9, 0.56, TURQUOISE, 3]] as Array<[number, number, string, number]>, ([x, h, color, rows]) => [
        box(x, h, -0.55, 0.2, h, 0.17, color, { gloss: 0.7 }),
        ...each(Array.from({ length: rows }, (_, i) => i), (i) => box(x, h * 2 - 0.12 - i * 0.2, -0.375, 0.15, 0.045, 0.012, color === IVORY || color === SAFFRON ? NIGHT : IVORY, { gloss: 1 })),
      ]),
      box(0, 0.004, 0.24, 1.22, 0.008, 0.28, ROAD),
      ...each([-0.8, -0.3, 0.2, 0.7], (x) => box(x, 0.016, 0.24, 0.12, 0.004, 0.014, IVORY)),
      ...put(car(POMEGRANATE), -0.62, 0.38, 0, 1),
      ...put(car(SAFFRON), 0.36, 0.38, 0, 1),
      ...put(car(IVORY), 0.02, 0.1, Math.PI, 0.95),
      box(0.98, 0.3, 0.6, 0.016, 0.3, 0.016, INK),
      box(0.98, 0.62, 0.6, 0.045, 0.11, 0.035, INK),
      ...each([[0.69, POMEGRANATE], [0.62, SAFFRON], [0.55, LEAF]] as Array<[number, string]>, ([y, color]) => ball(0.98, y, 0.635, 0.024, color)),
      ...put(person({ shirt: TURQUOISE }, 'walk'), -0.2, 0.68, 1.4, 0.72),
      ...put(person({ shirt: POMEGRANATE, long: true }, 'walk'), 0.32, 0.7, -1.4, 0.72),
    ],
  },
  planting: {
    ground: GRASS,
    parts: [
      sun,
      ball(-0.7, -0.1, -0.85, 0.6, '#5fae63', { size: [0.7, 0.45, 0.25], gloss: 0 }),
      ...put(house(IVORY, LAPIS), 0.7, -0.6, -0.2, 1),
      // young trees in fresh earth
      ...each([[-0.78, 0.36], [0.02, 0.44], [0.86, 0.3]], ([x, z], i) => [
        ball(x, 0.02, z, 0.13, '#8a5a35', { size: [0.17, 0.05, 0.14], gloss: 0 }),
        limb([x, 0.03, z], [x + 0.01, 0.42, z], 0.014, WOOD),
        ball(x + 0.01, 0.46, z, 0.1, i === 1 ? '#58b06a' : LEAF, { size: [0.1, 0.12, 0.1], gloss: 0.2 }),
      ]),
      ...put([...person({ shirt: SAFFRON, legs: LAPIS }, 'give'), limb([0.02, 0.62, 0.2], [0.06, 0.08, 0.3], 0.014, WOOD), box(0.065, 0.06, 0.31, 0.05, 0.07, 0.01, STEEL, { gloss: 1 })], -0.4, 0.12, 0.6, 1.08),
      ...put([
        ...person({ shirt: POMEGRANATE, legs: INK, long: true }, 'give'),
        tube(0, 0.36, 0.27, 0.07, 0.065, TURQUOISE, { gloss: 0.8 }),
        limb([0, 0.34, 0.33], [0, 0.42, 0.45], 0.014, TURQUOISE),
      ], 0.46, 0.14, -0.75, 1.05),
      ...put(person({ shirt: IVORY, legs: ROAD, doppi: true, skin: TAN, hair: GREY }), 0.02, -0.18, 0.05, 1.08),
    ],
  },
} satisfies Record<string, Scene>; // prettier-ignore

export type PictureName = keyof typeof PICTURES;

/** How high the ground lies on the picture. */
const FLOOR = -0.4;
/** Parts are cut off here, so that a picture never costs more than a few drawings. */
export const MAX_PICTURE_PARTS = 104;

const packed = new Map<PictureName, Float32Array>();
function pack(name: PictureName): Float32Array {
  let numbers = packed.get(name);
  if (!numbers) {
    const { ground, parts }: Scene = PICTURES[name];
    const stage: Part[] = [
      tube(0, -0.17, 0.03, 1, 0.002, INK, { size: [1.6, 0.002, 1.2] }),
      box(0, -0.075, 0, 1.25, 0.075, 0.88, ground, { form: [0.2, 0.22, 1], gloss: 0.1 }),
      box(0, -0.12, 0, 1.262, 0.035, 0.892, IVORY, { form: [0.2, 0.22, 1], dye: 14 }),
    ];
    numbers = packParts(put([...stage, ...parts], 0, 0, 0, 0.94, FLOOR), 0.5);
    packed.set(name, numbers);
  }
  return numbers;
}

export function photographPicture(
  target: HTMLCanvasElement,
  kit: SolidKit,
  name: PictureName,
): void {
  const gpu = openGpu();
  if (!gpu) return;
  photograph(gpu, target, ({ aspect }) =>
    drawParts(gpu.gl, kit, pack(name), { yaw: -0.3, pitch: 0.36, grow: 1, aspect }),
  );
}
