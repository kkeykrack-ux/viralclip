/* Pociones Revueltas — modelos 3D.
 * Cada objeto del juego (fichas, frascos, orbe, gato, piedra) es un modelo 3D descrito con
 * funciones de distancia y dibujado por trazado de rayos en WebGL, con luz principal, sombras
 * suaves, oclusión ambiental, brillos, reflejos del entorno y cristal con refracción.
 * Cada modelo se dibuja una sola vez y se guarda como imagen; el juego la usa como sprite.
 * Si el navegador no tiene WebGL, el juego sigue con los dibujos vectoriales de art.js.
 */
(function (root) {
  'use strict';
  const SIZE = 320;

  const VERT = 'attribute vec2 a;varying vec2 uv;void main(){uv=a;gl_Position=vec4(a,0.0,1.0);}';

  const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 uv;
uniform float uModel;   // 0-5 fichas, 6 frasco, 7 orbe, 8 gato, 9 piedra
uniform vec3 uCol;      // color del líquido del frasco
uniform float uStripe;  // 0 nada, 1 rayas horizontales, 2 verticales
uniform float uVar;     // gato: ojos cerrados · piedra: golpes que le quedan
uniform float uPix;     // tamaño de un píxel en unidades del mundo

const vec3 LIG = vec3(-0.5345, 0.7127, 0.4543);

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float sdEll(vec3 p, vec3 r) { float k0 = length(p / r); float k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / k1; }
float sdRoundCone(vec3 p, float r1, float r2, float h) {
  vec2 q = vec2(length(p.xz), p.y); float b = (r1 - r2) / h; float a = sqrt(1.0 - b * b); float k = dot(q, vec2(-b, a));
  if (k < 0.0) return length(q) - r1; if (k > a * h) return length(q - vec2(0.0, h)) - r2; return dot(q, vec2(a, b)) - r1;
}
float sdCylY(vec3 p, float h, float r) { vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h); return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)); }
float sdCylZ(vec3 p, float h, float r) { return sdCylY(p.xzy, h, r); }
float sdCapsule(vec3 p, vec3 a, vec3 b, float r) { vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - r; }
float sdBox(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
float sdStar(vec2 p, float r, float rf) {
  const vec2 k1 = vec2(0.809016994375, -0.587785252292); const vec2 k2 = vec2(-0.809016994375, -0.587785252292);
  p.x = abs(p.x); p -= 2.0 * max(dot(k1, p), 0.0) * k1; p -= 2.0 * max(dot(k2, p), 0.0) * k2; p.x = abs(p.x); p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0, 1); float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}

/* ---------- modelos ---------- */
float mushCap(vec3 p) { return smax(sdEll(p - vec3(0.0, 0.0, 0.0), vec3(0.88, 0.7, 0.88)), -0.04 - p.y, 0.1); }
float mushStem(vec3 p) { return sdRoundCone(p - vec3(0.0, -0.62, 0.0), 0.3, 0.24, 0.55); }
float mMush(vec3 p) { p.y -= 0.1; return smin(mushCap(p), mushStem(p), 0.06); }

vec3 leafSpace(vec3 p) { p.xy = rot(-0.78) * p.xy; p.z += 0.3 * p.x * p.x - 0.12 - 0.12 * p.y; return p; }
float mLeaf(vec3 p) {
  vec3 q = leafSpace(p);
  vec3 s = vec3(q.x, q.y, q.z * 3.0);
  float lens = (max(length(s - vec3(0.0, 0.864, 0.0)), length(s + vec3(0.0, 0.864, 0.0))) - 1.284) / 3.0;
  lens += 0.018 * exp(-q.y * q.y * 700.0);
  float stem = sdCapsule(q, vec3(-0.85, 0.0, 0.0), vec3(-1.15, -0.06, 0.04), 0.05);
  return smin(lens, stem, 0.05);
}

float mGem(vec3 p) {
  p.xz = rot(0.32) * p.xz;
  float d = -1e5;
  for (int i = 0; i < 6; i++) {
    float a = (float(i) + 0.5) * 1.0471976;
    float r = dot(p.xz, vec2(cos(a), sin(a)));
    d = max(d, r - 0.56);
    d = max(d, dot(vec2(r, p.y - 0.95), vec2(0.8137, 0.5812)));
    d = max(d, dot(vec2(r, p.y + 0.9), vec2(0.7926, -0.6097)));
  }
  return d - 0.02;
}

