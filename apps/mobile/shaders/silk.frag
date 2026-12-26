#version 460 core
#include <flutter/runtime_effect.glsl>
precision highp float;

// Ikat silk: the "Abr" cloth of the web app (apps/tma-web/src/lib/silk.ts), here worked out pixel
// by pixel. Every pixel looks up which point of the folded cloth it shows, then dyes and lights it.

uniform vec2 uSize;     // of the picture, in logical pixels
uniform float uScale;   // device pixels in one logical pixel
uniform float uTime;
uniform float uVoice;   // loudness in the middle of the cloth
uniform float uLate;    // what it was a moment ago: the voice travels outwards
uniform float uReveal;  // how far the cloth has been unrolled, 0..1
uniform float uPose;    // 0 ribbon, 1 stage under the microphone, 2 curtain

out vec4 fragColor;

const float F = 3.2;
const float VOICE = 0.22;

float feather(float i, float k) {
  return fract(sin(i * 127.1 + k * 311.7) * 43758.5453) * 2.0 - 1.0;
}

float heardAt(float r) {
  return mix(uVoice, uLate, clamp(r * 0.45, 0.0, 1.0));
}

// Height of the cloth at a point, and how it slopes there.
vec3 cloth(vec2 q) {
  float t = uTime;
  float fold = uPose < 0.5 ? 0.27 : (uPose < 1.5 ? 0.16 : 0.2);
  float sway = q.y * 1.1 + t * 0.23;
  float a = q.x * 1.3 + t * 0.5 + 0.9 * sin(sway);
  float b = q.x * 2.9 - t * 0.62 + q.y * 1.3;
  float c = q.x * 5.7 + q.y * 2.6 + t * 0.95;
  float ca = cos(a), cb = cos(b), cc = cos(c);
  float h = fold * (0.55 * sin(a) + 0.3 * sin(b) + 0.13 * sin(c));
  vec2 slope = fold * vec2(0.715 * ca + 0.87 * cb + 0.741 * cc,
                           0.5445 * ca * cos(sway) + 0.39 * cb + 0.338 * cc);
  if (uPose > 1.5) {
    // The pleats of a hanging curtain
    float p = q.x * 5.6 + 0.8 * sin(q.y * 1.3 + t * 0.4);
    float loose = 0.17 * (0.8 - 0.3 * q.y);
    float steep = cos(p) + 0.595 * cos(p * 1.7 + 1.3);
    h += loose * (sin(p) + 0.35 * sin(p * 1.7 + 1.3));
    slope += loose * steep * vec2(5.6, 1.04 * cos(q.y * 1.3 + t * 0.4));
  } else if (uPose > 0.5) {
    // The hollow the microphone lies in, and the voice that spreads from it
    vec2 s = q * vec2(1.0, 1.25);
    float r = max(length(s), 0.001);
    float well = 0.62 * exp(-r * r * 2.6);
    float wave = r * 6.5 - t * 11.0;
    float loud = VOICE * heardAt(r) * exp(-r * 0.16);
    h += loud * cos(wave) - well;
    slope += (well * 5.2 * r - loud * 6.5 * sin(wave)) * vec2(s.x, s.y * 1.25) / r;
  }
  return vec3(h, slope);
}

vec3 turned(vec3 v, vec3 sines, vec3 cosines) {
  v = vec3(cosines.z * v.x - sines.z * v.y, sines.z * v.x + cosines.z * v.y, v.z);
  return vec3(v.x, cosines.x * v.y - sines.x * v.z, sines.x * v.y + cosines.x * v.z);
}

vec3 dye(vec3 base, vec3 colour, float width, float k, float thread, float facing, float reach,
         float y, float blur) {
  float edge = facing * width * reach + feather(thread, k) * 0.05 - k * 0.035;
  return mix(base, colour, smoothstep(edge + blur, edge - blur, y) * step(0.0, edge));
}

