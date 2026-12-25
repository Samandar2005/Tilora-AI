/**
 * What every 3D part of the app shares: one WebGL canvas that moves from place to place, a loop that
 * draws only what somebody can see, and photographs of 3D things for places that need no motion.
 *
 * It replaces a 3D library: the silk, the mouth and the solids are parametric surfaces on plain
 * grids, so all of them together are smaller than the loader of one ready-made model.
 */

/** Sharpness steps, from best to cheapest. */
const RATIOS = [2, 1.5, 1, 0.75];

export interface Gpu {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  /** Position in `RATIOS`; what the device can do is learned once for all screens. */
  sharpness: number;
  inUse: boolean;
}

let gpu: Gpu | null = null;

/** The canvas of the app, or `null` when this device cannot draw 3D fast enough. */
export function openGpu(): Gpu | null {
  if (gpu && !gpu.gl.isContextLost()) return gpu;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: true, // no slow software rendering
  });
  if (!gl) return null;
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthFunc(gl.LEQUAL);
  gpu = { canvas, gl, sharpness: gpu?.sharpness ?? 0, inUse: false };
  return gpu;
}

/**
 * Waits until the canvas has left its old place, which happens a moment after the new one appears.
 * Gives up after half a second: then it is needed where it is.
 */
export async function whenFree(): Promise<void> {
  for (let i = 0; gpu?.inUse && i < 30; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
}

/** Builds something once for the GPU, and again after the phone took that GPU away. */
export function oncePerGpu<T>(build: (gpu: Gpu) => Promise<T | null>): () => Promise<T | null> {
  let last: { gpu: Gpu; made: Promise<T | null> } | null = null;
  return () => {
    const now = openGpu();
    if (!now) return Promise.resolve(null);
    if (last?.gpu !== now) last = { gpu: now, made: build(now) };
    return last.made;
  };
}

export interface Program<U extends string> {
  /** Must be called before drawing: the programs take turns on one GPU. */
  use: () => void;
  at: Record<U, WebGLUniformLocation | null>;
  /** Draws the grid the program was built for, or many copies of it at once (`gl_InstanceID`). */
  draw: (copies?: number) => void;
}

/** Compiles a pair of shaders that draw a grid of `columns` x `rows` cells over -1..1. */
export async function compile<U extends string>(
  gl: WebGL2RenderingContext,
  shaders: { vertex: string; fragment: string; uniforms: readonly U[] },
  [columns, rows]: [number, number],
): Promise<Program<U> | null> {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, shaders.vertex],
    [gl.FRAGMENT_SHADER, shaders.fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  // Asking for the result now would freeze the page until the driver has finished compiling
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  while (
    parallel &&
    !gl.isContextLost() &&
    !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)
  ) {
    await new Promise((resolve) => setTimeout(resolve, 12));
  }
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (import.meta.env.DEV) {
      for (const shader of gl.getAttachedShaders(program) ?? []) {
        console.error(gl.getShaderInfoLog(shader));
      }
    }
    return null;
  }

  const points = new Float32Array((columns + 1) * (rows + 1) * 2);
  const triangles = new Uint16Array(columns * rows * 6);
  let at = 0;
  let to = 0;
  for (let row = 0; row <= rows; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      points[at++] = (column / columns) * 2 - 1;
      points[at++] = (row / rows) * 2 - 1;
      if (row === rows || column === columns) continue;
      const corner = row * (columns + 1) + column;
      const above = corner + columns + 1;
      triangles.set([corner, corner + 1, above, above, corner + 1, above + 1], to);
      to += 6;
    }
  }
  const grid = gl.createVertexArray();
  gl.bindVertexArray(grid);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, triangles, gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'a');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  return {
    use: () => {
      gl.useProgram(program);
      gl.bindVertexArray(grid);
    },
    at: Object.fromEntries(
      shaders.uniforms.map((name) => [name, gl.getUniformLocation(program, name)]),
    ) as Program<U>['at'],
    draw: (copies = 1) =>
      gl.drawElementsInstanced(gl.TRIANGLES, triangles.length, gl.UNSIGNED_SHORT, 0, copies),
  };
}

export interface Frame {
  timeMs: number;
  /** Since the frame before, at most 100 ms. */
  elapsed: number;
  /** Width by height of the place. */
  aspect: number;
  /** In CSS pixels. */
  height: number;
}

export interface Act {
  paint: (frame: Frame) => void;
  /** Whether something moves faster than the slow drift at rest. */
  isBusy: (timeMs: number) => boolean;
  /** One picture instead of motion. */
  still: boolean;
  /** The phone took the GPU away, e.g. for another app: start again. */
  onLost: () => void;
}

/**
 * Brings the canvas to `host` and keeps drawing there while it can be seen. Returns a function that
 * takes the canvas away again, or `null` when it is busy elsewhere.
 */