float mCoin(vec3 p) {
  p.yz = rot(0.38) * p.yz;
  float body = sdCylZ(p, 0.1, 0.68) - 0.08;
  float rec = sdCylZ(p - vec3(0.0, 0.0, 0.27), 0.12, 0.54);
  body = smax(body, -rec, 0.03);
  float st = max(sdStar(p.xy, 0.44, 0.45), abs(p.z - 0.06) - 0.08) - 0.025;
  return min(body, st);
}

float mMoon(vec3 p) {
  p.xy = rot(-0.35) * p.xy;
  vec3 q = vec3(p.xy, p.z * 2.3);
  float d = smax(length(q) - 0.86, -(length(q.xy - vec2(0.4, 0.24)) - 0.68), 0.06) / 2.3;
  return d - 0.03;
}

float mDrop(vec3 p) { vec3 q = vec3(p.x, p.y + 0.36, p.z * 1.12); return sdRoundCone(q, 0.54, 0.05, 1.1) / 1.12; }

float flaskGlass(vec3 p) {
  float b = length(p - vec3(0.0, -0.22, 0.0)) - 0.58;
  float n = sdCylY(p - vec3(0.0, 0.36, 0.0), 0.26, 0.17) - 0.02;
  float lip = sdCylY(p - vec3(0.0, 0.6, 0.0), 0.035, 0.21) - 0.02;
  return min(smin(b, n, 0.12), lip);
}
float flaskCork(vec3 p) { return sdCylY(p - vec3(0.0, 0.74, 0.0), 0.1, 0.15) - 0.03; }
float flaskLiquid(vec3 p) { return smax(length(p - vec3(0.0, -0.22, 0.0)) - 0.5, p.y + 0.02 - 0.03 * sin(p.x * 10.0), 0.03); }

float orbCore(vec3 p) { return length(p) - 0.42 - 0.04 * sin(p.x * 9.0 + p.y * 7.0) * sin(p.z * 8.0); }

float mCat(vec3 p) {
  float h = sdEll(p - vec3(0.0, -0.1, 0.0), vec3(0.66, 0.56, 0.52));
  vec3 q = vec3(abs(p.x), p.y, p.z);
  vec3 e = q - vec3(0.36, 0.22, -0.04); e.xy = rot(0.38) * e.xy;
  float ear = sdRoundCone(e, 0.21, 0.03, 0.5);
  float cheek = sdEll(q - vec3(0.17, -0.3, 0.3), vec3(0.25, 0.19, 0.22));
  return smin(smin(h, ear, 0.08), cheek, 0.08);
}

float potBody(vec3 p) {
  vec3 q = p - vec3(0.0, -0.05, 0.0);
  float outer = smax(length(q) - 0.82, q.y - 0.47, 0.04);
  float shell = smax(outer, -(length(q) - 0.73), 0.02);
  vec2 tq = vec2(length(q.xz) - 0.68, q.y - 0.47);
  float rim = length(tq) - 0.085;
  float d = smin(shell, rim, 0.04);
  for (int i = 0; i < 3; i++) {
    float a = float(i) * 2.0944 + 0.5;
    vec3 c = vec3(cos(a) * 0.48, -0.78, sin(a) * 0.48);
    d = smin(d, sdCapsule(q, c, c + vec3(0.0, -0.2, 0.0), 0.075), 0.05);
  }
  return d;
}
float potLiquid(vec3 p) { return sdCylY(p - vec3(0.0, 0.26, 0.0), 0.02, 0.72) - 0.01 + 0.012 * sin(p.x * 14.0) * sin(p.z * 12.0); }
float mStone(vec3 p) { return sdBox(p, vec3(0.82, 0.8, 0.42), 0.2) + (fbm(p * 3.2) - 0.5) * 0.09; }

float mapOuter(vec3 p) {
  if (uModel < 0.5) return mMush(p);
  if (uModel < 1.5) return mLeaf(p);
  if (uModel < 2.5) return mGem(p);
  if (uModel < 3.5) return mCoin(p);
  if (uModel < 4.5) return mMoon(p);
  if (uModel < 5.5) return mDrop(p);
  if (uModel < 6.5) return min(flaskGlass(p), flaskCork(p));
  if (uModel < 7.5) return length(p) - 0.76;
  if (uModel < 8.5) return mCat(p);
  if (uModel < 9.5) return mStone(p);
  return min(potBody(p), potLiquid(p));
}
float mapInner(vec3 p) { return uModel < 6.5 ? flaskLiquid(p) : orbCore(p); }

