/** A sheet of ikat silk in 3D: the "Abr" pattern of the brand, woven, lit and moved on the GPU. */
import type { WaveMode } from './abr.ts';
import { compile, followPointer, oncePerGpu, openGpu, perform, type Program } from './gpu.ts';

/** Read on every frame, so changing it never re-renders React. */
export interface SilkSignal {
  mode: WaveMode;
  /** Loudness of the voice, 0..1. */
  level: number;
}

export type SilkPose = 'curtain' | 'ribbon' | 'stage';

interface Pose {
  /** Half size of the cloth; the visible area is `aspect` x 1. */
  half: (aspect: number) => [number, number];
  /** Rotation around x, y and z. */
  turn: [number, number, number];
  /** Height of the slow folds. */
  fold: number;
  /** Height of the pleats of a hanging curtain. */
  pleat: number;
  /** Depth of the hollow that the microphone presses into the cloth. */
  well: number;
  /** Width of one diamond of the pattern. */
  period: number;
  /** Moves the pattern sideways, in diamonds. */
  shift: number;
  /** Unrolls downwards from the top instead of from left to right. */
  drops: boolean;
  /** Length of the loose threads at the lower end. */
  fringe: number;
  shadow: number;
}

const POSES: Record<SilkPose, Pose> = {
  curtain: {
    half: (aspect) => [aspect * 1.12, 1.02],
    turn: [0.16, 0, 0],
    fold: 0.2,
    pleat: 0.17,
    well: 0,
    period: 1.15,
    shift: 0,
    drops: true,
    fringe: 0.2,
    shadow: 0,
  },
  ribbon: {
    half: (aspect) => [aspect * 1.35, 0.52],
    turn: [-0.42, 0.1, 0.085],
    fold: 0.27,
    pleat: 0,
    well: 0,
    period: 1.1,
    shift: 0,
    drops: false,
    fringe: 0,
    shadow: 0.42,
  },
  stage: {
    half: (aspect) => [aspect * 1.2, 1.5],
    turn: [-0.5, 0, 0],
    fold: 0.16,
    pleat: 0,
    well: 0.62,
    period: 2.3,
    shift: 0.5, // the microphone lies between two diamonds: inside one it would look like an eye
    drops: false,
    fringe: 0,
    shadow: 0,
  },
};

const COLUMNS = 128;
const ROWS = 30;
const LEVELS = 33;
/** Time the voice needs from one step of `uLevels` to the next: it travels out from the centre. */
const LEVEL_STEP_MS = 34;
const REVEAL_MS = 1500;