void main() {
  vec2 at = FlutterFragCoord().xy;
  float aspect = uSize.x / uSize.y;
  vec2 screen = vec2(at.x / uSize.y * 2.0 - aspect, 1.0 - 2.0 * at.y / uSize.y);

  bool isRibbon = uPose < 0.5;
  bool isStage = uPose > 0.5 && uPose < 1.5;
  vec2 size = isRibbon ? vec2(aspect * 1.35, 0.52)
            : (isStage ? vec2(aspect * 1.2, 1.5) : vec2(aspect * 1.12, 1.02));
  // The wider the cloth, the flatter it lies, or its ends would leave the picture
  vec3 turn = isRibbon ? vec3(-0.42, 0.0, 0.085 * min(1.0, 3.0 / aspect))
            : (isStage ? vec3(-0.5, 0.0, 0.0) : vec3(0.16, 0.0, 0.0));
  vec3 sines = sin(turn), cosines = cos(turn);

  // Which point of the cloth is seen here: guessed flat, then corrected by the height found there
  vec2 p = screen;
  vec3 found = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    found = cloth(p);
    float ry = sines.z * p.x + cosines.z * p.y;
    float nearer = (F - (sines.x * ry + cosines.x * found.x)) / F;
    vec2 flat_ = vec2(screen.x * nearer, (screen.y * nearer + sines.x * found.x) / cosines.x);
    p = vec2(cosines.z * flat_.x + sines.z * flat_.y, cosines.z * flat_.y - sines.z * flat_.x);
  }
  found = cloth(p);
  float pixel = 2.0 / (uSize.y * uScale);

  float alpha = isStage ? 1.0 : smoothstep(0.0, pixel * 1.6, size.y - abs(p.y));

  // What has not been unrolled yet is wound around a bolt
  vec3 normal = normalize(vec3(-found.yz, 1.0));
  vec2 pattern = p;
  if (uReveal < 1.0 && !isStage) {
    float across = isRibbon ? p.x + size.x : size.y - p.y;
    float front = uReveal * (2.0 * (isRibbon ? size.x : size.y) + 0.9);
    float radius = 0.1 + 0.15 * sqrt(1.0 - uReveal);
    float over = (across - front) / radius;
    alpha *= smoothstep(1.0, 1.0 - pixel * 3.0 / radius, over);
    if (over > -1.0) {
      float s = clamp(over, -1.0, 1.0);
      vec2 along = isRibbon ? vec2(1.0, 0.0) : vec2(0.0, -1.0);
      normal = normalize(vec3(along * s, sqrt(max(0.0, 1.0 - s * s)) + 0.05));
      pattern += along * radius * (asin(s) * 1.6 - s);
    }
  }

  float x = pattern.x * uSize.y / 3.3;
  float thread = floor(x);
  if (uPose > 1.5) {
    // Loose threads at the lower end
    float below = (0.2 - size.y - p.y) / 0.2;
    if (below > 0.0) {
      float t = x / 7.0;
      float reaches = 0.78 + 0.22 * feather(floor(t), 3.0);
      float half_ = 0.46 * (1.0 - below * 0.72);
      alpha *= smoothstep(half_, half_ - 0.14, abs(fract(t) - 0.5)) * step(below, reaches);
    }
  }

  vec4 shadow = vec4(0.0);
  if (isRibbon) {
    vec2 s = vec2(screen.x / 0.877 - 0.06, (screen.y / 0.877 + 0.22) / cosines.x);
    s = vec2(cosines.z * s.x + sines.z * s.y, cosines.z * s.y - sines.z * s.x);
    float drawn = uReveal * (2.0 * size.x + 0.9) - size.x;
    float soft = smoothstep(0.52, 0.18, abs(s.y)) * smoothstep(drawn, drawn - 0.34, s.x)
        * smoothstep(0.0, 34.0, uSize.y - at.y); // it fades out before the picture ends
    shadow = vec4(0.02, 0.03, 0.2, 1.0) * 0.42 * soft;
  }
  if (alpha <= 0.003) {
    fragColor = shadow;
    return;
  }

  // Diamonds dyed into the threads: each thread is dyed a little higher or lower than the next
  float period = isRibbon ? 1.1 : (isStage ? 2.3 : 1.15);
  float d = abs((thread + 0.5) * 3.3 / uSize.y + (isStage ? 0.5 * period : 0.0));
  float facing = abs(fract(d / period) * 2.0 - 1.0);
  float row = pattern.y / size.y * 0.5 + 0.5;
  float y = abs(fract(row) * 2.0 - 1.0);
  float blur = 0.035 + pixel * 1.4;
  float reach = 0.72 + heardAt(abs(p.x)) * VOICE * 1.6;
  vec3 base = vec3(0.105, 0.18, 0.7);
  float opposite = 1.0 - (1.0 - facing) * 0.46 - feather(thread, 9.0) * 0.045;
  base = mix(base, vec3(0.42, 0.5, 1.0), smoothstep(opposite - blur, opposite + blur, y) * 0.75);
  base = dye(base, vec3(1.0, 0.98, 0.94), 1.06, 0.0, thread, facing, reach, y, blur);
  base = dye(base, vec3(1.0, 0.68, 0.1), 0.76, 1.0, thread, facing, reach, y, blur);
  base = dye(base, vec3(0.86, 0.09, 0.27), 0.48, 2.0, thread, facing, reach, y, blur);
  base = dye(base, vec3(0.06, 0.09, 0.38), 0.21, 3.0, thread, facing, reach, y, blur);

  // Silk: soft light over the folds and a sharp gleam that runs along the threads
  vec3 w = turned(vec3(p, found.x), sines, cosines);
  vec3 view = normalize(vec3(0.0, 0.0, F) - w);
  normal = normalize(turned(normal, sines, cosines));
  if (dot(normal, view) < 0.0) normal = -normal;
  vec3 key = normalize(vec3(-0.45 + 0.35 * sin(uTime * 0.21), 0.75, 0.85));
  vec3 along = normalize(vec3(0.0, 1.0, 0.0) - normal * normal.y + vec3(0.0, 0.0, 0.0001));
  vec3 halfway = normalize(key + view);
  float th = dot(along, halfway);
  float gleam = pow(max(0.0, 1.0 - th * th), 120.0) * pow(max(0.0, dot(normal, halfway)), 9.0);
  float light = pow(max(0.0, 0.5 + 0.5 * dot(normal, key)), 1.7);
  float rim = pow(clamp(1.0 - dot(normal, view), 0.0, 1.0), 3.0);
  float fold = isRibbon ? 0.27 : (isStage ? 0.16 : 0.2);
  float hollow = mix(0.62, 1.0, smoothstep(-1.1, 0.55, found.x / fold));
  vec3 c = base * (0.2 + 1.02 * light) * hollow;
  c *= 0.8 + 0.24 * cos((fract(x) - 0.5) * 3.1416);
  c += (base * 0.55 + vec3(0.16, 0.15, 0.13)) * gleam * (0.7 + 0.35 * feather(thread, 5.0));
  c += vec3(0.3, 0.4, 1.0) * rim * 0.22;
  c = mix(c, 0.78 + (c - 0.78) * 0.3, step(0.78, c)); // bright spots keep the colour of the dye
  c = clamp(c, 0.0, 1.0);
  fragColor = vec4(c * alpha, alpha) + shadow * (1.0 - alpha);
}