vec3 normalOuter(vec3 p) {
  const vec2 k = vec2(1.0, -1.0); const float e = 0.0015;
  return normalize(k.xyy * mapOuter(p + k.xyy * e) + k.yyx * mapOuter(p + k.yyx * e) + k.yxy * mapOuter(p + k.yxy * e) + k.xxx * mapOuter(p + k.xxx * e));
}
vec3 normalInner(vec3 p) {
  const vec2 k = vec2(1.0, -1.0); const float e = 0.0015;
  return normalize(k.xyy * mapInner(p + k.xyy * e) + k.yyx * mapInner(p + k.yyx * e) + k.yxy * mapInner(p + k.yxy * e) + k.xxx * mapInner(p + k.xxx * e));
}

float softShadow(vec3 ro, vec3 rd) {
  float res = 1.0, t = 0.03;
  for (int i = 0; i < 28; i++) {
    float h = mapOuter(ro + rd * t);
    res = min(res, 9.0 * h / t);
    t += clamp(h, 0.02, 0.2);
    if (res < 0.005 || t > 3.0) break;
  }
  return clamp(res, 0.0, 1.0);
}
float ambOcc(vec3 p, vec3 n) {
  float o = 0.0, s = 1.0;
  for (int i = 1; i <= 5; i++) { float h = 0.05 * float(i); o += (h - mapOuter(p + n * h)) * s; s *= 0.7; }
  return clamp(1.0 - 2.2 * o, 0.0, 1.0);
}
/* Entorno de estudio para los reflejos: techo claro, suelo oscuro y una caja de luz. */
vec3 envMap(vec3 r) {
  float y = r.y * 0.5 + 0.5;
  vec3 c = mix(vec3(0.12, 0.08, 0.2), vec3(0.95, 0.92, 1.0), smoothstep(0.3, 0.85, y));
  c += vec3(1.4) * smoothstep(0.9, 0.985, dot(r, LIG));
  c += vec3(0.5, 0.4, 0.9) * smoothstep(0.75, 1.0, dot(r, normalize(vec3(0.8, 0.1, 0.4)))) * 0.6;
  return c;
}
vec3 hue(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }

/* Material del punto p de la superficie exterior. */
void material(vec3 p, vec3 n, out vec3 alb, out float spec, out float shin, out float metal, out vec3 emi) {
  spec = 0.6; shin = 40.0; metal = 0.0; emi = vec3(0.0);
  if (uModel < 0.5) {
    vec3 q = p - vec3(0.0, 0.1, 0.0);
    if (mushCap(q) < mushStem(q) + 0.01) {
      alb = vec3(0.9, 0.09, 0.14) * (0.92 + 0.16 * fbm(p * 6.0));
      vec3 d = normalize(q);
      float dots = 0.0;
      dots = max(dots, smoothstep(0.955, 0.965, dot(d, normalize(vec3(0.0, 1.0, 0.25)))));
      dots = max(dots, smoothstep(0.975, 0.982, dot(d, normalize(vec3(0.62, 0.55, 0.55)))));
      dots = max(dots, smoothstep(0.975, 0.982, dot(d, normalize(vec3(-0.58, 0.6, 0.55)))));
      dots = max(dots, smoothstep(0.98, 0.986, dot(d, normalize(vec3(0.05, 0.42, 0.9)))));
      dots = max(dots, smoothstep(0.982, 0.988, dot(d, normalize(vec3(0.85, 0.35, -0.1)))));
      dots = max(dots, smoothstep(0.982, 0.988, dot(d, normalize(vec3(-0.85, 0.32, -0.1)))));
      alb = mix(alb, vec3(1.0, 0.97, 0.92), dots);
      if (q.y < 0.06) alb = mix(alb, vec3(0.95, 0.82, 0.7), smoothstep(0.06, -0.04, q.y));
      spec = 0.9; shin = 60.0;
    } else {
      alb = vec3(1.0, 0.93, 0.8) * (0.9 + 0.1 * noise(p * 20.0)); spec = 0.25; shin = 16.0; emi = vec3(0.22, 0.19, 0.15);
    }
  } else if (uModel < 1.5) {
    vec3 q = leafSpace(p);
    alb = mix(vec3(0.16, 0.66, 0.2), vec3(0.55, 0.95, 0.3), smoothstep(-0.9, 0.9, q.x)); emi = vec3(0.03, 0.12, 0.03);
    float vein = smoothstep(0.035, 0.0, abs(q.y));
    float side = smoothstep(0.05, 0.0, abs(fract((q.x - abs(q.y) * 1.3) * 3.2) - 0.5) - 0.42) * smoothstep(0.42, 0.05, abs(q.y));
    alb = mix(alb, vec3(0.75, 1.0, 0.45), max(vein, side * 0.5));
    if (q.x < -0.84) alb = vec3(0.35, 0.55, 0.15);
    spec = 0.7; shin = 50.0;
  } else if (uModel < 2.5) {
    float f = hash(floor(n * 3.0 + 10.0));
    alb = mix(vec3(0.05, 0.35, 0.95), vec3(0.35, 0.8, 1.0), f * 0.7);
    emi = vec3(0.05, 0.25, 0.6) * (0.5 + 0.5 * f);
    spec = 2.2; shin = 160.0;
  } else if (uModel < 3.5) {
    alb = vec3(1.0, 0.72, 0.18); metal = 1.0; spec = 1.6; shin = 70.0;
    vec3 q = p; q.yz = rot(0.38) * q.yz;
    float st = max(sdStar(q.xy, 0.44, 0.45), abs(q.z - 0.06) - 0.08) - 0.025;
    if (st < 0.01) alb = vec3(1.0, 0.82, 0.3);
    else if (length(q.xy) < 0.55 && q.z > 0.05) alb *= 0.82;
  } else if (uModel < 4.5) {
    alb = vec3(0.6, 0.28, 1.0) * (0.85 + 0.3 * fbm(p * 5.0));
    float cr = smoothstep(0.62, 0.7, noise(p * 6.0 + 3.0));
    alb *= 1.0 - cr * 0.25;
    spec = 1.0; shin = 70.0;
    emi = vec3(0.12, 0.04, 0.25);
  } else if (uModel < 5.5) {
    alb = vec3(1.0, 0.28, 0.68);
    spec = 1.8; shin = 110.0;
    emi = vec3(0.35, 0.05, 0.2) * (0.6 + 0.4 * n.z);
  } else if (uModel < 6.5) {
    alb = vec3(0.6, 0.36, 0.17) * (0.8 + 0.3 * noise(p * 25.0)); spec = 0.2; shin = 12.0;
  } else if (uModel < 8.5) {
    alb = vec3(0.1, 0.09, 0.15); spec = 0.45; shin = 24.0;
    vec3 q = vec3(abs(p.x), p.y, p.z);
    vec2 e = (q.xy - vec2(0.24, -0.02)) / vec2(0.13, 0.155);
    if (p.z > 0.2) {
      if (uVar > 0.5) {
        if (abs(q.y + 0.02) < 0.022 && abs(q.x - 0.24) < 0.12) { alb = vec3(1.0, 0.85, 0.25); emi = vec3(0.5, 0.4, 0.05); }
      } else if (length(e) < 1.0) {
        alb = vec3(1.0, 0.86, 0.15); emi = vec3(0.55, 0.42, 0.04); spec = 1.6; shin = 90.0;
        if (abs(q.x - 0.24) < 0.03 * (1.0 - e.y * e.y)) { alb = vec3(0.02); emi = vec3(0.0); }
      }
      if (length(vec2(p.x, (p.y + 0.17) * 1.4)) < 0.06) { alb = vec3(1.0, 0.55, 0.7); spec = 0.8; }
    }
    vec3 eq = q - vec3(0.36, 0.22, -0.04); eq.xy = rot(0.38) * eq.xy;
    if (eq.y > 0.1 && eq.y < 0.42 && p.z > 0.0 && length(eq.xz) < 0.13 * (1.0 - eq.y)) alb = vec3(1.0, 0.55, 0.72);
  } else if (uModel > 9.5) {
    if (potLiquid(p) < potBody(p)) {
      alb = uCol * 0.6; spec = 1.2; shin = 60.0;
      float b = smoothstep(0.7, 0.78, noise(p * 9.0));
      emi = uCol * (0.75 + 0.35 * fbm(p * 5.0)) + vec3(0.6, 1.0, 0.5) * b * 0.5;
    } else {
      alb = vec3(0.17, 0.14, 0.22) * (0.8 + 0.4 * fbm(p * 6.0)); spec = 1.2; shin = 50.0;
      float inside = step(length(p.xz), 0.62) * step(0.0, p.y);
      emi = uCol * 0.35 * inside;
    }
  } else {
    alb = vec3(0.6, 0.56, 0.68) * (0.75 + 0.5 * fbm(p * 4.0));
    spec = 0.25; shin = 14.0;
    if (uVar < 1.5) {
      float c = abs(noise(p * vec3(3.0, 3.0, 2.0) + 7.0) - 0.5);
      alb *= mix(0.25, 1.0, smoothstep(0.015, 0.05, c));
    }
  }
  if (uStripe > 0.5 && uModel < 5.5) {
    float k = uStripe < 1.5 ? p.y : p.x;
    float band = smoothstep(0.06, 0.02, abs(fract(k * 2.6 + 0.25) - 0.5) - 0.18);
    alb = mix(alb, vec3(1.0, 0.98, 0.95), band * 0.9);
    spec = max(spec, 1.0);
  }
}

