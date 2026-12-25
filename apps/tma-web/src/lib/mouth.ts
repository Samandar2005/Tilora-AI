/**
 * A mouth in 3D that shows how a sound is made: lips, teeth and tongue on a plaster cast, like the
 * ones sculptors study. Everything is computed on the GPU from a few numbers per sound.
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

export interface MouthPose {
  /** How far the jaw drops, 0..1. */
  open: number;
  /** Lips pulled sideways as in a smile. */
  wide: number;
  /** Lips pushed forward into a ring. */
  round: number;
  /** Lower lip raised to the upper teeth. */
  tuck: number;
  /** Tongue: how far its tip comes forward (1 is between the teeth), its height, and its back. */
  tongue: [forward: number, tip: number, back: number];
  /** Air that can be felt on the hand. */
  air: number;
  /** Vibration of the vocal cords. */
  voice: number;
}

const REST: MouthPose = {
  open: 0.1, wide: 0, round: 0, tuck: 0, tongue: [0.1, -0.1, 0], air: 0, voice: 0,
}; // prettier-ignore

/** What to do for each of the 12 sounds. Pairs that learners confuse have two poses. */
const POSES: Record<number, Array<Partial<MouthPose> & { hold?: number }>> = {
  1: [{ open: 0.3, wide: 0.15, tongue: [1, 0.12, -0.1], air: 1 }],
  2: [{ open: 0.3, wide: 0.15, tongue: [1, 0.12, -0.1], air: 0.3, voice: 1 }],
  3: [
    { open: 0.3, round: 1, tongue: [0, -0.2, 0.8], voice: 1 },
    { open: 0.2, wide: 0.1, tuck: 1, tongue: [0.1, -0.2, 0], voice: 1, air: 0.3 },
  ],
  4: [{ open: 0.55, wide: 0.05, tongue: [0.1, -0.3, 0], air: 0.8 }],
  5: [
    { open: 0, round: 0.1, tongue: [0, -0.2, 0], hold: 0.5, air: 0 },
    { open: 0.2, wide: 0.1, tuck: 1, tongue: [0.1, -0.2, 0], air: 1 },
  ],
  6: [{ open: 0.4, round: 0.5, tongue: [0.1, 0.75, 0.4], voice: 1 }],
  7: [{ open: 0.32, wide: 0.25, tongue: [0.55, 0.85, 0], voice: 1 }],
  8: [{ open: 0.42, wide: 0.2, tongue: [0.25, -0.4, 1], voice: 1 }],
  9: [
    { open: 1, wide: 0.5, tongue: [0.5, -0.35, -0.1], voice: 1 },
    { open: 0.55, wide: 0.35, tongue: [0.45, -0.1, 0.2], voice: 1 },
  ],
  10: [
    { open: 0.36, wide: 0.25, tongue: [0.4, 0, 0.5], voice: 1 },
    { open: 0.24, wide: 1, tongue: [0.5, 0.1, 0.8], voice: 1 },
  ],
  11: [
    { open: 0.2, wide: 0.1, voice: 0.4, hold: 0.35 },
    { open: 0.9, wide: 0.4, voice: 1, hold: 0.7 },
    { open: 0.25, round: 0.4, voice: 0.4, hold: 0.35 },
    { open: 0.2, voice: 0.3, hold: 0.35 },
  ],
  12: [{ open: 0.34, tongue: [0.2, -0.1, 0.1], voice: 0.6, hold: 0.5 }],
};

const posesOf = (ruleId: number) => POSES[ruleId] ?? POSES[12];
/** How many positions a sound has; the learner can switch between the two of a pair. */
export const poseCount = (ruleId: number): number => (ruleId === 11 ? 1 : posesOf(ruleId).length);
export const isVoiced = (ruleId: number, pose = 0): boolean =>
  (posesOf(ruleId)[pose]?.voice ?? 0) > 0.2;

const COMMON = `
uniform vec4 uLips;     // open, wide, round, tuck
uniform vec4 uTongue;   // forward, tip, back, jaw
uniform vec4 uAir;      // air, voice, time, part
`;

