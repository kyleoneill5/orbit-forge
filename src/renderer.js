import { getPart, PARTS } from './parts.js';
import { layout, analyze } from './build.js';
import { localToWorld } from './sim.js';
import { atmosphere } from './physics.js';
import { worldPlatforms } from './sim.js';
import { sampleHeight } from './terrain.js';
import { makePlanetAtlas } from './planettex.js';

const VERT_FS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const WORLD_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec2 uCam;
uniform float uRoll;
uniform float uZoom;
uniform float uTime;
uniform float uAlt;
uniform float uOct;
uniform sampler2D uAtlas;
uniform float uHasTex;
uniform int uMode;
uniform int uCount;
uniform vec4 uBody[8];
uniform vec4 uExtra[8];
out vec4 frag;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p);
  float a = hash(i), b = hash(i+vec2(1.0,0.0)), c = hash(i+vec2(0.0,1.0)), d = hash(i+vec2(1.0,1.0));
  vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(a,b,u.x), mix(c,d,u.x), u.y);
}
float fbm(vec2 p){
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 5; i++) {
    if (float(i) >= uOct) break;
    v += a * noise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

vec2 worldAt(vec2 fc) {
  vec2 r = (fc - uRes * 0.5) / max(uZoom, 1e-6);
  float c = cos(uRoll);
  float s = sin(uRoll);
  vec2 d = vec2(c * r.x + s * r.y, -s * r.x + c * r.y);
  return uCam + d;
}

void main() {
  vec2 w = worldAt(gl_FragCoord.xy);
  vec3 sun = normalize(vec3(cos(uTime * 0.015), sin(uTime * 0.015), 0.42));
  vec3 col = vec3(0.0);
  float glow = 0.0;

  if (uMode == 1) {
    float ny = w.y;
    vec3 wall = mix(vec3(0.11, 0.12, 0.15), vec3(0.22, 0.23, 0.27), smoothstep(30.0, -20.0, ny));
    wall += vec3(0.02, 0.02, 0.025) * noise(w * 0.05);
    float lamp = exp(-pow(w.x * 0.035, 2.0)) * exp(-abs(ny) * 0.012);
    wall += vec3(0.34, 0.32, 0.28) * lamp;
    float floorMask = smoothstep(uAlt + 10.0, uAlt, ny);
    float grit = noise(w * vec2(0.55, 0.2));
    float seam = smoothstep(0.06, 0.0, abs(fract(w.x * 0.22) - 0.5) - 0.46);
    vec3 floor = vec3(0.34, 0.35, 0.37) * (0.82 + 0.28 * grit);
    floor *= 1.0 - seam * 0.3;
    wall = mix(wall, floor, floorMask);
    frag = vec4(wall, 1.0);
    return;
  }

  if (uMode == 2) {
    vec2 g = abs(fract(w / 80000.0) - 0.5);
    float grid = smoothstep(0.49, 0.5, max(g.x, g.y));
    col = vec3(0.012, 0.016, 0.022) + vec3(0.04, 0.1, 0.12) * (1.0 - grid);
    frag = vec4(col, 1.0);
    return;
  }

  vec2 sp = floor(gl_FragCoord.xy);
  float star = step(0.985, hash(sp));
  float bright = step(0.997, hash(sp + 19.0));
  float band = exp(-pow((gl_FragCoord.x / uRes.x) * 0.35 + gl_FragCoord.y / uRes.y - 0.82, 2.0) * 80.0);
  vec3 sky = vec3(0.9, 0.93, 1.0) * star * (0.25 + bright * 1.6);
  sky += vec3(0.22, 0.28, 0.48) * band * 0.22;

  float covered = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= uCount) break;
    vec2 c = uBody[i].xy;
    float R = uBody[i].z;
    float kind = uBody[i].w;
    vec2 d = w - c;
    float dist = length(d);
    float limb = R * (kind > 6.5 ? 1.35 : 1.045);
    if (dist > limb) continue;
    vec2 p = d / R;
    float inside = 1.0 - dot(p, p);
    vec3 N = vec3(0.0);
    float ndl = 0.0;
    if (inside > 0.0) {
      float z = sqrt(inside);
      N = normalize(vec3(p, z));
      ndl = dot(N, sun);
    }
    float lon = atan(d.y, d.x) + uExtra[i].x;
    float face = inside > 0.0 ? sqrt(inside) : 0.0;
    vec2 macro = vec2(lon * 2.4, face * 3.0);
    float cont = fbm(macro);
    float grit = fbm(vec2(lon * R / 6000.0, face * 18.0));
    float n = mix(cont, cont * 0.65 + grit * 0.35, clamp(uZoom * R / uRes.y, 0.0, 1.0));
    vec3 albedo = mix(vec3(0.45, 0.16, 0.08), vec3(0.62, 0.34, 0.16), n);
    float ocean = 0.0;
    float clouds = uExtra[i].y;
    float lights = uExtra[i].z;
    if (kind < 0.5) {
      ocean = smoothstep(0.46, 0.4, n);
      vec3 land = mix(vec3(0.10, 0.24, 0.09), vec3(0.34, 0.36, 0.18), fbm(macro * 2.2));
      land = mix(land, vec3(0.62, 0.60, 0.54), smoothstep(0.74, 0.9, n));
      vec3 sea = mix(vec3(0.01, 0.06, 0.16), vec3(0.03, 0.20, 0.42), face);
      albedo = mix(land, sea, ocean);
    } else if (kind < 1.5) {
      float crater = smoothstep(0.2, 0.0, abs(fbm(macro * 4.0) - 0.55));
      albedo = mix(vec3(0.55, 0.54, 0.52), vec3(0.22, 0.21, 0.2), n);
      albedo *= 1.0 - crater * 0.45;
    } else if (kind < 2.5) {
      albedo = mix(vec3(0.35, 0.12, 0.06), vec3(0.72, 0.36, 0.18), n);
      albedo = mix(albedo, vec3(0.82, 0.78, 0.7), smoothstep(0.78, 0.9, n) * 0.6);
    } else if (kind < 3.5) {
      albedo = mix(vec3(0.72, 0.55, 0.22), vec3(0.9, 0.78, 0.4), fbm(macro * 1.4));
      clouds = 1.0;
    } else if (kind < 4.5) {
      float band = sin((face - 0.5) * 28.0 + fbm(vec2(lon * 3.0, uTime * 0.02)) * 2.0);
      albedo = mix(vec3(0.55, 0.36, 0.18), vec3(0.86, 0.75, 0.55), band * 0.5 + 0.5);
      clouds = 0.35;
    } else if (kind < 5.5) {
      albedo = mix(vec3(0.75, 0.82, 0.86), vec3(0.45, 0.55, 0.62), n);
    } else if (kind > 6.5) {
      albedo = vec3(1.0, 0.86, 0.45) * (0.8 + 0.2 * fbm(macro * 2.0 + uTime * 0.05));
      ndl = 1.0;
    } else {
      albedo = mix(vec3(0.35, 0.32, 0.3), vec3(0.62, 0.58, 0.52), n);
    }

    float useTex = 0.0;
    if (uHasTex > 0.5 && inside > 0.0 && uAlt >= 12000.0 && kind < 6.5) {
      float z = sqrt(inside);
      float lat = asin(clamp(p.y, -1.0, 1.0));
      float lonS = atan(p.x, max(z, 0.001)) + uExtra[i].x;
      float uu = fract(lonS * 0.159154943 + 0.5);
      float vv = clamp(lat * 0.318309886 + 0.5, 0.0, 0.999);
      float row = kind < 0.5 ? 0.0 : min(kind + 1.0, 7.0);
      albedo = texture(uAtlas, vec2(uu, 1.0 - (row + vv) / 8.0)).rgb;
      if (kind < 0.5) {
        vec3 cl = texture(uAtlas, vec2(fract(uu + 0.37), 1.0 - (1.0 + vv) / 8.0)).rgb;
        float cm = smoothstep(0.22, 0.55, cl.r);
        albedo = mix(albedo, vec3(0.95, 0.96, 0.98), cm);
        ocean = smoothstep(0.02, 0.14, albedo.b - max(albedo.r, albedo.g));
      } else {
        ocean = 0.0;
        clouds = 0.0;
      }
      useTex = 1.0;
    }

    if (inside > 0.0 && uAlt < 12000.0 && kind < 6.5) {
      float depth = R - dist;
      vec3 soil = kind < 0.5 ? vec3(0.015, 0.07, 0.14) : albedo * 0.38;
      float haze = exp(-depth / 40.0);
      vec3 lit = mix(soil, vec3(0.42, 0.55, 0.7), clamp(haze, 0.0, 0.38));
      col = lit;
      covered = 1.0;
    } else if (inside > 0.0 && useTex > 0.5) {
      float diff = clamp(ndl * 0.82 + 0.22, 0.1, 1.0);
      vec3 lit = albedo * (0.08 + diff);
      if (kind < 0.5) {
        vec3 Hh = normalize(sun + vec3(0.0, 0.15, 1.0));
        float spec = pow(max(dot(N, Hh), 0.0), 48.0);
        lit += vec3(0.7, 0.85, 1.0) * spec * max(ndl, 0.0) * ocean * 0.35;
        float night = smoothstep(-0.15, -0.55, ndl) * (1.0 - ocean);
        float city = step(0.93, hash(floor(vec2(lon * 120.0, face * 80.0))));
        lit += vec3(1.0, 0.78, 0.42) * city * night * 0.7;
      }
      float fres = pow(1.0 - face, 2.6);
      lit += vec3(0.45, 0.68, 1.0) * fres * 0.22;
      col = lit;
      covered = 1.0;
    } else if (inside > 0.0) {
      float diff = kind > 6.5 ? 1.0 : max(ndl, 0.0);
      float wrapL = kind > 6.5 ? 0.0 : pow(1.0 - face, 1.4);
      vec3 lit = albedo * (0.045 + diff * 0.95) + albedo * wrapL * 0.15;
      if (ocean > 0.5 && kind < 0.5) {
        vec3 V = vec3(0.0, 0.0, 1.0);
        vec3 H = normalize(sun + V);
        float spec = pow(max(dot(N, H), 0.0), 48.0);
        lit += vec3(0.75, 0.88, 1.0) * spec * diff;
      }
      if (clouds > 0.01) {
        float cl = fbm(vec2(lon * 3.2 + uTime * 0.012, face * 5.0));
        float cm = smoothstep(0.52, 0.78, cl) * clouds;
        lit = mix(lit, vec3(0.62, 0.66, 0.7) * (0.35 + diff * 0.55), cm);
      }
      if (lights > 0.5) {
        float night = smoothstep(0.15, -0.05, ndl) * (1.0 - ocean);
        float city = step(0.78, hash(floor(vec2(lon * 90.0, face * 70.0))));
        lit += vec3(1.0, 0.78, 0.42) * city * night * 0.9;
      }
      float fres = pow(1.0 - face, 2.2);
      vec3 rim = mix(vec3(0.28, 0.48, 0.82), vec3(0.85, 0.45, 0.22), smoothstep(0.2, 0.85, 1.0 - max(dot(normalize(vec3(d, 0.0)), sun), 0.0)));
      lit += rim * fres * 0.28;
      lit = mix(vec3(0.32, 0.45, 0.62), lit, smoothstep(0.0, 0.22, face));
      lit *= 0.72;
      col = mix(col, lit, covered > 0.5 ? 0.0 : 1.0);
      covered = 1.0;
      glow = max(glow, fres);
    } else {
      float limbM = uAlt > 18000.0 ? max(R * 0.055, 30.0) : 20.0;
      float h = (dist - R) / limbM;
      if (h > 0.0 && h < 1.7) {
        float g = pow(clamp(1.0 - h / 1.7, 0.0, 1.0), 1.35);
        vec3 rim = uAlt > 18000.0 ? vec3(0.42, 0.7, 1.0) : vec3(0.62, 0.74, 0.88);
        col += rim * g * (uAlt > 18000.0 ? 1.05 : 0.22);
      }
    }
  }

  if (covered < 0.5 && uMode != 2) {
    vec3 horiz = vec3(0.62, 0.74, 0.84);
    vec3 zen = vec3(0.05, 0.16, 0.38);
    float elev = 0.4;
    elev = gl_FragCoord.y / uRes.y;
    vec3 grad = mix(horiz, zen, smoothstep(0.05, 0.62, elev));
    float space = smoothstep(25000.0, 70000.0, uAlt);
    grad = mix(grad, vec3(0.0), space);
    col += grad;
    col += sky * mix(smoothstep(0.25, 0.9, elev) * (1.0 - smoothstep(6000.0, 30000.0, uAlt)), 1.0, space);
  }
  frag = vec4(col, 1.0);
}`;

const SPRITE_VS = `#version 300 es
layout(location=0) in vec2 aClip;
layout(location=1) in vec2 aUv;
layout(location=2) in vec3 aCol;
layout(location=3) in vec3 aPack;
out vec2 vUv;
out vec3 vCol;
out vec3 vPack;
void main() {
  vUv = aUv; vCol = aCol; vPack = aPack;
  gl_Position = vec4(aClip, 0.0, 1.0);
}`;

const SPRITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vCol;
in vec3 vPack;
out vec4 frag;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), u.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), u.x), u.y);
}
void main() {
  if (vPack.x > 0.48 && vPack.x < 0.62) {
    float n = noise(vUv * vec2(22.0, 9.0));
    float seam = smoothstep(0.035, 0.0, abs(fract(vUv.x * 5.0) - 0.5) - 0.47);
    float joint = smoothstep(0.02, 0.0, abs(fract(vUv.y * 3.0) - 0.5) - 0.48);
    vec3 conc = vCol * (0.72 + 0.4 * n);
    conc *= 1.0 - seam * 0.28 - joint * 0.18;
    frag = vec4(conc * (0.62 + 0.38 * vUv.y), 1.0);
    return;
  }
  if (vPack.x > 0.93) {
    vec2 uv = vUv - 0.5;
    float d = length(uv);
    float n = noise(vUv * vec2(5.0, 4.0) + vPack.y * 17.0);
    float n2 = noise(vUv * vec2(11.0, 9.0) - vPack.y * 9.0);
    float puff = smoothstep(0.58, 0.0, d + (0.5 - n) * 0.32);
    float alpha = puff * vPack.z * (0.45 + 0.55 * n2);
    vec3 warm = vCol * mix(0.42, 1.0, smoothstep(0.05, 0.72, vUv.y));
    frag = vec4(warm, alpha);
    return;
  }
  float x = vUv.x * 2.0 - 1.0;
  float z = sqrt(max(0.0, 1.0 - x * x));
  vec3 N = normalize(vec3(x * 0.96, 0.08, z));
  vec3 sun = normalize(vec3(0.45, 0.62, 0.64));
  float diff = max(dot(N, sun), 0.0);
  float wrap = pow(clamp(0.5 + 0.5 * dot(N, sun), 0.0, 1.0), 1.3);
  vec3 V = vec3(0.0, 0.15, 1.0);
  vec3 H = normalize(sun + V);
  float spec = pow(max(dot(N, H), 0.0), mix(36.0, 10.0, vPack.x));
  float edge = smoothstep(0.0, 0.22, z);
  float joint = smoothstep(0.07, 0.0, vUv.y) + smoothstep(0.93, 1.0, vUv.y) * 0.65;
  float seam = smoothstep(0.018, 0.0, abs(vUv.y - 0.62) - 0.004);
  float seam2 = smoothstep(0.012, 0.0, abs(vUv.y - 0.28) - 0.003);
  vec3 albedo = vCol;
  albedo *= 0.45 + 0.55 * edge;
  albedo = mix(albedo * 0.28, albedo, 1.0 - joint);
  albedo *= 1.0 - seam * 0.45 - seam2 * 0.28;
  vec3 soot = vec3(0.04, 0.035, 0.03);
  albedo = mix(albedo, soot, vPack.z * smoothstep(0.8, 0.1, vUv.y));
  vec3 lit = albedo * (0.07 + wrap * 0.95) + vec3(1.0, 0.97, 0.92) * spec * (1.0 - vPack.x) * 0.7;
  lit += vec3(1.0, 0.55, 0.18) * vPack.y * albedo;
  frag = vec4(lit, 1.0);
}`;