vec3 lighting(vec3 p, vec3 n, vec3 v, vec3 alb, float spec, float shin, float metal, vec3 emi) {
  float dif = clamp(dot(n, LIG), 0.0, 1.0);
  float sh = dif > 0.0 ? softShadow(p + n * 0.01, LIG) : 0.0;
  float oc = ambOcc(p, n);
  vec3 hemi = mix(vec3(0.28, 0.22, 0.4), vec3(0.8, 0.85, 1.0), n.y * 0.5 + 0.5);
  vec3 hv = normalize(LIG + v);
  float sp = pow(clamp(dot(n, hv), 0.0, 1.0), shin) * spec * sh * (shin + 8.0) / 48.0;
  float fr = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 4.0);
  vec3 refl = envMap(reflect(-v, n));
  vec3 col;
  if (metal > 0.5) {
    col = alb * (0.22 * hemi * oc + 0.55 * dif * sh) + alb * refl * 0.75 * oc + sp * mix(vec3(1.0), alb, 0.35);
  } else {
    col = alb * (1.15 * dif * sh * vec3(1.0, 0.96, 0.9) + 0.5 * hemi * oc) + sp * vec3(1.0) + refl * fr * 0.4 * oc;
  }
  col += vec3(0.55, 0.45, 1.0) * fr * (uModel > 7.5 && uModel < 8.5 ? 0.9 : 0.3);
  return col + emi;
}