const VERTEX = `#version 300 es
precision highp float;
in vec2 a;
uniform vec3 uTurn;     // yaw, pitch, distance
uniform float uAspect;
${COMMON}
out vec3 n, w, s;
out vec2 q;
const float PI = 3.14159265;

float bell(float x, float width) { x /= width; return exp(-x * x); }

// Edge of the opening (r = 0) and of the red of the lips (r = 1), around the mouth
vec2 rim(float angle, float r) {
  float c = cos(angle), v = sin(angle);
  float open = uLips.x, wide = uLips.y, ring = uLips.z, tuck = uLips.w;
  float halfW = 0.5 * (1.0 + 0.26 * wide - 0.52 * ring);
  float lens = mix(sign(v) * pow(abs(v), 1.35), v, clamp(ring + open * 0.6, 0.0, 1.0));
  float up = 0.13 * open + 0.06 * ring * open + 0.07 * wide * (0.35 + open) + 0.11 * tuck;
  float down = 0.52 * open * (1.0 - 0.25 * ring);
  vec2 inner = vec2(halfW * c, lens * (v > 0.0 ? up : down));
  inner.y += tuck * (v > 0.0 ? 0.0 : down + 0.035) * abs(v);
  float x = inner.x / halfW;
  float bow = 1.0 - 0.3 * bell(x, 0.17) + 0.12 * bell(abs(x) - 0.3, 0.2);
  float thick = v > 0.0 ? 0.17 * bow * (1.0 - 0.28 * wide) : 0.225 * (1.0 - 0.22 * wide) * (1.0 - 0.45 * tuck);
  float plump = pow(max(0.0, 1.0 - x * x), 0.62) + 0.2 * ring;
  vec2 outer = inner + vec2(c * (0.085 + 0.05 * ring), sign(v) * thick * min(1.0, plump) * smoothstep(0.0, 0.12, abs(v)));
  return mix(inner, outer, r);
}
float relief(vec2 p) {
  float open = uLips.x;
  float chin = -0.8 - 0.22 * open;
  float z = 0.1 * bell(p.x, 0.85) * bell(p.y + 0.05, 0.75);
  z += 0.17 * bell(p.x, 0.36) * bell(p.y - chin, 0.24);
  z -= 0.07 * bell(p.x, 0.4) * bell(p.y - chin - 0.33, 0.1);
  float above = bell(p.y - 0.36, 0.2);
  z += (0.022 * (bell(p.x - 0.095, 0.06) + bell(p.x + 0.095, 0.06)) - 0.03 * bell(p.x, 0.06)) * above;
  z += 0.09 * uLips.y * (bell(abs(p.x) - 0.82, 0.13) * bell(p.y - 0.08, 0.3) - 0.8 * bell(abs(p.x) - 0.69, 0.05) * bell(p.y - 0.02, 0.2));
  z += 0.0065 * uAir.y * sin(length(p) * 27.0 - uAir.z * 24.0) * smoothstep(0.55, 0.8, length(p));
  return z;
}
vec3 skin(vec2 k) {
  float angle = k.x * PI;
  float v = k.y * 1.5 + 0.5;               // -1..0 inside, 0..1 lips, 1..2 plaster
  float push = uLips.z * 0.2;
  if (v < 0.0) {
    vec2 edge = rim(angle, 0.0);
    return vec3(edge * (1.0 + 0.18 * -v), -0.02 + push - 0.26 * -v);
  }
  if (v < 1.0) {
    vec2 p = rim(angle, v);
    float tuck = uLips.w * max(0.0, -sin(angle));
    float bulge = pow(sin(PI * clamp(v * 0.86 + 0.07, 0.0, 1.0)), 0.75);
    float side = smoothstep(1.0, 0.72, abs(cos(angle)));
    return vec3(p, mix(-0.02, relief(p), v) + push * (1.0 - v * 0.4) + bulge * (0.07 + 0.1 * side) * (1.0 - 0.45 * tuck) - 0.1 * tuck * (1.0 - v));
  }
  float t = v - 1.0;
  vec2 start = rim(angle, 1.0);
  vec2 d = vec2(cos(angle), sin(angle));
  float corner = pow(pow(abs(d.x) / 0.98, 4.5) + pow(abs(d.y) / 1.02, 4.5), -0.2222);
  vec2 border = d * corner + vec2(0.0, -0.2);
  float spread = min(1.0, t / 0.8);
  vec2 p = mix(start, border, pow(spread, 1.25));
  float flat_ = smoothstep(1.0, 0.72, spread);
  float z = relief(p) * flat_ + push * 0.6 * pow(1.0 - spread, 3.0);
  if (t > 0.8) { float side = (t - 0.8) / 0.2; p += d * 0.03 * sin(side * PI * 0.5); z = -0.3 * side * side; }
  return vec3(p, z);
}
vec3 teeth(vec2 k, float row) {
  float across = k.x * 1.25;
  float at = across * 4.0;
  float tooth = abs(fract(at) * 2.0 - 1.0);
  float arch = across * across;
  float crown = k.y * 0.5 + 0.5;           // 0 gum, 0.6 biting edge, 1 back
  float front = smoothstep(0.0, 0.62, crown);
  float back = smoothstep(0.62, 1.0, crown);
  float size = (row > 0.0 ? 0.21 : 0.17) * (1.0 - 0.16 * smoothstep(0.2, 0.9, abs(across)));
  float y = row * (0.2 - size * front - 0.012 * (1.0 - pow(tooth, 6.0)) * front + size * 0.8 * back);
  float z = -0.1 - 0.42 * arch + 0.028 * (1.0 - pow(tooth, 5.0)) * (1.0 - back) - 0.1 * back - 0.03 * (1.0 - front);
  float jaw = row < 0.0 ? -0.02 - uTongue.w * 0.43 : 0.015;
  return vec3(0.44 * sin(across * 1.15), y + jaw, z);
}
vec3 tongue(vec2 k) {
  float along = k.y * 0.5 + 0.5;           // 0 root, 1 tip
  float angle = k.x * PI;
  float jaw = uTongue.w * 0.36;
  float forward = uTongue.x, tip = uTongue.y, back = uTongue.z;
  float z = mix(-1.0, -0.36 + 0.6 * forward, along);
  float bed = -0.24 - jaw * (1.0 - 0.5 * forward);
  float y = bed + 0.14 * back * bell(along - 0.35, 0.3) + (0.17 * tip + 0.2 * jaw * forward + 0.18 * forward) * smoothstep(0.45, 1.0, along) + 0.1 * sin(along * PI);
  float round_ = sqrt(max(0.0, 1.0 - pow(along, 7.0)));
  float halfW = 0.31 * (1.0 - 0.22 * forward * along) * round_;
  float thick = (0.12 - 0.045 * along) * round_;
  float x = cos(angle) * halfW;
  y += sin(angle) * thick - 0.028 * bell(x, 0.05) * max(0.0, sin(angle)) * (1.0 - along * 0.4);
  return vec3(x, y, z);
}
vec3 puff(vec2 k, float age) {
  float angle = k.x * PI, tube = k.y * PI;
  float r = 0.12 + 0.5 * age;
  float thin = 0.035 + 0.06 * age;
  float ring = r + thin * cos(tube);
  return vec3(cos(angle) * ring * (1.0 + 0.2 * uLips.y), sin(angle) * ring * 0.8 - 0.05 - 0.1 * uLips.x, 0.18 + 1.0 * age + thin * sin(tube));
}
vec3 place(vec2 k) {
  float part = uAir.w;
  if (part < 0.5) return skin(k);
  if (part < 1.5) return teeth(k, 1.0);
  if (part < 2.5) return teeth(k, -1.0);
  if (part < 3.5) return tongue(k);
  if (part < 4.5) { // the dark behind it all
    float angle = k.x * PI, deep = k.y * 0.5 + 0.5;
    vec2 edge = rim(angle, 0.0) * (1.14 + 0.5 * sin(deep * PI)) * (1.0 - pow(deep, 3.0));
    return vec3(edge, -0.2 + uLips.z * 0.2 - 0.95 * deep);
  }
  return puff(k, part - 5.0);
}
void main() {
  q = a;
  s = place(a);
  float e = 0.012;
  vec2 k = a * (1.0 - e); // stays inside the grid, where every surface is smooth
  vec3 o = place(k);
  vec3 across = place(k + vec2(e, 0.0)) - o, along = place(k + vec2(0.0, e)) - o;
  n = cross(across, along);
  float cy = cos(uTurn.x), sy = sin(uTurn.x), cx = cos(uTurn.y), sx = sin(uTurn.y);
  mat3 yaw = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);
  mat3 pitch = mat3(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx);
  mat3 turn = pitch * yaw;
  w = turn * (s + vec3(0.0, 0.2, 0.0));
  n = turn * n;
  float depth = uTurn.z - w.z;
  gl_Position = vec4(w.x * 2.35 / uAspect, w.y * 2.35, depth * 1.02 - 0.3, depth);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 n, w, s;
in vec2 q;
uniform float uDark;
${COMMON}
out vec4 color;

void main() {
  float part = uAir.w;
  vec3 view = normalize(vec3(0.0, 0.0, 4.2) - w);
  vec3 normal = normalize(n);
  if (dot(normal, view) < 0.0) normal = -normal;
  vec3 key = normalize(vec3(-0.55, 0.85, 0.8));
  vec3 halfway = normalize(key + view);
  float lit = dot(normal, key);
  float gleam = max(0.0, dot(normal, halfway));
  float rim = pow(1.0 - max(0.0, dot(normal, view)), 3.0);

  if (part > 4.9) { // a ring of breath
    float age = part - 5.0;
    float soft = pow(1.0 - abs(dot(normal, view)), 1.4);
    float alpha = soft * (1.0 - age) * smoothstep(0.0, 0.16, age) * 0.75 * uAir.x;
    color = vec4(vec3(0.86, 0.91, 1.0) * alpha, alpha);
    return;
  }

  vec3 base, shade = vec3(0.5, 0.52, 0.8);
  float gloss = 0.0, tight = 30.0, wrap = 0.45;
  if (part < 0.5) {
    float v = q.y * 1.5 + 0.5;
    vec3 plaster = mix(vec3(1.0, 0.985, 0.96), vec3(0.84, 0.86, 0.95), uDark);
    vec3 lips = mix(vec3(0.62, 0.05, 0.17), vec3(0.88, 0.16, 0.3), smoothstep(-0.1, 0.6, v));
    float red = smoothstep(1.06, 0.93, v);
    base = mix(plaster, lips, red);
    shade = mix(shade, vec3(0.3, 0.03, 0.12), red);
    gloss = mix(0.1, 0.55, red);
    tight = mix(14.0, 46.0, red);
    // Fine lines of the lips
    base *= 1.0 - red * 0.1 * (0.5 + 0.5 * sin(q.x * 150.0 + sin(q.x * 47.0) * 2.0)) * smoothstep(0.1, 0.5, v);
  } else if (part < 2.5) {
    float tooth = abs(fract(q.x * 5.0) * 2.0 - 1.0);
    base = mix(vec3(1.0, 0.985, 0.95), vec3(0.66, 0.58, 0.6), pow(tooth, 14.0) * 0.75);
    base = mix(vec3(0.85, 0.36, 0.42), base, smoothstep(-1.0, -0.72, q.y));
    gloss = 0.7;
    tight = 70.0;
  } else if (part < 3.5) {
    base = mix(vec3(0.82, 0.24, 0.32), vec3(0.98, 0.5, 0.52), smoothstep(-0.3, 1.0, q.y));
    shade = vec3(0.42, 0.06, 0.16);
    gloss = 0.5;
    tight = 38.0;
  } else {
    base = vec3(0.28, 0.03, 0.09);
    shade = vec3(0.05, 0.0, 0.02);
  }
  float light = clamp((lit + wrap) / (1.0 + wrap), 0.0, 1.0);
  vec3 c = mix(base * shade * 1.15, base * vec3(1.06, 1.03, 0.98), light);
  c += pow(gleam, tight) * gloss;
  c += rim * vec3(0.3, 0.38, 0.95) * 0.35;
  if (part > 0.5) c *= mix(0.16, 1.0, smoothstep(-0.85, 0.02, s.z)); // it gets dark inside
  else c *= mix(0.5, 1.0, smoothstep(-0.2, 0.05, s.z + 0.1));
  color = vec4(c, 1.0);
}`;