export function perform(host: HTMLElement, stage: Gpu, act: Act): (() => void) | null {
  const { canvas, gl } = stage;
  if (stage.inUse || gl.isContextLost()) return null;
  stage.inUse = true;
  host.append(canvas);

  const inDialog = host.closest('[role="dialog"]') !== null;
  let frame = 0;
  let visible = true;
  let previous = 0;
  let frames = 0;
  let late = 0;

  const paint = (timeMs: number, elapsed: number) => {
    const { clientWidth: width, clientHeight: height } = host;
    if (width === 0 || height === 0) return;
    const ratio = Math.min(window.devicePixelRatio || 1, RATIOS[stage.sharpness]);
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    act.paint({ timeMs, elapsed, aspect: width / height, height });
  };

  /** Lowers the sharpness when most frames come late; the shape and the motion stay. */
  const learnSpeed = (elapsed: number) => {
    frames += 1;
    if (elapsed > 24) late += 1;
    if (frames < 40) return;
    if (late > 24 && stage.sharpness < RATIOS.length - 1) stage.sharpness += 1;
    frames = 0;
    late = 0;
  };

  const tick = (timeMs: number) => {
    frame = requestAnimationFrame(tick);
    if (!inDialog && document.body.style.overflow === 'hidden') return; // a dialog is in front of it
    const busy = act.isBusy(timeMs);
    const elapsed = timeMs - previous;
    // At rest things move so slowly that half the frames look the same and save the battery
    if (!busy && elapsed < 30) return;
    if (busy && previous > 0) learnSpeed(elapsed);
    previous = timeMs;
    paint(timeMs, Math.min(elapsed, 100));
  };
  const run = () => {
    cancelAnimationFrame(frame);
    if (visible && !document.hidden && !act.still) frame = requestAnimationFrame(tick);
  };

  const sight = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    run();
  });
  const size = new ResizeObserver(() => {
    if (act.still) paint(0, 0);
  });
  sight.observe(host);
  size.observe(host);
  document.addEventListener('visibilitychange', run);
  canvas.addEventListener('webglcontextlost', act.onLost);
  paint(act.still ? 0 : performance.now(), 0);
  run();

  return () => {
    cancelAnimationFrame(frame);
    sight.disconnect();
    size.disconnect();
    document.removeEventListener('visibilitychange', run);
    canvas.removeEventListener('webglcontextlost', act.onLost);
    canvas.remove();
    stage.inUse = false;
  };
}

export interface Pointer {
  /** Where the finger is over the place, -1..1; it stays where it left. */
  x: number;
  y: number;
  /** Whether it is over the place now. */
  over: boolean;
  /** How far things were turned by dragging, in units of the place's size. */
  dragX: number;
  dragY: number;
  dragging: boolean;
  release: () => void;
}

/** Follows the mouse or the finger over `host`, which itself stays transparent to touches. */
export function followPointer(host: HTMLElement): Pointer {
  let last: { x: number; y: number } | null = null;
  const onPointer = (e: PointerEvent) => {
    const box = host.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * 2 - 1;
    const y = 1 - ((e.clientY - box.top) / box.height) * 2;
    pointer.over = Math.abs(x) < 1 && Math.abs(y) < 1;
    if (pointer.over) {
      pointer.x = x;
      pointer.y = y;
    }
    if (e.type === 'pointerdown' && pointer.over) {
      last = { x, y };
      pointer.dragging = true;
    } else if (last) {
      pointer.dragX += x - last.x;
      pointer.dragY += y - last.y;
      last = { x, y };
    }
  };
  const onUp = () => {
    pointer.over = false;
    pointer.dragging = false;
    last = null;
  };
  const passive = { passive: true };
  window.addEventListener('pointermove', onPointer, passive);
  window.addEventListener('pointerdown', onPointer, passive);
  window.addEventListener('pointerup', onUp, passive);
  window.addEventListener('pointercancel', onUp, passive);
  const pointer: Pointer = {
    x: 0,
    y: 0,
    over: false,
    dragX: 0,
    dragY: 0,
    dragging: false,
    release: () => {
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    },
  };
  return pointer;
}

/**
 * Draws one picture beside the visible canvas and copies it into `target`, a plain canvas. The GPU
 * may be busy with the silk of the same page: that is not disturbed.
 */
export function photograph(
  { gl }: Gpu,
  target: HTMLCanvasElement,
  paint: (frame: Frame) => void,
): void {
  const { width: w, height: h } = target;
  const context = target.getContext('2d');
  if (!context || w === 0 || h === 0 || gl.isContextLost()) return;

  const buffers = [gl.createRenderbuffer(), gl.createRenderbuffer(), gl.createRenderbuffer()];
  const [sharp, flat] = [gl.createFramebuffer(), gl.createFramebuffer()];
  const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
  const store = (buffer: WebGLRenderbuffer | null, count: number, format: number) => {
    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, count, format, w, h);
  };
  store(buffers[0], samples, gl.RGBA8);
  store(buffers[1], samples, gl.DEPTH_COMPONENT24);
  store(buffers[2], 0, gl.RGBA8);
  gl.bindFramebuffer(gl.FRAMEBUFFER, flat);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, buffers[2]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, sharp);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, buffers[0]);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, buffers[1]);

  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  paint({ timeMs: 0, elapsed: 0, aspect: w / h, height: h });

  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, sharp);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, flat);
  gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, flat);
  const pixels = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  for (const buffer of buffers) gl.deleteRenderbuffer(buffer);
  gl.deleteFramebuffer(sharp);
  gl.deleteFramebuffer(flat);

  // The GPU counts rows from below and multiplies colours by their opacity, a plain canvas does not
  const image = context.createImageData(w, h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const from = ((h - 1 - y) * w + x) * 4;
      const to = (y * w + x) * 4;
      const alpha = pixels[from + 3];
      if (alpha === 0) continue;
      for (let c = 0; c < 3; c += 1) image.data[to + c] = (pixels[from + c] * 255) / alpha;
      image.data[to + 3] = alpha;
    }
  }
  context.putImageData(image, 0, 0);
}