void main() {
  vec3 fw = normalize(vec3(0.0, -0.36, -1.0));
  vec3 rt = vec3(1.0, 0.0, 0.0);
  vec3 up = normalize(cross(rt, fw));
  vec2 sc = uv * 1.5;
  vec3 ro = rt * sc.x + up * sc.y - fw * 4.0;
  vec3 rd = fw;
  float t = 2.0, dmin = 1e5, tmin = 0.0;
  bool hit = false;
  for (int i = 0; i < 140; i++) {
    float d = mapOuter(ro + rd * t);
    if (d < dmin) { dmin = d; tmin = t; }
    if (d < 0.0008) { hit = true; break; }
    t += d * 0.9;
    if (t > 6.5) break;
  }
  float alpha = 1.0;
  if (!hit) {
    if (dmin > uPix * 1.2) { gl_FragColor = vec4(0.0); return; }
    t = tmin; alpha = clamp(1.0 - dmin / (uPix * 1.2), 0.0, 1.0);
  }
  vec3 p = ro + rd * t;
  vec3 n = normalOuter(p);
  vec3 v = -rd;
  vec3 col;
  bool glass = (uModel > 5.5 && uModel < 6.5 && flaskGlass(p) < flaskCork(p)) || (uModel > 6.5 && uModel < 7.5);
  if (glass) {
    float F = 0.06 + 0.94 * pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 4.0);
    vec3 refl = envMap(reflect(rd, n));
    float sp = pow(clamp(dot(n, normalize(LIG + v)), 0.0, 1.0), 180.0) * 3.0;
    vec3 rd2 = refract(rd, n, 0.75);
    float t2 = 0.01; bool hit2 = false;
    for (int i = 0; i < 64; i++) {
      float d = mapInner(p + rd2 * t2);
      if (d < 0.001) { hit2 = true; break; }
      t2 += d;
      if (t2 > 2.0) break;
    }
    if (hit2) {
      vec3 q = p + rd2 * t2, m = normalInner(q);
      vec3 base;
      if (uModel < 6.5) {
        base = uCol * (0.55 + 0.6 * clamp(dot(m, LIG), 0.0, 1.0)) + uCol * 0.35;
        float bub = smoothstep(0.75, 0.8, noise(q * 14.0));
        base = mix(base, vec3(1.0), bub * 0.5);
        if (m.y > 0.8) base = mix(base, vec3(1.0), 0.25);
      } else {
        float h = atan(q.y, q.x) / 6.2832 + q.z * 0.4 + 0.15 * sin(q.x * 6.0);
        base = mix(hue(h), vec3(1.0), 0.18) * (0.8 + 0.5 * clamp(dot(m, LIG), 0.0, 1.0));
        base += vec3(1.0) * pow(clamp(dot(m, -rd2), 0.0, 1.0), 6.0) * 0.6;
      }
      col = base * (1.0 - F) * 0.95 + refl * F + vec3(sp);
    } else {
      col = refl * F + vec3(0.75, 0.88, 1.0) * 0.1 + vec3(sp);
      alpha *= clamp(0.28 + F * 0.9 + sp, 0.0, 1.0);
    }
    col += vec3(0.6, 0.8, 1.0) * pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.0) * 0.25;
  } else {
    vec3 alb, emi; float spec, shin, metal;
    material(p, n, alb, spec, shin, metal, emi);
    col = lighting(p, n, v, alb, spec, shin, metal, emi);
  }
  col = col / (1.0 + col * 0.12);
  col = pow(clamp(col, 0.0, 1.0), vec3(0.97));
  gl_FragColor = vec4(col * alpha, alpha);
}`;

  const R = { ok: false, size: SIZE };
  let gl = null, cv = null, prog = null, loc = null, tried = false;
  const cache = new Map();

  function init() {
    tried = true;
    try {
      cv = document.createElement('canvas');
      cv.width = cv.height = SIZE;
      gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false, depth: false, stencil: false });
      if (!gl) return false;
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
      const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, FRAG);
      if (!vs || !fs) return false;
      prog = gl.createProgram();
      gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
      gl.useProgram(prog);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const a = gl.getAttribLocation(prog, 'a');
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      loc = {};
      ['uModel', 'uCol', 'uStripe', 'uVar', 'uPix'].forEach((n) => { loc[n] = gl.getUniformLocation(prog, n); });
      gl.viewport(0, 0, SIZE, SIZE);
      R.ok = true;
    } catch (e) {
      R.ok = false;
    }
    return R.ok;
  }

  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

  /* Devuelve un lienzo SIZE×SIZE con el modelo dibujado; el lienzo cubre 1,5 veces la ficha. */
  R.get = function (model, opts) {
    opts = opts || {};
    const res = opts.res || SIZE;
    const key = [model, opts.color || '', opts.stripe || 0, opts.v || 0, res].join('|');
    if (cache.has(key)) return cache.get(key);
    if (!tried) init();
    if (!R.ok) return null;
    gl.uniform1f(loc.uModel, model);
    const c = opts.color ? hexRgb(opts.color) : [1, 1, 1];
    gl.uniform3f(loc.uCol, c[0], c[1], c[2]);
    gl.uniform1f(loc.uStripe, opts.stripe || 0);
    gl.uniform1f(loc.uVar, opts.v || 0);
    if (cv.width !== res) { cv.width = cv.height = res; gl.viewport(0, 0, res, res); }
    gl.uniform1f(loc.uPix, 3 / res);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const out = document.createElement('canvas');
    out.width = out.height = res;
    out.getContext('2d').drawImage(cv, 0, 0);
    cache.set(key, out);
    return out;
  };
  R.available = function () { if (!tried) init(); return R.ok; };

  root.PR = root.PR || {};
  root.PR.Modelos = R;
})(typeof window !== 'undefined' ? window : globalThis);