const UNIFORMS = ['uTurn', 'uAspect', 'uLips', 'uTongue', 'uAir', 'uDark'] as const;
type Cast = Program<(typeof UNIFORMS)[number]>;

export const prepareMouth = oncePerGpu<Cast>(({ gl }) =>
  compile(gl, { vertex: VERTEX, fragment: FRAGMENT, uniforms: UNIFORMS }, [120, 48]),
);

const numbersOf = (pose: MouthPose) => [
  pose.open, pose.wide, pose.round, pose.tuck, ...pose.tongue, pose.air, pose.voice,
]; // prettier-ignore

function draw(
  gl: WebGL2RenderingContext,
  cast: Cast,
  m: number[],
  view: {
    yaw: number;
    pitch: number;
    near?: number;
    aspect: number;
    seconds: number;
    dark: boolean;
  },
): void {
  const { at } = cast;
  cast.use();
  // Fits the cast into places that are taller than wide
  const distance = (view.near ?? 3.3) / Math.min(1, view.aspect * 1.04);
  gl.uniform3f(at.uTurn, view.yaw, view.pitch, distance);
  gl.uniform1f(at.uAspect, view.aspect);
  gl.uniform4f(at.uLips, m[0], m[1], m[2], m[3]);
  gl.uniform4f(at.uTongue, m[4], m[5], m[6], m[0]);
  gl.uniform1f(at.uDark, view.dark ? 1 : 0);
  gl.enable(gl.DEPTH_TEST);
  for (const part of [0, 1, 2, 3, 4]) {
    gl.uniform4f(at.uAir, m[7], m[8], view.seconds, part);
    cast.draw();
  }
  if (m[7] < 0.02) return;
  gl.depthMask(false);
  for (const lag of [0, 0.33, 0.66]) {
    gl.uniform4f(at.uAir, m[7], m[8], view.seconds, 5 + ((view.seconds * 0.85 + lag) % 1));
    cast.draw();
  }
  gl.depthMask(true);
}