const PLUME_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vCol;
in vec3 vPack;
uniform float uTime;
out vec4 frag;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), u.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), u.x), u.y);
}
void main() {
  float atm = vPack.y;
  float thr = vPack.z;
  float y = vUv.y;
  float x = abs(vUv.x - 0.5) * 2.0;
  float n = noise(vec2(vUv.x * 4.0, y * 7.0 - uTime * (6.0 + thr * 10.0)));
  float n2 = noise(vec2(vUv.x * 9.0 + 3.0, y * 13.0 - uTime * 14.0));
  float wobble = (n - 0.5) * 0.34 * smoothstep(0.02, 0.35, y);
  float edge = smoothstep(1.08, 0.25, x + wobble);
  float core = smoothstep(0.28, 0.0, x) * smoothstep(0.55, 0.0, y);
  float fade = smoothstep(1.0, 0.0, y);
  vec3 sheath = vCol * (0.85 + 0.3 * n2);
  vec3 rgb = mix(sheath, vec3(2.2, 1.85, 1.35), core);
  float bands = abs(fract(y * mix(7.0, 3.2, 1.0 - atm)) - 0.42);
  float dia = smoothstep(0.1, 0.0, bands) * smoothstep(0.55, 0.08, x) * smoothstep(0.62, 0.04, y);
  dia *= smoothstep(0.2, 0.5, atm);
  rgb += vec3(2.0, 1.35, 0.55) * dia;
  float alpha = edge * fade * (0.78 + 0.18 * atm) * max(thr, 0.25);
  alpha *= 0.8 + 0.2 * n2;
  frag = vec4(rgb * alpha, alpha);
}`;

const COMP_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uRes;
uniform float uTime;
uniform float uBloomAmt;
in vec2 vUv;
out vec4 frag;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 bloom = texture(uBloom, uv).rgb;
  vec3 scene = texture(uScene, uv).rgb;
  float vig = smoothstep(1.2, 0.3, length(uv - 0.5));
  vec3 col = (scene + bloom * uBloomAmt) * mix(0.94, 1.0, vig);
  frag = vec4(col, 1.0);
}`;