const VERTEX = `#version 300 es
precision highp float;
in vec2 a;
uniform vec2 uHalf;
uniform vec3 uTurn;
uniform vec3 uTouch;
uniform float uAspect, uTime, uReveal, uDrops, uWell, uFold, uPleat, uRows, uVoice, uShadow;
uniform float uLevels[${LEVELS}];
out vec2 p;
out vec3 n, w;
out float lift;
const float F = 3.2;

float levelAt(float r) {
  float i = min(r * 9.0, ${LEVELS - 2}.0);
  int k = int(i);
  return mix(uLevels[k], uLevels[k + 1], i - float(k));
}
float height(vec2 q) {
  float h = uFold * (0.55 * sin(q.x * 1.3 + uTime * 0.5 + 0.9 * sin(q.y * 1.1 + uTime * 0.23))
    + 0.3 * sin(q.x * 2.9 - uTime * 0.62 + q.y * 1.3)
    + 0.13 * sin(q.x * 5.7 + q.y * 2.6 + uTime * 0.95));
  float pleats = q.x * 5.6 * uRows + 0.8 * sin(q.y * 1.3 + uTime * 0.4);
  h += uPleat / uRows * (sin(pleats) + 0.35 * sin(pleats * 1.7 + 1.3)) * (0.8 - 0.3 * q.y);
  float r = length(q * vec2(1.0, 1.25));
  h += uVoice * levelAt(r) * cos(r * 6.5 - uTime * 11.0) * exp(-r * 0.16);
  h -= uWell * exp(-r * r * 2.6);
  vec2 t = q - uTouch.xy;
  return h - uTouch.z * exp(-dot(t, t) * 3.2);
}
// The cloth in space. What has not been unrolled yet is wound around a bolt.
vec3 place(vec2 q) {
  float across = uDrops > 0.5 ? uHalf.y - q.y : q.x + uHalf.x;
  float front = uReveal * (2.0 * (uDrops > 0.5 ? uHalf.y : uHalf.x) + 0.9);
  float over = across - front;
  if (over <= 0.0) return vec3(q, height(q));
  float radius = 0.1 + 0.15 * sqrt(1.0 - uReveal);
  float angle = over / radius;
  float layer = radius * max(0.35, 1.0 - 0.012 * angle);
  vec2 edge = uDrops > 0.5 ? vec2(q.x, uHalf.y - front) : vec2(front - uHalf.x, q.y);
  vec2 along = uDrops > 0.5 ? vec2(0.0, -1.0) : vec2(1.0, 0.0);
  return vec3(edge + along * layer * sin(angle), height(edge) + radius - layer * cos(angle));
}
vec3 turned(vec3 v) {
  float cx = cos(uTurn.x), sx = sin(uTurn.x), cy = cos(uTurn.y), sy = sin(uTurn.y);
  float cz = cos(uTurn.z), sz = sin(uTurn.z);
  v = vec3(cz * v.x - sz * v.y, sz * v.x + cz * v.y, v.z);
  v = vec3(v.x, cx * v.y - sx * v.z, sx * v.y + cx * v.z);
  return vec3(cy * v.x + sy * v.z, v.y, -sy * v.x + cy * v.z);
}
void main() {
  p = a * uHalf;
  vec3 s = place(p);
  lift = s.z;
  n = turned(cross(place(p + vec2(0.02, 0.0)) - s, place(p + vec2(0.0, 0.02)) - s));
  if (uShadow > 0.0) s = vec3(s.x + 0.06, s.y - 0.2 - 0.25 * s.z, -0.45);
  w = turned(s);
  float depth = F - w.z;
  gl_Position = vec4(w.x * F / uAspect, w.y * F, depth * 1.02 - 0.2, depth);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 p;
in vec3 n, w;
in float lift;
uniform vec2 uHalf;
uniform float uThreads, uPeriod, uOpen, uVoice, uFringe, uShadow, uTime, uFold, uRows, uShift;
uniform float uLevels[${LEVELS}];
out vec4 color;

float feather(float i, float k) {
  return fract(sin(i * 127.1 + k * 311.7) * 43758.5453) * 2.0 - 1.0;
}
void main() {
  float x = p.x * uThreads;
  float thread = floor(x);
  float fine = clamp(1.6 - fwidth(x) * 1.7, 0.0, 1.0); // threads thinner than a pixel melt together
  float alpha = 1.0;
  if (uFringe > 0.0) {
    float below = (uFringe - uHalf.y - p.y) / uFringe;
    if (below > 0.0) {
      float t = x / 7.0;
      float length_ = 0.78 + 0.22 * feather(floor(t), 3.0);
      float half_ = 0.46 * (1.0 - below * 0.72);
      alpha = smoothstep(half_, half_ - 0.14, abs(fract(t) - 0.5)) * step(below, length_);
      if (alpha < 0.03) discard;
    }
  }
  if (uShadow > 0.0) {
    vec2 soft = smoothstep(uHalf, uHalf - 0.34, abs(p));
    color = vec4(0.02, 0.03, 0.2, 1.0) * uShadow * soft.x * soft.y
      * smoothstep(0.0, 34.0, gl_FragCoord.y); // fades out before the picture ends
    return;
  }

  // Diamonds dyed into the threads: each thread is dyed a little higher or lower than the next
  float row = (p.y / uHalf.y * 0.5 + 0.5) * uRows;
  float shift = (mod(floor(row), 2.0) * 0.5 + uShift) * uPeriod; // rows of diamonds stand like bricks
  float d = abs((thread + 0.5) / uThreads + shift);
  float phase = fract(d / uPeriod);
  float facing = abs(phase * 2.0 - 1.0);
  float i = min(abs(p.x) * 9.0, ${LEVELS - 2}.0);
  int k = int(i);
  float heard = mix(uLevels[k], uLevels[k + 1], i - float(k));
  float reach = uOpen + heard * uVoice * 1.6;
  float y = abs(fract(row) * 2.0 - 1.0);
  float blur = 0.035 + fwidth(p.y) * uRows;
  vec3 base = vec3(0.105, 0.18, 0.7);
  float opposite = (1.0 - facing) * 0.46 + feather(thread, 9.0) * 0.045 * fine;
  base = mix(base, vec3(0.42, 0.5, 1.0), smoothstep(1.0 - opposite - blur, 1.0 - opposite + blur, y) * 0.75);
  vec3 dyes[4] = vec3[4](vec3(1.0, 0.98, 0.94), vec3(1.0, 0.68, 0.1), vec3(0.86, 0.09, 0.27), vec3(0.06, 0.09, 0.38));
  float widths[4] = float[4](1.06, 0.76, 0.48, 0.21);
  for (int b = 0; b < 4; b++) {
    float edge = facing * widths[b] * reach + (feather(thread, float(b)) * 0.05 * fine) - float(b) * 0.035;
    base = mix(base, dyes[b], smoothstep(edge + blur, edge - blur, y) * step(0.0, edge));
  }

  // Silk: soft light over the folds and a sharp gleam that runs along the threads
  vec3 view = normalize(vec3(0.0, 0.0, 3.2) - w);
  vec3 normal = normalize(n);
  if (dot(normal, view) < 0.0) normal = -normal;
  vec3 key = normalize(vec3(-0.45 + 0.35 * sin(uTime * 0.21), 0.75, 0.85));
  vec3 along = normalize(vec3(0.0, 1.0, 0.0) - normal * normal.y);
  float round_ = cos((fract(x) - 0.5) * 3.1416);
  float light = pow(max(0.0, 0.5 + 0.5 * dot(normal, key)), 1.7);
  vec3 halfway = normalize(key + view);
  float th = dot(along, halfway);
  float gleam = pow(max(0.0, 1.0 - th * th), 120.0) * pow(max(0.0, dot(normal, halfway)), 9.0);
  float rim = pow(clamp(1.0 - dot(normal, view), 0.0, 1.0), 3.0);
  float hollow = mix(0.62, 1.0, smoothstep(-1.1, 0.55, lift / max(uFold, 0.1)));
  vec3 c = base * (0.2 + 1.02 * light) * hollow;
  c *= mix(1.0, 0.8 + 0.24 * round_, fine);
  c += (base * 0.55 + vec3(0.16, 0.15, 0.13)) * gleam * (0.7 + 0.35 * feather(thread, 5.0) * fine);
  c += vec3(0.3, 0.4, 1.0) * rim * 0.22;
  c = mix(c, 0.78 + (c - 0.78) * 0.3, step(0.78, c)); // bright spots keep the colour of the dye
  color = vec4(c * alpha, alpha);
}`;