const isDark = () => document.documentElement.dataset.theme === 'dark';

/** Keeps showing a sound: the mouth takes its position, holds it, and lets go again. */
export function showMouth(
  host: HTMLElement,
  cast: Cast,
  /** `pose` is one of a pair, or `null` for all of them in turn. */
  shown: { ruleId: number; pose: number | null },
  options: { still: boolean; onLost: () => void; onPose?: (pose: number) => void },
): (() => void) | null {
  const gpu = openGpu();
  if (!gpu) return null;
  const pointer = followPointer(host);
  const all = posesOf(shown.ruleId);
  const poses = shown.pose === null ? all : [all[shown.pose] ?? all[0]];
  const now = numbersOf(REST);
  let seconds = 0;
  let moving = 1;
  let step = 0;
  let resting = false;
  let left = 0.15;
  let yaw = 0.5;
  let pitch = 0.05;

  const takeDown = perform(host, gpu, {
    still: options.still,
    onLost: options.onLost,
    // Breath and vibration look the same at half the frames; only the lips themselves are quick
    isBusy: () => pointer.over || moving > 0.02,
    paint: ({ elapsed, aspect }) => {
      const dt = elapsed / 1000;
      seconds += dt;
      left -= dt;
      if (left <= 0) {
        // Syllables follow each other; single sounds go back to rest in between
        const flows = shown.ruleId === 11 && step % poses.length !== 0;
        resting = !resting && !flows && step > 0;
        if (resting) left = 0.75;
        else {
          left = poses[step % poses.length].hold ?? 1.7;
          options.onPose?.(step % poses.length);
          step += 1;
        }
      }
      const pose = options.still
        ? poses[0]
        : resting || step === 0
          ? {}
          : poses[(step - 1) % poses.length];
      const goal = numbersOf({ ...REST, ...pose });
      const pull = options.still ? 1 : 1 - Math.exp(-dt * 11);
      moving = 0;
      for (let i = 0; i < now.length; i += 1) {
        moving = Math.max(moving, Math.abs(goal[i] - now[i]));
        now[i] += (goal[i] - now[i]) * pull;
      }
      const toYaw =
        pointer.dragX * 0.7 + (pointer.over ? pointer.x * 0.22 : 0.34 * Math.sin(seconds * 0.55));
      const toPitch = Math.max(
        -0.5,
        Math.min(0.5, -pointer.dragY * 0.5 - (pointer.over ? pointer.y * 0.12 : 0)),
      );
      const follow = options.still ? 1 : 1 - Math.exp(-dt * 5);
      yaw += (Math.max(-0.95, Math.min(0.95, toYaw)) - yaw) * follow;
      pitch += (toPitch - pitch) * follow;
      draw(gpu.gl, cast, now, { yaw, pitch, aspect, seconds, dark: isDark() });
    },
  });
  const leave = () => {
    takeDown?.();
    pointer.release();
  };
  if (!takeDown) pointer.release();
  return takeDown && leave;
}

/** A still picture of the mouth saying a sound. `close` fills small places with it. */
export function photographMouth(
  target: HTMLCanvasElement,
  cast: Cast,
  shown: { mouth: number; pose?: number | null; close?: boolean },
): void {
  const gpu = openGpu();
  if (!gpu) return;
  const poses = posesOf(shown.mouth);
  const pose = poses[shown.pose ?? (shown.mouth === 11 ? 1 : 0)]; // of the syllables, the loud one
  const numbers = numbersOf({ ...REST, ...pose, air: 0, voice: 0 });
  const near = shown.close ? 2.75 : undefined;
  photograph(gpu, target, ({ aspect }) =>
    draw(gpu.gl, cast, numbers, {
      yaw: 0.3,
      pitch: 0.04,
      near,
      aspect,
      seconds: 0,
      dark: isDark(),
    }),
  );
}