const COMP_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const BLUR_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uDir;
uniform vec2 uRes;
out vec4 frag;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 px = uDir / uRes;
  vec3 c = texture(uTex, uv).rgb * 0.227;
  c += texture(uTex, uv + px * 1.4).rgb * 0.194;
  c += texture(uTex, uv - px * 1.4).rgb * 0.194;
  c += texture(uTex, uv + px * 3.3).rgb * 0.122;
  c += texture(uTex, uv - px * 3.3).rgb * 0.122;
  c += texture(uTex, uv + px * 5.5).rgb * 0.07;
  c += texture(uTex, uv - px * 5.5).rgb * 0.07;
  frag = vec4(c, 1.0);
}`;

const THR_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uRes;
out vec4 frag;
void main() {
  vec3 c = texture(uTex, gl_FragCoord.xy / uRes).rgb;
  float l = max(c.r, max(c.g, c.b));
  frag = vec4(c * smoothstep(0.72, 1.05, l), 1.0);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(s) || 'shader');
  }
  return s;
}
function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
  return p;
}

function kindId(body) {
  const k = body?.kind || body?.surface;
  if (k === 'earth') return 0;
  if (k === 'moon') return 1;
  if (k === 'mars') return 2;
  if (k === 'venus') return 3;
  if (k === 'gas') return 4;
  if (k === 'ice') return 5;
  if (body?.surface === 'star') return 7;
  return 6;
}

function plumeId(name) {
  if (name === 'methalox') return 1;
  if (name === 'spike' || name === 'hydro') return 2;
  if (name === 'solid') return 3;
  if (name === 'nuclear') return 4;
  if (name === 'fusion') return 5;
  if (name === 'ion') return 6;
  return 0;
}

function metalColor(def) {
  if (def.shape === 'tank-ship' || def.shape === 'tank-silver' || def.id?.includes('colossus') || def.id?.includes('ship') || def.id?.includes('wyvern') || def.id?.includes('crown')) {
    return [0.72, 0.74, 0.78];
  }
  if (def.category === 'Engines' || def.engine) return [0.55, 0.58, 0.62];
  if (def.shape === 'capsule' || def.shape === 'pod') return [0.82, 0.86, 0.84];
  if (def.shape === 'fairing' || def.shape === 'cone' || def.shape === 'shipnose' || def.id === 'tank-booster' || def.id === 'tank-upper' || def.shape === 'tank-aether') {
    return [0.9, 0.91, 0.93];
  }
  if (def.shape === 'grid' || def.shape === 'grid-h' || def.shape === 'fin' || def.shape === 'flap' || def.shape === 'leg') return [0.78, 0.8, 0.84];
  if (def.shape === 'solid') return [0.45, 0.2, 0.14];
  if (def.shape === 'phantom') return [0.12, 0.12, 0.14];
  if (def.shape === 'plane') return [0.75, 0.78, 0.82];
  return [0.7, 0.72, 0.76];
}

function paintIcon(part) {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#121418';
  g.fillRect(0, 0, 96, 128);
  const col = metalColor(part);
  const css = `rgb(${col.map((v) => Math.round(v * 255)).join(',')})`;
  const grd = g.createLinearGradient(18, 0, 78, 0);
  grd.addColorStop(0, '#2a3038');
  grd.addColorStop(0.35, '#f2f4f6');
  grd.addColorStop(0.5, css);
  grd.addColorStop(1, '#3a424c');
  g.fillStyle = grd;
  const h = part.engine ? 70 : 100;
  g.fillRect(30, 128 - h - 10, 36, h);
  g.strokeStyle = 'rgba(0,0,0,0.45)';
  g.lineWidth = 1;
  for (let y = 128 - h; y < 118; y += 14) {
    g.beginPath();
    g.moveTo(30, y);
    g.lineTo(66, y);
    g.stroke();
  }
  if (part.engine) {
    g.fillStyle = part.plume === 'methalox' ? '#9ecbff' : '#ffb15a';
    g.beginPath();
    g.moveTo(34, 118);
    g.lineTo(62, 118);
    g.lineTo(70, 126);
    g.lineTo(26, 126);
    g.fill();
  }
  if (part.shape === 'grid' || part.shape === 'grid-h' || part.shape === 'fin') {
    g.clearRect(0, 0, 96, 128);
    g.fillStyle = '#121418';
    g.fillRect(0, 0, 96, 128);
    g.strokeStyle = '#d5dbe3';
    g.strokeRect(18, 28, 60, 72);
    g.beginPath();
    for (let i = 1; i < 4; i++) {
      g.moveTo(18 + i * 15, 28);
      g.lineTo(18 + i * 15, 100);
      g.moveTo(18, 28 + i * 18);
      g.lineTo(78, 28 + i * 18);
    }
    g.stroke();
  }
  return c.toDataURL('image/png');
}

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    powerPreference: 'high-performance',
  });
  if (!gl) throw new Error('WebGL2 is required');
  const worldProg = program(gl, VERT_FS, WORLD_FS);
  const spriteProg = program(gl, SPRITE_VS, SPRITE_FS);
  const plumeProg = program(gl, SPRITE_VS, PLUME_FS);
  const compProg = program(gl, COMP_VS, COMP_FS);
  const blurProg = program(gl, COMP_VS, BLUR_FS);
  const thrProg = program(gl, COMP_VS, THR_FS);

  const planetTex = tex();
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, makePlanetAtlas());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

  const spriteBuf = gl.createBuffer();
  const plumeBuf = gl.createBuffer();
  let spriteData = new Float32Array(65536);
  let plumeData = new Float32Array(65536);
  const icons = new Map();
  for (const p of PARTS) icons.set(p.id, paintIcon(p));

  const smoke = [];
  const maxSmoke = 800;
  let scene = null;
  let ping = null;
  let pong = null;
  let bw = 1;
  let bh = 1;
  let rw = 1;
  let rh = 1;
  const cam = { x: 0, y: 0, roll: 0, zoom: 1 };
  const hits = { moon: null };
  let quality = 'high';

  function tex() {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function makeTarget(w, h) {
    const t = tex();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { f, t, w, h };
  }
  function resize(cssW, cssH, q) {
    quality = q || quality;
    const cap = quality === 'low' ? 1 : quality === 'medium' ? 1.25 : 1.75;
    const dpr = Math.min(window.devicePixelRatio || 1, cap);
    rw = Math.max(2, Math.floor(cssW * dpr));
    rh = Math.max(2, Math.floor(cssH * dpr));
    canvas.width = rw;
    canvas.height = rh;
    bw = Math.max(2, rw >> 1);
    bh = Math.max(2, rh >> 1);
    scene = makeTarget(rw, rh);
    ping = makeTarget(bw, bh);
    pong = makeTarget(bw, bh);
  }

  function toClip(x, y) {
    const dx = x - cam.x;
    const dy = y - cam.y;
    const c = Math.cos(cam.roll);
    const s = Math.sin(cam.roll);
    const rx = c * dx - s * dy;
    const ry = s * dx + c * dy;
    return [(rx * cam.zoom) / (cam.cssW * 0.5), (ry * cam.zoom) / (cam.cssH * 0.5)];
  }
  function projectCss(x, y) {
    const [cx, cy] = toClip(x, y);
    return { x: (cx * 0.5 + 0.5) * cam.cssW, y: (0.5 - cy * 0.5) * cam.cssH };
  }
  function unproject(sx, sy) {
    const clipX = (sx / cam.cssW) * 2 - 1;
    const clipY = 1 - (sy / cam.cssH) * 2;
    const rx = (clipX * cam.cssW * 0.5) / cam.zoom;
    const ry = (clipY * cam.cssH * 0.5) / cam.zoom;
    const c = Math.cos(cam.roll);
    const s = Math.sin(cam.roll);
    const dx = c * rx + s * ry;
    const dy = -s * rx + c * ry;
    return { x: cam.x + dx, y: cam.y + dy };
  }

  function push(arr, n, ax, ay, bu, bv, cr, cg, cb, p0, p1, p2) {
    const o = n * 10;
    if (o + 10 > arr.length) return n;
    arr[o] = ax; arr[o + 1] = ay; arr[o + 2] = bu; arr[o + 3] = bv;
    arr[o + 4] = cr; arr[o + 5] = cg; arr[o + 6] = cb;
    arr[o + 7] = p0; arr[o + 8] = p1; arr[o + 9] = p2;
    return n + 1;
  }
  function quad(arr, n, pts, uvs, col, pack) {
    const order = [0, 1, 2, 0, 2, 3];
    for (const i of order) {
      n = push(arr, n, pts[i][0], pts[i][1], uvs[i][0], uvs[i][1], col[0], col[1], col[2], pack[0], pack[1], pack[2]);
    }
    return n;
  }

  function drawBuffer(prog, buf, data, count, additive) {
    if (!count) return;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * 10), gl.DYNAMIC_DRAW);
    const stride = 40;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 16);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, stride, 28);
  gl.enable(gl.BLEND);
  if (additive === 'premul') gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  else gl.blendFunc(gl.SRC_ALPHA, additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, count);
  }

  function surfPoint(body, angle, out, tang) {
    const a = angle + tang / Math.max(body.radius, 1);
    const r = body.radius + out;
    return [Math.cos(a) * r, Math.sin(a) * r];
  }

  function spawnSmoke(x, y, vx, vy, life, size, color, extra = null) {
    if (smoke.length > maxSmoke) smoke.shift();
    const col = color === true || color == null ? [0.9, 0.86, 0.78] : color === false ? [0.42, 0.36, 0.3] : color;
    smoke.push({
      x, y, vx, vy, life, max: life, size, col,
      fade: extra?.fade || null,
      ux: extra?.ux || 0,
      uy: extra?.uy || 0,
      rise: extra?.rise || 0,
      grow: extra?.grow ?? (1.4 + Math.random() * 2),
      seed: Math.random(),
    });
  }

  function burst(x, y, n, speed, life, size, col) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.25 + Math.random());
      spawnSmoke(x, y, Math.cos(a) * sp, Math.sin(a) * sp, life * (0.6 + Math.random() * 0.6), size * (0.5 + Math.random()), col);
    }
  }

  function consumeFx(sim) {
    if (!sim?.fx) return;
    for (const fx of sim.fx) {
      if (fx._vis || fx.x == null) continue;
      fx._vis = true;
      if (fx.type === 'explosion') {
        burst(fx.x, fx.y, fx.big ? 36 : 22, fx.big ? 28 : 16, 1.6, fx.big ? 8 : 4, [1, 0.42, 0.08]);
        burst(fx.x, fx.y, fx.big ? 18 : 10, 10, 2.8, 7, [0.22, 0.2, 0.18]);
      } else if (fx.type === 'land') {
        burst(fx.x, fx.y, 16, 12, 1.8, 3.5, [0.62, 0.5, 0.34]);
      } else if (fx.type === 'stage' || fx.type === 'sep' || fx.type === 'hot') {
        burst(fx.x, fx.y, 8, 8, 0.6, 1.4, [1, 0.72, 0.3]);
      }
    }
  }

  function updateSmoke(dt) {
    for (let i = smoke.length - 1; i >= 0; i--) {
      const p = smoke[i];
      p.life -= dt;
      const age = 1 - Math.max(p.life, 0) / p.max;
      p.x += p.vx * dt + (p.ux || 0) * (p.rise || 0) * age * dt;
      p.y += p.vy * dt + (p.uy || 0) * (p.rise || 0) * age * dt;
      p.vx *= 0.99;
      p.vy *= 0.99;
      p.size += dt * (p.grow || 2.5);
      if (p.fade) {
        p.draw = p.col.map((c, i) => c + (p.fade[i] - c) * age);
      }
      if (p.life <= 0) smoke.splice(i, 1);
    }
  }

  function render(state, dt) {
    const cssW = canvas.clientWidth || window.innerWidth;
    const cssH = canvas.clientHeight || window.innerHeight;
    cam.cssW = cssW;
    cam.cssH = cssH;
    const q = state.save?.settings?.quality || 'high';
    if (!scene || q !== quality || canvas.width !== Math.floor(cssW * Math.min(window.devicePixelRatio || 1, q === 'low' ? 1 : q === 'medium' ? 1.25 : 1.75))) {
      resize(cssW, cssH, q);
    }
    updateSmoke(dt || 0.016);
    if (state.screen === 'flight' || state.screen === 'map') consumeFx(state.sim);
    const mode = state.screen === 'builder' ? 1 : state.screen === 'map' ? 2 : 0;
    setupCamera(state, cssW, cssH);
    const bodies = collectBodies(state);
    let sc = 0;
    let pc = 0;
    if (spriteData.length < 200000) spriteData = new Float32Array(200000);
    if (plumeData.length < 200000) plumeData = new Float32Array(200000);
    if (mode === 0 && state.screen === 'flight' && state.sim) {
      const sim = state.sim;
      const focus = sim.vessels[sim.active];
      if (focus) emitFlight(sim, focus, (kind, pts, uv, col, pack) => {
        if (kind === 'sprite') sc = quad(spriteData, sc, pts, uv, col, pack);
        else pc = quad(plumeData, pc, pts, uv, col, pack);
      });
    } else if (mode === 1 && state.build) {
      sc = drawBuild(state.build, sc);
    } else if (state.screen === 'title') {
      pc = titlePlume(pc, cssW, cssH);
    } else if (state.screen === 'map' && state.sim) {
      sc = drawMap(state, sc);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.f);
    gl.viewport(0, 0, rw, rh);
    gl.disable(gl.BLEND);
    gl.useProgram(worldProg);
    gl.uniform2f(gl.getUniformLocation(worldProg, 'uRes'), rw, rh);
    gl.uniform2f(gl.getUniformLocation(worldProg, 'uCam'), cam.x, cam.y);
    gl.uniform1f(gl.getUniformLocation(worldProg, 'uRoll'), cam.roll);
    gl.uniform1f(gl.getUniformLocation(worldProg, 'uZoom'), cam.zoom * (rw / cssW));
    gl.uniform1f(gl.getUniformLocation(worldProg, 'uTime'), state.t || 0);
    gl.uniform1f(gl.getUniformLocation(worldProg, 'uAlt'), cam.alt || 0);
    gl.uniform1f(gl.getUniformLocation(worldProg, 'uOct'), quality === 'low' ? 3 : 5);
    gl.uniform1i(gl.getUniformLocation(worldProg, 'uMode'), mode === 1 ? 1 : 0);
    gl.uniform1i(gl.getUniformLocation(worldProg, 'uCount'), bodies.length);
    const bodyArr = new Float32Array(8 * 4);
    const extraArr = new Float32Array(8 * 4);
    bodies.forEach((b, i) => {
      bodyArr.set([b.x, b.y, b.radius, b.kind], i * 4);
      extraArr.set([b.rot || 0, b.clouds || 0, b.lights || 0, b.ocean || 0], i * 4);
    });
    gl.uniform4fv(gl.getUniformLocation(worldProg, 'uBody'), bodyArr);
    gl.uniform4fv(gl.getUniformLocation(worldProg, 'uExtra'), extraArr);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, planetTex);
    gl.uniform1i(gl.getUniformLocation(worldProg, 'uAtlas'), 0);
    gl.uniform1f(gl.getUniformLocation(worldProg, 'uHasTex'), 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    drawBuffer(spriteProg, spriteBuf, spriteData, sc, false);
    let sm = 0;
    const tmp = new Float32Array(Math.max(10, smoke.length * 60));
    for (const p of smoke) {
      const s = p.size;
      const a = Math.max(0, p.life / p.max);
      const clip = [
        toClip(p.x - s, p.y - s), toClip(p.x + s, p.y - s),
        toClip(p.x + s, p.y + s), toClip(p.x - s, p.y + s),
      ];
      const col = p.draw || p.col || [0.8, 0.8, 0.8];
      sm = quad(tmp, sm, clip, [[0, 0], [1, 0], [1, 1], [0, 1]], col, [0.97, p.seed || 0, a * 0.62]);
    }
    if (sm) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      // Reuse plume program's soft circle via uv radial in a tiny inline: draw as dim sprites through sprite prog with high rough.
      drawBuffer(spriteProg, plumeBuf, tmp, sm, false);
    }
    gl.useProgram(plumeProg);
    gl.uniform1f(gl.getUniformLocation(plumeProg, 'uTime'), state.t || 0);
    drawBuffer(plumeProg, plumeBuf, plumeData, pc, 'premul');

    if (quality !== 'low') {
      blit(thrProg, scene.t, ping.f, bw, bh);
      blit(blurProg, ping.t, pong.f, bw, bh, [1, 0]);
      blit(blurProg, pong.t, ping.f, bw, bh, [0, 1]);
      blit(blurProg, ping.t, pong.f, bw, bh, [1, 0]);
      blit(blurProg, pong.t, ping.f, bw, bh, [0, 1]);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, rw, rh);
    gl.disable(gl.BLEND);
    gl.useProgram(compProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.t);
    gl.uniform1i(gl.getUniformLocation(compProg, 'uScene'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, quality === 'low' ? scene.t : ping.t);
    gl.uniform1i(gl.getUniformLocation(compProg, 'uBloom'), 1);
    gl.uniform2f(gl.getUniformLocation(compProg, 'uRes'), rw, rh);
    gl.uniform1f(gl.getUniformLocation(compProg, 'uTime'), state.t || 0);
    gl.uniform1f(gl.getUniformLocation(compProg, 'uBloomAmt'), quality === 'low' ? 0 : quality === 'medium' ? 0.2 : 0.28);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function blit(prog, tex, fbo, w, h, dir) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(gl.getUniformLocation(prog, 'uTex'), 0);
    gl.uniform2f(gl.getUniformLocation(prog, 'uRes'), w, h);
    if (dir) gl.uniform2f(gl.getUniformLocation(prog, 'uDir'), dir[0], dir[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function setupCamera(state, cssW, cssH) {
    cam.craftBoost = 1;
    if (state.screen === 'builder' && state.build) {
      layout(state.build);
      let minY = Infinity; let maxY = -Infinity; let minX = Infinity; let maxX = -Infinity;
      for (const p of state.build.parts) {
        const d = getPart(p.defId);
        minY = Math.min(minY, p.wy - d.h / 2);
        maxY = Math.max(maxY, p.wy + d.h / 2);
        minX = Math.min(minX, p.wx - d.w / 2);
        maxX = Math.max(maxX, p.wx + d.w / 2);
      }
      const height = Math.max(10, maxY - minY);
      const marginTop = cssH * 0.14;
      const marginBottom = cssH * 0.4;
      const usable = Math.max(120, cssH - marginTop - marginBottom);
      cam.zoom = Math.min(usable / height, cssW * 0.62 / Math.max(8, maxX - minX));
      cam.x = (minX + maxX) / 2;
      cam.y = minY - (marginBottom - cssH * 0.5) / cam.zoom;
      cam.roll = 0;
      cam.alt = minY - 1.2;
      cam.shiftY = 0;
      return;
    }
    if (state.screen === 'title') {
      const R = 400000;
      const ang = 0.9;
      const alt = 28000;
      cam.x = Math.cos(ang) * (R + alt);
      cam.y = Math.sin(ang) * (R + alt);
      cam.roll = Math.PI / 2 - ang;
      cam.zoom = (cssH * 1.05) / R;
      cam.alt = alt;
      const upx = Math.cos(ang);
      const upy = Math.sin(ang);
      const sx = -upy;
      const sy = upx;
      const moonR = 28 / cam.zoom;
      hits.moon = {
        x: cam.x + sx * (cssW * 0.28) / cam.zoom + upx * (cssH * 0.16) / cam.zoom,
        y: cam.y + sy * (cssW * 0.28) / cam.zoom + upy * (cssH * 0.16) / cam.zoom,
        r: moonR,
        cssR: 36,
      };
      return;
    }
    if (state.screen === 'map' && state.sim) {
      const v = state.sim.vessels[state.sim.active];
      const body = state.sim.system[v?.soi || 'earth'];
      cam.x = 0; cam.y = 0; cam.roll = 0;
      cam.zoom = (Math.min(cssW, cssH) * 0.42) / body.radius;
      cam.alt = body.radius;
      return;
    }
    const sim = state.sim;
    const v = sim?.vessels?.[sim.active];
    if (!v) {
      cam.x = 0; cam.y = 0; cam.roll = 0; cam.zoom = 0.002; cam.alt = 0;
      return;
    }
    const body = sim.system[v.soi];
    const r = Math.hypot(v.x, v.y) || 1;
    const radial = Math.atan2(v.y, v.x);
    cam.alt = r - body.radius;
    cam.craftBoost = 1;
    cam.roll = Math.PI / 2 - radial;
    if (cam.alt > 50000) {
      const R = body.radius;
      cam.zoom = (Math.min(cssW, cssH) * 0.9) / R;
      const halfH = (cssH * 0.5) / cam.zoom;
      const lift = halfH * 0.38;
      cam.x = v.x - Math.cos(radial) * lift;
      cam.y = v.y - Math.sin(radial) * lift;
      const px = 72 * cam.zoom;
      if (px < 120) cam.craftBoost = 120 / Math.max(px, 0.001);
    } else {
      const tight = state.tight && cam.alt < 12000;
      const view = tight ? 46 + cam.alt * 0.02
        : cam.alt < 800 ? 64 + cam.alt * 0.05
        : cam.alt < 12000 ? 110 + cam.alt * 0.06
        : 400 + cam.alt * 0.2;
      const bias = view * 0.22;
      cam.x = v.x - Math.cos(radial) * bias;
      cam.y = v.y - Math.sin(radial) * bias;
      cam.zoom = cssW / view;
    }
    const fx = state.sim?.fx || [];
    if (fx.some((f) => f.type === 'explosion' || f.type === 'stage')) cam.shake = 6;
    else if ((state.sim.input.throttle || 0) > 0.8 && cam.alt < 400) cam.shake = Math.max(cam.shake || 0, 1.2);
    cam.shake = (cam.shake || 0) * 0.86;
    if (cam.shake > 0.15 && state.save?.settings?.shake !== false) {
      cam.x += (Math.random() - 0.5) * cam.shake;
      cam.y += (Math.random() - 0.5) * cam.shake;
    }
  }

  function collectBodies(state) {
    const list = [];
    if (state.screen === 'title') {
      list.push({ x: 0, y: 0, radius: 400000, kind: 0, rot: (state.t || 0) * 0.02, clouds: 1, lights: 1, ocean: 1 });
      if (hits.moon) list.push({ x: hits.moon.x, y: hits.moon.y, radius: hits.moon.r, kind: 1, rot: 1.2, clouds: 0, lights: 0, ocean: 0 });
      return list;
    }
    if (!state.sim) return list;
    const sim = state.sim;
    const v = sim.vessels[sim.active];
    if (!v) return list;
    const body = sim.system[v.soi];
    const pushBody = (b, ox, oy) => list.push({
      x: ox, y: oy, radius: b.radius, kind: kindId(b), rot: (state.t || 0) * 0.01 + (b.phase || 0),
      clouds: b.clouds || (b.kind === 'venus' ? 1 : 0),
      lights: b.lights || (b.id === 'earth' ? 1 : 0),
      ocean: b.ocean ? 1 : 0,
    });
    pushBody(body, 0, 0);
    if (state.screen === 'map') {
      for (const id of body.children || []) {
        const child = sim.system[id];
        const ang = child.phase || 0;
        pushBody(child, Math.cos(ang) * child.sma, Math.sin(ang) * child.sma);
      }
    }
    return list.slice(0, 8);
  }

  function emitFlight(sim, focus, emit) {
    const body = sim.system[focus.soi];
    drawSites(sim, body, emit);
    for (const v of sim.vessels) {
      if (v.exploded || v.soi !== focus.soi) continue;
      drawCraft(v, body, sim, emit);
    }
  }

  function drawSites(sim, body, emit) {
    let pads = [];
    try { pads = worldPlatforms(sim); } catch { pads = []; }
    for (const pad of pads) {
      if (pad.body !== body.id) continue;
      const deck = pad.deck || 1;
      const slab = (tang0, tang1, out0, out1, col, concrete = false) => {
        const p0 = surfPoint(body, pad.angle, out0, tang0);
        const p1 = surfPoint(body, pad.angle, out0, tang1);
        const p2 = surfPoint(body, pad.angle, out1, tang1);
        const p3 = surfPoint(body, pad.angle, out1, tang0);
        emit('sprite', [p0, p1, p2, p3].map((p) => toClip(p[0], p[1])), [[0, 0], [1, 0], [1, 1], [0, 1]], col, [concrete ? 0.55 : 0.32, 0, 0]);
      };
      if (pad.kind === 'barge') {
        slab(-26, 26, deck, deck + 4, [0.55, 0.2, 0.14]);
        slab(-22, 22, deck + 4, deck + 7, [0.75, 0.76, 0.78]);
      } else if (pad.catch) {
        slab(-50, 50, 0, 3, [0.55, 0.56, 0.58]);
        slab(-7, 7, 0, 1.4, [0.05, 0.05, 0.06]);
        for (const t of [16, 20, 24]) slab(t, t + 1.4, 0, 130, [0.78, 0.8, 0.84]);
        for (let y = 8; y < 120; y += 14) slab(15, 26, y, y + 1.1, [0.62, 0.64, 0.68]);
        slab(10, 26, 78, 82, [0.84, 0.86, 0.9]);
        slab(-18, 12, 78, 82, [0.84, 0.86, 0.9]);
      } else {
        slab(-150, 150, -16, 0.3, [0.46, 0.47, 0.49], true);
        slab(-88, 88, 0.3, 3.2, [0.72, 0.73, 0.75], true);
        slab(-16, 16, 0.5, 1.3, [0.07, 0.05, 0.04], true);
        const glow = (tang0, tang1) => {
          const p0 = surfPoint(body, pad.angle, 0.3, tang0);
          const p1 = surfPoint(body, pad.angle, 0.3, tang1);
          const p2 = surfPoint(body, pad.angle, 2.4, tang1);
          const p3 = surfPoint(body, pad.angle, 2.4, tang0);
          emit('plume', [p0, p1, p2, p3].map((p) => toClip(p[0], p[1])), [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 0.42, 0.06], [0, 1, 0.85]);
        };
        glow(-14, 14);
        slab(-36, -31, 0, 86, [0.16, 0.18, 0.22]);
        slab(-40, -27, 82, 86, [0.28, 0.3, 0.34]);
        for (let y = 6; y < 82; y += 10) slab(-39, -28, y, y + 0.7, [0.22, 0.24, 0.28]);
        slab(14, 17.5, 0, 58, [0.24, 0.26, 0.3]);
        slab(12, 22, 54, 58, [0.32, 0.34, 0.38]);
      }
    }
  }

  function drawCraft(v, body, sim, emit) {
    let m = 0; let cx = 0; let cy = 0;
    for (const p of v.parts) {
      if (p.gone) continue;
      const d = getPart(p.defId);
      const pm = d.dry + (p.fuel || 0);
      m += pm; cx += p.ox * pm; cy += p.oy * pm;
    }
    if (m <= 0) return;
    cx /= m; cy /= m;
    const scorch = Math.max(v.scorch || 0, Math.min(1, (v.heat || 0) / 900000));
    v.scorch = Math.max(v.scorch || 0, scorch * 0.5);
    const alt = Math.hypot(v.x, v.y) - body.radius;
    const atm = atmosphere(body, Math.max(0, alt));
    const throttle = v === sim.vessels[sim.active] ? (sim.input.throttle || 0) : (v.throttle || 0);
    const nose = { x: Math.cos(v.angle), y: Math.sin(v.angle) };
    const side = { x: -nose.y, y: nose.x };

    for (const p of v.parts) {
      if (p.gone) continue;
      const d = getPart(p.defId);
      const boost = cam.craftBoost || 1;
      const place = (wx, wy) => toClip(v.x + (wx - v.x) * boost, v.y + (wy - v.y) * boost);
      const hw = d.w / 2;
      const hh = d.h / 2;
      const flare = d.engine ? 1.55 : 1;
      const corners = [[-hw * flare, -hh], [hw * flare, -hh], [hw, hh], [-hw, hh]].map(([lx, ly]) => {
        const wpos = localToWorld(lx + (p.ox - cx), ly + (p.oy - cy), v.angle);
        return place(v.x + wpos.x, v.y + wpos.y);
      });
      const col = metalColor(d);
      const rough = d.engine ? 0.22 : d.shape === 'capsule' ? 0.18 : 0.12;
      const glow = d.engine && throttle > 0.05 ? throttle * 0.55 : 0;
      emit('sprite', corners, [[0, 0], [1, 0], [1, 1], [0, 1]], col, [rough, glow, (v.scorch || 0) * (d.engine ? 1 : 0.65)]);
      if (!d.engine || throttle < 0.02 || p.stage > v.activated) continue;
      const base = localToWorld(p.ox - cx, -hh + (p.oy - cy), v.angle);
      const bx = v.x + base.x;
      const by = v.y + base.y;
      const back = { x: -nose.x, y: -nose.y };
      const vac = 1 - atm.frac;
      const meth = d.plume === 'methalox';
      const solid = d.plume === 'solid';
      const ion = d.plume === 'ion';
      const sheath = meth ? [0.42, 0.28, 1] : solid ? [1, 0.32, 0.05] : ion ? [0.55, 0.75, 1] : [1, 0.38, 0.04];
      const len = (ion ? d.w * 14 : d.w * (7.5 + throttle * 5)) * (0.85 + vac * 3.4);
      const w0 = d.w * (ion ? 0.2 : 1.02);
      const w1 = d.w * (ion ? 0.35 : (1.15 + vac * 3.2));
      const a = [bx + side.x * w0, by + side.y * w0];
      const b = [bx - side.x * w0, by - side.y * w0];
      const c = [bx + back.x * len - side.x * w1, by + back.y * len - side.y * w1];
      const ept = [bx + back.x * len + side.x * w1, by + back.y * len + side.y * w1];
      emit('plume', [a, b, c, ept].map((pt) => place(pt[0], pt[1])), [[0, 0], [1, 0], [1, 1], [0, 1]], sheath, [plumeId(d.plume), atm.frac, throttle]);
      const radial = Math.atan2(v.y, v.x);
      const upx = Math.cos(radial);
      const upy = Math.sin(radial);
      const climb = v.vx * upx + v.vy * upy;
      if (v === sim.vessels[sim.active] && throttle > 0.35) {
        const sx = -Math.sin(radial);
        const sy = Math.cos(radial);
        const count = quality === 'low' ? 1 : 2;
        if (alt < 400 && (climb > 1 || alt < 90)) {
          const layers = [
            { n: 5, col: [1, 0.48, 0.1], fade: [1, 0.62, 0.22], speed: 7, life: 1.1, size: 1.8, rise: 6 },
            { n: 7, col: [0.95, 0.72, 0.38], fade: [0.78, 0.8, 0.82], speed: 14, life: 1.8, size: 3.4, rise: 8 },
            { n: 6, col: [0.7, 0.73, 0.76], fade: [0.5, 0.53, 0.56], speed: 20, life: 2.6, size: 5.2, rise: 5 },
          ];
          for (const layer of layers) {
            for (let k = 0; k < layer.n * count; k++) {
              const spread = (Math.random() - 0.5) * 2;
              const ground = body.radius + 1.2 + Math.random() * 2.5;
              spawnSmoke(
                Math.cos(radial) * ground + sx * spread * (8 + layer.size),
                Math.sin(radial) * ground + sy * spread * (8 + layer.size),
                sx * spread * layer.speed + upx * (Math.random() * 2),
                sy * spread * layer.speed + upy * (Math.random() * 2),
                layer.life * (0.75 + Math.random() * 0.4),
                layer.size * (0.7 + Math.random() * 0.6),
                layer.col,
                { fade: layer.fade, ux: upx, uy: upy, rise: layer.rise, grow: 1.2 + Math.random() },
              );
            }
          }
        } else if (alt < 45) {
          for (let k = 0; k < count; k++) {
            const spread = (Math.random() - 0.5) * 1.4;
            spawnSmoke(
              bx + sx * spread * 8,
              by + sy * spread * 8,
              sx * spread * 10 - upx * Math.random() * 2,
              sy * spread * 10 - upy * Math.random() * 2,
              1.2 + Math.random(),
              2.5 + Math.random() * 3,
              [0.55, 0.44, 0.3],
            );
          }
        }
      }
    }
    if ((v.heat || 0) > 120000 && atm.frac > 0.001) {
      const vel = Math.hypot(v.vx, v.vy) || 1;
      const vx = v.vx / vel; const vy = v.vy / vel;
      const px = -vy; const py = vx;
      const len = 18 + Math.min(80, (v.heat || 0) / 20000);
      const wid = 6 + Math.min(20, (v.heat || 0) / 80000);
      const tip = [v.x - vx * len, v.y - vy * len];
      const tail = [v.x + vx * 8, v.y + vy * 8];
      emit('plume', [
        toClip(tail[0] + px * 2, tail[1] + py * 2),
        toClip(tail[0] - px * 2, tail[1] - py * 2),
        toClip(tip[0] - px * wid, tip[1] - py * wid),
        toClip(tip[0] + px * wid, tip[1] + py * wid),
      ], [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 0.6, 0.4], [2, 0.2, Math.min(1, v.heat / 800000)]);
    }
  }

  function drawBuild(build, sc) {
    layout(build);
    const ordered = [...build.parts].sort((a, b) => Math.abs(b.wx) - Math.abs(a.wx));
    for (const p of ordered) {
      const d = getPart(p.defId);
      const rot = p.wrot || 0;
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      const hw = d.w / 2;
      const hh = d.h / 2;
      const flare = d.engine ? 1.4 : 1;
      const corners = [[-hw * flare, -hh], [hw * flare, -hh], [hw, hh], [-hw, hh]].map(([lx, ly]) => (
        toClip(p.wx + lx * c - ly * s, p.wy + lx * s + ly * c)
      ));
      const rough = d.engine ? 0.2 : 0.12;
      sc = quad(spriteData, sc, corners, [[0, 0], [1, 0], [1, 1], [0, 1]], metalColor(d), [rough, 0.08, 0]);
    }
    return sc;
  }

  function titlePlume(pc) {
    const R = 400000;
    const ang = 1.15;
    const nose = { x: Math.cos(ang), y: Math.sin(ang) };
    const side = { x: -nose.y, y: nose.x };
    const baseR = R + 40;
    const bx = Math.cos(ang) * baseR;
    const by = Math.sin(ang) * baseR;
    const len = 9000;
    const back = { x: -nose.x, y: -nose.y };
    const w0 = 18; const w1 = 70;
    const a = [bx + side.x * w0, by + side.y * w0];
    const b = [bx - side.x * w0, by - side.y * w0];
    const c = [bx + back.x * len - side.x * w1, by + back.y * len - side.y * w1];
    const e = [bx + back.x * len + side.x * w1, by + back.y * len + side.y * w1];
    pc = quad(plumeData, pc, [a, b, c, e].map((p) => toClip(p[0], p[1])), [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1], [0, 0.85, 1]);
    return pc;
  }

  function drawMap(state, sc) {
    const sim = state.sim;
    const v = sim.vessels[sim.active];
    if (!v) return sc;
    const body = sim.system[v.soi];
    const ring = (r, col) => {
      const steps = 96;
      for (let i = 0; i < steps; i++) {
        const a0 = (i / steps) * Math.PI * 2;
        const a1 = ((i + 1) / steps) * Math.PI * 2;
        const w = Math.max(400, 1.5 / cam.zoom);
        const p0 = [Math.cos(a0) * r, Math.sin(a0) * r];
        const p1 = [Math.cos(a1) * r, Math.sin(a1) * r];
        const n = [-(p1[1] - p0[1]), p1[0] - p0[0]];
        const nl = Math.hypot(n[0], n[1]) || 1;
        n[0] = n[0] / nl * w; n[1] = n[1] / nl * w;
        sc = quad(spriteData, sc, [
          toClip(p0[0] + n[0], p0[1] + n[1]), toClip(p0[0] - n[0], p0[1] - n[1]),
          toClip(p1[0] - n[0], p1[1] - n[1]), toClip(p1[0] + n[0], p1[1] + n[1]),
        ], [[0, 0], [1, 0], [1, 1], [0, 1]], col, [1, 0.2, 0]);
      }
    };
    ring(body.radius, [0.15, 0.45, 0.55]);
    if (state._orbitPts) {
      const pts = state._orbitPts;
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i]; const p1 = pts[i + 1];
        if (p0.soi !== v.soi || p1.soi !== v.soi) continue;
        const dx = p1.x - p0.x; const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len * 2500; const ny = dx / len * 2500;
        sc = quad(spriteData, sc, [
          toClip(p0.x + nx, p0.y + ny), toClip(p0.x - nx, p0.y - ny),
          toClip(p1.x - nx, p1.y - ny), toClip(p1.x + nx, p1.y + ny),
        ], [[0, 0], [1, 0], [1, 1], [0, 1]], [0.75, 0.9, 0.85], [1, 0.4, 0]);
      }
    }
    const mark = toClip(v.x, v.y);
    sc = quad(spriteData, sc, [
      [mark[0] - 0.01, mark[1] - 0.01], [mark[0] + 0.01, mark[1] - 0.01],
      [mark[0] + 0.01, mark[1] + 0.01], [mark[0] - 0.01, mark[1] + 0.01],
    ], [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 0.82, 0.45], [0.2, 1.2, 0]);
    return sc;
  }

  return {
    render, resize, icons, hits, cam, toClip, projectCss, unproject, gl,
  };
}

export function builderStats(build) {
  return analyze(build);
}