const UNIFORMS = [
  'uHalf', 'uTurn', 'uTouch', 'uAspect', 'uTime', 'uReveal', 'uDrops', 'uWell', 'uFold', 'uPleat', 'uRows', 'uVoice',
  'uShadow', 'uLevels', 'uThreads', 'uPeriod', 'uOpen', 'uFringe',
  'uShift',
] as const; // prettier-ignore

type Loom = Program<(typeof UNIFORMS)[number]>;

const buildLoom = oncePerGpu<Loom>(({ gl }) =>
  compile(gl, { vertex: VERTEX, fragment: FRAGMENT, uniforms: UNIFORMS }, [COLUMNS, ROWS]),
);
let loom: Loom | null = null;

/** Gets the GPU ready in the background. Await it before `hangSilk`. */
export async function prepareSilk(): Promise<void> {
  loom = await buildLoom();
}

/** What the voice does to the cloth in the states in which there is no microphone level to show. */
export function voiceFor(mode: WaveMode, level: number, timeMs: number): number {
  if (mode === 'live') return Math.min(1, level * 1.3);
  if (mode === 'busy') return 0.16 + 0.12 * Math.sin(timeMs / 170);
  if (mode === 'play') {
    return 0.5 * Math.abs(Math.sin(timeMs / 130) * Math.sin(timeMs / 330)) + 0.08;
  }
  return 0;
}

/**
 * Hangs the silk into `host` and keeps it moving. Returns a function that takes it down, or `null`
 * when this device cannot draw it, so that the caller can fall back to the flat pattern.
 */
export function hangSilk(
  host: HTMLElement,
  poseName: SilkPose,
  signal: SilkSignal,
  options: {
    still: boolean;
    unroll: boolean;
    /** The phone took the GPU away, e.g. for another app: hang the silk again. */
    onLost: () => void;
  },
): (() => void) | null {
  const gpu = openGpu();
  const cloth = loom;
  if (!gpu || !cloth) return null;
  const { gl } = gpu;
  const { at } = cloth;
  const pose = POSES[poseName];

  const levels = new Float32Array(LEVELS);
  const pointer = followPointer(host);
  const touch = { x: 0, y: 0, press: 0 };
  let startedAt = 0;
  let sinceLevel = 0;
  let voice = 0;
  const revealAt = (timeMs: number) =>
    options.unroll && !options.still ? Math.min(1, (timeMs - startedAt) / REVEAL_MS) : 1;

  const takeDown = perform(host, gpu, {
    still: options.still,
    onLost: options.onLost,
    isBusy: (timeMs) =>
      revealAt(timeMs) < 1 ||
      signal.mode !== 'idle' ||
      voice > 0.01 ||
      touch.press > 0.01 ||
      pointer.over,
    paint: ({ timeMs, elapsed, aspect, height }) => {
      if (startedAt === 0) startedAt = timeMs;
      const step = elapsed / 16;
      voice += (voiceFor(signal.mode, signal.level, timeMs) - voice) * Math.min(1, 0.3 * step);
      sinceLevel += elapsed;
      while (sinceLevel >= LEVEL_STEP_MS) {
        levels.copyWithin(1, 0);
        sinceLevel -= LEVEL_STEP_MS;
      }
      levels[0] = voice;
      const follow = Math.min(1, 0.12 * step);
      touch.x += (pointer.x * aspect - touch.x) * follow;
      touch.y += (pointer.y - touch.y) * follow;
      touch.press += ((pointer.over ? 0.3 : 0) - touch.press) * follow;
      if (pose.well > 0) host.parentElement?.style.setProperty('--voice', voice.toFixed(2));

      cloth.use();
      const half = pose.half(aspect);
      gl.uniform2f(at.uHalf, half[0], half[1]);
      const [turnX, turnY, turnZ] = pose.turn;
      // The wider the cloth, the flatter it lies, or its ends would leave the picture
      const slope = turnZ * Math.min(1, 3 / aspect);
      gl.uniform3f(at.uTurn, turnX - touch.y * 0.05, turnY + (touch.x / aspect) * 0.07, slope);
      gl.uniform3f(at.uTouch, touch.x, touch.y, touch.press);
      gl.uniform1f(at.uAspect, aspect);
      gl.uniform1f(at.uTime, timeMs / 1000);
      gl.uniform1f(at.uReveal, 1 - (1 - revealAt(timeMs)) ** 3);
      gl.uniform1f(at.uDrops, pose.drops ? 1 : 0);
      gl.uniform1f(at.uWell, pose.well);
      gl.uniform1f(at.uFold, pose.fold);
      gl.uniform1f(at.uPleat, pose.pleat);
      gl.uniform1f(at.uVoice, 0.22);
      gl.uniform1fv(at.uLevels, levels);
      gl.uniform1f(at.uThreads, height / 2 / 3.3);
      // A tall curtain gets more rows of the pattern instead of a larger one
      const rows = pose.drops ? Math.max(1, Math.round(height / 300)) : 1;
      gl.uniform1f(at.uRows, rows);
      gl.uniform1f(at.uPeriod, pose.period / rows);
      gl.uniform1f(at.uShift, pose.shift);
      gl.uniform1f(at.uOpen, 0.72);
      gl.uniform1f(at.uFringe, pose.fringe / rows);
      if (pose.shadow > 0) {
        gl.disable(gl.DEPTH_TEST);
        gl.uniform1f(at.uShadow, pose.shadow);
        cloth.draw();
      }
      gl.enable(gl.DEPTH_TEST);
      gl.uniform1f(at.uShadow, 0);
      cloth.draw();
    },
  });
  if (!takeDown) pointer.release();
  return (
    takeDown &&
    (() => {
      takeDown();
      pointer.release();
    })
  );
}
