/* eslint-disable */
// @ts-nocheck
/*!
 * NebulaBackground (3D soft realism)
 * Animated, interactive WebGL background built from a nebula image.
 *
 *  - Far layer: your image, softly drifting, as the distant backdrop.
 *  - Near layer: real volumetric clouds, ray-marched in 3D in the image's own
 *    palette, softly lit with a warm rim light. Drawn at reduced resolution
 *    (clouds are soft anyway), so it stays light.
 *  - The camera drifts on its own and shifts with the cursor, so the layers
 *    move against each other with real parallax.
 *  - Stars are particles at different depths: near ones are bright and sharp,
 *    far or out-of-focus ones are soft and dim.
 *  - The cursor pushes through the clouds and scatters the stars. Click or
 *    tap sends a ripple and a burst.
 *  - Adapts: lowers ray steps, then volume resolution, then canvas resolution
 *    on slow devices; pauses when hidden; respects prefers-reduced-motion;
 *    falls back to a plain CSS background if WebGL or the image is missing.
 *
 * No dependencies. The image should be the nebula WITHOUT stars.
 *
 * Usage:
 *   <script src="nebula-background.js"></script>
 *   <script>
 *     NebulaBackground.create(document.body, { image: 'nebula.jpg' });
 *   </script>
 *
 *   or, with no JS:  <div data-nebula data-src="nebula.jpg"></div>
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.NebulaBackground = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  var DEFAULTS = {
    image: null,            // URL of the nebula image (required)
    volume: 0.85,           // amount of 3D volumetric cloud in front of the image (0 = off)
    depth: 1,               // strength of the 3D camera parallax
    focus: 0.55,            // 0 to 1, which star depth is in sharp focus (others get soft)
    speed: 1,               // overall animation speed (0 = frozen)
    distortion: 1,          // how much the backdrop clouds bend and flow
    cloudWander: 1,         // how far the cloud pieces roam on their own
    stars: 1,               // star brightness (0 = no stars)
    starCount: null,        // number of stars (null = automatic from screen size)
    starDrift: 1,           // how fast stars float around
    evade: 1,               // how strongly clouds and stars dodge the cursor (0 = off)
    evadeRadius: 1,         // size of the area around the cursor that things dodge
    interaction: 1,         // strength of the glow, ripple and click burst (0 = off)
    parallax: 1,            // how much the camera and layers shift with the pointer
    dim: 0.1,               // 0 to 1, darkens the whole background so text stays readable
    focusY: 0.42,           // 0 to 1, which part of the image stays in view on wide screens
    maxPixelRatio: 2,       // cap on devicePixelRatio (lower = faster)
    adaptive: true,         // automatically lower quality on slow devices
    respectReducedMotion: true,
    zIndex: -1,
    onReady: null,
    onFallback: null
  };

  var NB = 16;              // cloud pieces (4 x 4 grid)
  var MAX_STARS = 700;
  var STRIDE = 7;           // floats per star: x y | size bright phase tint | depth
  var MAX_STEPS = 20;       // compile-time cap on ray steps
  var NOISE = 256;

  // ---------------------------------------------------------------- shaders

  var HEADER = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif'
  ].join('\n');

  // shared by the volume pass and the composite pass
  var COMMON = [
    'uniform sampler2D uTex;',
    'uniform sampler2D uNoise;',
    'uniform vec2 uImg;',
    'uniform float uFocus;',
    'uniform vec4 uBlob[' + NB + '];',
    'uniform float uBlobR;',

    'float hash21(vec2 p){',
    '  p = fract(p * vec2(123.34, 456.21));',
    '  p += dot(p, p + 45.32);',
    '  return fract(p.x * p.y);',
    '}',

    // value noise from a repeating random texture (one fetch instead of four hashes)
    'float noise2(vec2 p){',
    '  vec2 i = floor(p);',
    '  vec2 f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  return texture2D(uNoise, (i + f + 0.5) / ' + NOISE + '.0).r;',
    '}',

    // 3D value noise from the same texture (two layers blended through the G/R trick)
    'float noise3(vec3 x){',
    '  vec3 p = floor(x);',
    '  vec3 f = fract(x);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  vec2 uv = p.xy + vec2(37.0, 17.0) * p.z + f.xy;',
    '  vec2 rg = texture2D(uNoise, (uv + 0.5) / ' + NOISE + '.0).yx;',
    '  return mix(rg.x, rg.y, f.z);',
    '}',

    'float fbm2(vec2 p){',
    '  float v = 0.0;',
    '  float a = 0.5;',
    '  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);',
    '  for (int i = 0; i < 4; i++) {',
    '    v += a * noise2(p);',
    '    p = m * p;',
    '    a *= 0.5;',
    '  }',
    '  return v;',
    '}',

    // map screen uv to the image, covering the screen, mirrored at the edges
    'vec2 imageUV(vec2 suv, vec2 res){',
    '  vec2 size = uImg * max(res.x / uImg.x, res.y / uImg.y) * 1.12;',
    '  vec2 halfWin = (res / size) * 0.5;',
    '  vec2 center = vec2(0.5, clamp(uFocus, halfWin.y, 1.0 - halfWin.y));',
    '  vec2 iuv = (suv - 0.5) * res / size + center;',
    '  return 1.0 - abs(1.0 - mod(iuv, 2.0));',
    '}',

    // how far each cloud piece has been carried away from its home (aspect-corrected units)
    'vec2 blobDisp(vec2 p){',
    '  vec2 acc = vec2(0.0);',
    '  float ws = 0.0;',
    '  for (int i = 0; i < ' + NB + '; i++) {',
    '    vec4 b = uBlob[i];',
    '    vec2 d = p - b.xy;',
    '    float wt = exp(-dot(d, d) / (uBlobR * uBlobR));',
    '    acc += wt * b.zw;',
    '    ws += wt;',
    '  }',
    '  return acc / (ws + 0.3);',
    '}'
  ].join('\n');

  var VERT_C = [
    'attribute vec2 aPos;',
    'void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }'
  ].join('\n');

  // pass 1: volumetric clouds, drawn small into a texture
  var FRAG_V = HEADER + '\n' + COMMON + '\n' + [
    'uniform vec2 uRes;',
    'uniform float uTime;',
    'uniform vec2 uParallax;',
    'uniform vec2 uMouse;',
    'uniform float uActive;',
    'uniform float uPush;',
    'uniform float uSteps;',
    'uniform float uVol;',
    'uniform float uDepth;',

    'void main(){',
    '  vec2 frag = gl_FragCoord.xy;',
    '  vec2 uv = frag / uRes;',
    '  float asp = uRes.x / uRes.y;',
    '  vec2 p = vec2(uv.x * asp, uv.y);',
    '  float t = uTime;',

    // clouds are carried along with the wandering / fleeing pieces
    '  vec2 disp = blobDisp(p);',

    // camera in front of the screen plane, looking in; clouds live in a slab behind it
    '  vec3 ro = vec3(uParallax * 0.45 * uDepth, -1.6);',
    '  vec3 sp = vec3((uv.x - 0.5) * asp, uv.y - 0.5, 0.0);',
    '  sp.xy -= disp;',
    '  vec3 rd = normalize(sp - ro);',
    '  float t0 = (-0.3 - ro.z) / rd.z;',
    '  float t1 = (2.0 - ro.z) / rd.z;',
    '  float dt = (t1 - t0) / uSteps;',
    '  float jit = texture2D(uNoise, frag / ' + NOISE + '.0).b;',
    '  float tt = t0 + dt * jit;',

    '  vec3 L = normalize(vec3(0.55, 0.65, -0.55));',

    // palette from the image under this pixel, so the clouds match the picture
    '  vec3 pal = texture2D(uTex, imageUV(uv - vec2(disp.x / asp, disp.y) * 0.6, uRes)).rgb;',
    '  vec3 palN = pal / (max(max(pal.r, pal.g), pal.b) + 0.08);',
    '  float plum = dot(pal, vec3(0.299, 0.587, 0.114));',

    '  vec3 mc = vec3((uMouse.x - 0.5) * asp, uMouse.y - 0.5, 0.8);',
    '  vec3 acc = vec3(0.0);',
    '  float T = 1.0;',

    '  for (int i = 0; i < ' + MAX_STEPS + '; i++) {',
    '    if (float(i) >= uSteps) break;',
    '    if (T < 0.03) break;',
    '    vec3 q = ro + rd * tt;',

    // the cursor pushes the gas outward in 3D
    '    vec3 dq = q - mc;',
    '    q += dq * exp(-dot(dq, dq) * 9.0) * 0.55 * uPush * uActive;',

    '    vec3 w = q * 0.8 + vec3(t * 0.018, -t * 0.011, t * 0.027);',
    '    float n1 = noise3(w);',
    '    float n = 0.58 * n1 + 0.28 * noise3(w * 2.07 + vec3(7.3, 1.9, 4.1)) + 0.14 * noise3(w * 4.2 + vec3(2.1, 8.3, 5.7));',
    // big patches of cloud with clear gaps between them
    '    float cover = smoothstep(0.32, 0.6, noise3(q * 0.42 + vec3(3.7, 1.3, t * 0.01)));',
    '    float d = smoothstep(0.43, 0.76, n) * cover;',
    '    d *= smoothstep(-0.3, 0.15, q.z) * smoothstep(2.0, 1.5, q.z);',

    '    if (d > 0.003) {',
    // soft lighting: compare the density toward the light with the density here
    '      float nl = noise3(w + L * 0.3);',
    '      float dd = n1 - nl;',
    '      float lit = clamp(0.5 + dd * 3.4, 0.05, 1.3);',
    '      float rim = pow(clamp(1.0 - d, 0.0, 1.0), 3.0) * clamp(dd * 3.5 + 0.3, 0.0, 1.0);',
    '      float zf = clamp(q.z / 2.0, 0.0, 1.0);',
    '      vec3 base = mix(vec3(0.30, 0.14, 0.55), palN, 0.8);',
    '      base = mix(base, base * vec3(0.6, 0.68, 1.1), zf * 0.5);',
    // brighter where the picture is bright, so dark regions stay dark
    '      float lw = 0.5 + 1.0 * smoothstep(0.03, 0.4, plum);',
    '      vec3 em = (base * (0.16 + 1.05 * lit) + vec3(1.0, 0.72, 0.42) * rim * 0.5) * lw;',
    '      float a = 1.0 - exp(-d * dt * 3.4);',
    '      acc += T * a * em;',
    '      T *= 1.0 - a;',
    '    }',
    '    tt += dt;',
    '  }',
    '  gl_FragColor = vec4(acc * uVol, (1.0 - T) * uVol);',
    '}'
  ].join('\n');

  // pass 2: backdrop image + volume + glow, to the screen
  var FRAG_C = HEADER + '\n' + COMMON + '\n' + [
    'uniform sampler2D uVolTex;',
    'uniform vec2 uRes;',
    'uniform float uTime;',
    'uniform vec2 uMouse;',
    'uniform float uActive;',
    'uniform vec2 uParallax;',
    'uniform vec3 uRipple;',
    'uniform float uDistort;',
    'uniform float uPush;',
    'uniform float uDim;',

    'void main(){',
    '  vec2 frag = gl_FragCoord.xy;',
    '  vec2 uv = frag / uRes;',
    '  float asp = uRes.x / uRes.y;',
    '  vec2 p = vec2(uv.x * asp, uv.y);',
    '  float t = uTime;',

    '  vec2 m = vec2(uMouse.x * asp, uMouse.y);',
    '  vec2 dm = p - m;',
    '  float fall = exp(-dot(dm, dm) * 14.0) * uActive;',

    // slow flowing distortion of the far backdrop
    '  vec2 q = vec2(fbm2(p * 1.6 + vec2(0.0, t * 0.045)), fbm2(p * 1.6 + vec2(5.2, -t * 0.04)));',
    '  vec2 w = vec2(fbm2(p * 2.4 + 2.2 * q + vec2(1.7, 9.2) + t * 0.03),',
    '                fbm2(p * 2.4 + 2.2 * q + vec2(8.3, 2.8) - t * 0.032));',
    '  vec2 flow = w - 0.5;',
    '  vec2 disp = flow * 0.06 * uDistort;',

    // the far layer follows the cloud pieces a little less than the near layer does
    '  disp -= blobDisp(p) * 0.6;',

    // click / tap ripple
    '  float age = t - uRipple.z;',
    '  float on = step(0.0, age) * step(age, 3.0);',
    '  vec2 dr = p - vec2(uRipple.x * asp, uRipple.y);',
    '  float rd = length(dr);',
    '  float front = age * 0.55;',
    '  float wave = sin((rd - front) * 34.0) * exp(-abs(rd - front) * 10.0) * exp(-age * 1.4) * on;',
    '  disp += normalize(dr + 0.0001) * wave * 0.018 * uPush;',

    '  vec2 suv = uv + vec2(disp.x / asp, disp.y);',
    '  suv += uParallax * 0.006 + vec2(sin(t * 0.05), cos(t * 0.04)) * 0.006;',
    '  vec3 col = texture2D(uTex, imageUV(suv, uRes)).rgb;',
    '  float lum = dot(col, vec3(0.299, 0.587, 0.114));',

    // moving light inside the clouds + fine detail
    '  float breathe = fbm2(p * 1.3 + vec2(t * 0.05, -t * 0.03));',
    '  col *= 0.8 + 0.55 * breathe;',
    '  float det = fbm2(p * 7.0 + flow * 4.0 + t * 0.02);',
    '  col *= 0.88 + 0.3 * det;',

    // the far backdrop sits back in a soft haze
    '  col *= 0.86;',

    // volumetric clouds in front (premultiplied)',
    '  vec4 vol = texture2D(uVolTex, uv);',
    '  col = col * (1.0 - vol.a) + vol.rgb;',

    // glow under the cursor
    '  col += vec3(0.55, 0.25, 0.9) * fall * (0.04 + lum * 0.5) * uPush;',

    // vignette, dimming, grain
    '  float vig = smoothstep(1.25, 0.35, length((uv - 0.5) * vec2(asp * 0.9, 1.1)));',
    '  col *= 0.65 + 0.35 * vig;',
    '  col *= 1.0 - uDim;',
    '  col += (hash21(frag + fract(t) * 100.0) - 0.5) * 0.012;',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  var VERT_S = [
    'attribute vec2 aPos;',
    'attribute vec4 aA;',          // size, brightness, phase, tint
    'attribute float aDepth;',     // 0.25 far .. 1 near
    'uniform float uTime;',
    'uniform float uDpr;',
    'uniform float uStars;',
    'uniform float uMaxPoint;',
    'uniform float uFocusD;',
    'uniform vec2 uParallax;',
    'varying float vB;',
    'varying float vBlur;',
    'varying vec3 vC;',
    'void main(){',
    // near stars slide one way, far stars the other, as the camera moves
    '  vec2 pos = aPos + uParallax * (aDepth - 0.45) * 0.07;',
    '  gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);',
    '  float tw = 0.6 + 0.4 * sin(uTime * (0.9 + 2.0 * fract(aA.z * 7.31)) + aA.z * 40.0);',
    // depth of field: the further from the focus depth, the bigger, softer and dimmer
    '  float blur = clamp(abs(aDepth - uFocusD) * 2.4, 0.0, 1.0);',
    '  gl_PointSize = min(aA.x * uDpr * 4.0 * (0.9 + 0.2 * tw) * (1.0 + blur * 1.7), uMaxPoint);',
    '  vB = aA.y * tw * uStars / (1.0 + blur * 1.6);',
    '  vBlur = blur;',
    '  vC = mix(vec3(1.0, 0.96, 0.92), vec3(0.72, 0.66, 1.0), aA.w);',
    '}'
  ].join('\n');

  var FRAG_S = [
    'precision mediump float;',
    'varying float vB;',
    'varying float vBlur;',
    'varying vec3 vC;',
    'void main(){',
    '  vec2 c = gl_PointCoord * 2.0 - 1.0;',
    '  float d = length(c);',
    '  if (d > 1.0) discard;',
    '  float k = mix(14.0, 3.0, vBlur);',
    '  float core = exp(-d * d * k);',
    '  float glow = exp(-d * d * 3.5) * 0.35 * (1.0 - vBlur * 0.6);',
    '  float a = (core + glow) * (1.0 - smoothstep(0.8, 1.0, d));',
    '  gl_FragColor = vec4(vC * vB * a, 1.0);',
    '}'
  ].join('\n');

  // ---------------------------------------------------------------- helpers

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function create(target, options) {
    if (typeof document === 'undefined') return null;

    var o = {};
    var k;
    for (k in DEFAULTS) o[k] = DEFAULTS[k];
    for (k in (options || {})) o[k] = options[k];

    var host = typeof target === 'string' ? document.querySelector(target) : target;
    if (!host) host = document.body;
    var isPage = host === document.body || host === document.documentElement;
    if (host === document.documentElement) host = document.body;

    if (!o.image) {
      console.warn('[NebulaBackground] "image" option is required.');
      return null;
    }

    // ----- canvas -----
    var canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    var cs = canvas.style;
    cs.position = isPage ? 'fixed' : 'absolute';
    cs.top = cs.left = '0';
    cs.width = cs.height = '100%';
    cs.display = 'block';
    cs.zIndex = String(o.zIndex);
    cs.pointerEvents = 'none';
    cs.opacity = '0';
    cs.transition = 'opacity 1.2s ease';

    var prevPosition = host.style.position;
    var prevIsolation = host.style.isolation;
    if (!isPage) {
      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
      host.style.isolation = 'isolate';
    }
    host.insertBefore(canvas, host.firstChild);

    // ----- state -----
    var gl = null, progV = null, progC = null, progS = null;
    var bufC = null, bufS = null, tex = null, noiseTex = null, volTex = null, fbo = null;
    var UV = {}, UC = {}, US = {}, maxPoint = 64, volW = 0, volH = 0;
    var img = null, imgW = 1, imgH = 1;
    var raf = 0, running = false, destroyed = false, visible = true;
    var time = 3, last = 0;
    var quality = 1, frameCount = 0, accum = 0;
    var reduced = false;
    var pt = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, active: 0, targetActive: 0 };
    var ripple = { x: 0.5, y: 0.5, t: -100 };
    var fellBack = false;
    var par = { x: 0, y: 0 };

    // volume quality: starts lighter on small / touch screens
    var small = false;
    try {
      small = Math.min(window.innerWidth, window.innerHeight) < 700 ||
        (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    } catch (e) { small = false; }
    var steps = small ? 8 : 14;
    var volScale = small ? 0.4 : 0.5;

    // stars: positions in uv (0..1), velocities in aspect-corrected units per second
    var sd = new Float32Array(MAX_STARS * STRIDE);
    var sv = new Float32Array(MAX_STARS * 6);   // vx vy | base speed, base angle, wobble, wobble phase
    var nStars = 0;

    // cloud pieces
    var blobHome = new Float32Array(NB * 2);   // uv
    var blobOff = new Float32Array(NB * 2);    // offset, aspect-corrected units
    var blobVel = new Float32Array(NB * 2);
    var blobPh = new Float32Array(NB * 4);
    var blobData = new Float32Array(NB * 4);
    (function initBlobs() {
      for (var r = 0; r < 4; r++) {
        for (var c = 0; c < 4; c++) {
          var i = r * 4 + c;
          blobHome[i * 2] = (c + 0.5 + (Math.random() - 0.5) * 0.7) / 4;
          blobHome[i * 2 + 1] = (r + 0.5 + (Math.random() - 0.5) * 0.7) / 4;
          for (var j = 0; j < 4; j++) blobPh[i * 4 + j] = Math.random();
        }
      }
    })();

    function initStar(i) {
      var depth = 0.25 + 0.75 * Math.pow(Math.random(), 1.6);
      var b = i * STRIDE;
      sd[b] = Math.random();
      sd[b + 1] = Math.random();
      sd[b + 2] = 0.55 + depth * 1.5;                         // size in css px
      sd[b + 3] = (0.35 + 0.65 * Math.random()) * (0.5 + 0.5 * depth);
      sd[b + 4] = Math.random();                              // twinkle phase
      sd[b + 5] = Math.random();                              // tint
      sd[b + 6] = depth;
      var v = i * 6;
      sv[v + 2] = (0.008 + 0.03 * depth) * (0.6 + 0.8 * Math.random());
      sv[v + 3] = Math.random() * Math.PI * 2;
      sv[v + 4] = 0.6 + Math.random() * 1.2;
      sv[v + 5] = Math.random() * 6.28;
      sv[v] = Math.cos(sv[v + 3]) * sv[v + 2];
      sv[v + 1] = Math.sin(sv[v + 3]) * sv[v + 2];
    }

    function setStarCount() {
      var want;
      if (typeof o.starCount === 'number') {
        want = o.starCount;
      } else {
        var area = Math.max(1, canvas.clientWidth * canvas.clientHeight);
        want = Math.round(area / (1280 * 720) * 260);
      }
      want = clamp(Math.round(want), 0, MAX_STARS);
      if (typeof o.starCount !== 'number') want = clamp(want, 120, MAX_STARS);
      for (var i = nStars; i < want; i++) initStar(i);
      nStars = want;
    }

    // ----- fallback -----
    function fallback(reason) {
      if (fellBack || destroyed) return;
      fellBack = true;
      stop();
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      var s = host.style;
      s.backgroundImage = 'url("' + o.image + '")';
      s.backgroundSize = 'cover';
      s.backgroundPosition = 'center ' + Math.round(o.focusY * 100) + '%';
      if (typeof o.onFallback === 'function') o.onFallback(reason);
      else console.warn('[NebulaBackground] Using static background: ' + reason);
    }

    // ----- WebGL setup -----
    function compile(type, src) {
      var s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        var log = gl.getShaderInfoLog(s);
        gl.deleteShader(s);
        throw new Error(log || 'shader compile failed');
      }
      return s;
    }

    function makeProgram(vsrc, fsrc, attribs) {
      var p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vsrc));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsrc));
      for (var i = 0; i < attribs.length; i++) gl.bindAttribLocation(p, i, attribs[i]);
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      return p;
    }

    function uniforms(p, names, out) {
      for (var i = 0; i < names.length; i++) out[names[i]] = gl.getUniformLocation(p, names[i]);
    }

    function makeNoiseTexture() {
      var n = NOISE, r = new Uint8Array(n * n), data = new Uint8Array(n * n * 4), x, y;
      for (var i = 0; i < r.length; i++) r[i] = Math.floor(Math.random() * 256);
      for (y = 0; y < n; y++) {
        for (x = 0; x < n; x++) {
          var o4 = (y * n + x) * 4;
          data[o4] = r[y * n + x];
          data[o4 + 1] = r[((y - 17 + n) % n) * n + ((x - 37 + n) % n)];   // same noise, shifted one layer
          data[o4 + 2] = Math.floor(Math.random() * 256);                  // ray start jitter
          data[o4 + 3] = 255;
        }
      }
      noiseTex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, noiseTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    }

    function initGL() {
      var attrs = { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' };
      gl = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
      if (!gl) throw new Error('WebGL not available');

      progV = makeProgram(VERT_C, FRAG_V, ['aPos']);
      progC = makeProgram(VERT_C, FRAG_C, ['aPos']);
      progS = makeProgram(VERT_S, FRAG_S, ['aPos', 'aA', 'aDepth']);

      bufC = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, bufC);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

      bufS = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, bufS);
      gl.bufferData(gl.ARRAY_BUFFER, sd.byteLength, gl.DYNAMIC_DRAW);

      var common = ['uTex', 'uNoise', 'uImg', 'uFocus', 'uBlob', 'uBlobR', 'uRes', 'uTime', 'uMouse', 'uActive', 'uParallax', 'uPush'];
      uniforms(progV, common.concat(['uSteps', 'uVol', 'uDepth']), UV);
      uniforms(progC, common.concat(['uVolTex', 'uRipple', 'uDistort', 'uDim']), UC);
      uniforms(progS, ['uTime', 'uDpr', 'uStars', 'uMaxPoint', 'uFocusD', 'uParallax'], US);

      var range = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
      maxPoint = range && range[1] ? range[1] : 64;

      makeNoiseTexture();

      // render target for the volume pass
      volTex = gl.createTexture();
      fbo = gl.createFramebuffer();
      volW = volH = 0;
    }

    function uploadTexture() {
      var src = img;
      var max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      if (img.naturalWidth > max || img.naturalHeight > max) {
        var sc = max / Math.max(img.naturalWidth, img.naturalHeight);
        var c = document.createElement('canvas');
        c.width = Math.floor(img.naturalWidth * sc);
        c.height = Math.floor(img.naturalHeight * sc);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        src = c;
      }
      imgW = src.width || img.naturalWidth;
      imgH = src.height || img.naturalHeight;
      tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    // ----- sizing -----
    function dpr() {
      return Math.min(window.devicePixelRatio || 1, o.maxPixelRatio) * quality;
    }

    function resizeVolume() {
      if (!gl) return;
      var w = Math.max(32, Math.round(canvas.width * volScale));
      var h = Math.max(32, Math.round(canvas.height * volScale));
      if (w === volW && h === volH) return;
      volW = w; volH = h;
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, volTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, volTex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    function resize() {
      if (!gl) return;
      var d = dpr();
      var w = Math.max(1, Math.round(canvas.clientWidth * d));
      var h = Math.max(1, Math.round(canvas.clientHeight * d));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      resizeVolume();
      setStarCount();
    }

    // ----- simulation -----
    function aspect() { return canvas.width / Math.max(1, canvas.height); }

    function simulate(dt) {
      var asp = aspect();
      var mx = pt.x * asp, my = pt.y;
      var act = pt.active;
      var evade = o.evade * (reduced && o.respectReducedMotion ? 0 : 1);
      var rScale = o.evadeRadius;

      // cloud pieces: wander + spring back + dodge the cursor
      var Rf = 0.36 * rScale;
      var amp = 0.045 * o.cloudWander;
      var maxOff = 0.3;
      var i, j;
      for (i = 0; i < NB; i++) {
        var hx = blobHome[i * 2] * asp, hy = blobHome[i * 2 + 1];
        var ox = blobOff[i * 2], oy = blobOff[i * 2 + 1];
        var vx = blobVel[i * 2], vy = blobVel[i * 2 + 1];
        var ph = i * 4;
        var tx = amp * Math.sin(time * 0.13 * (1 + blobPh[ph]) + blobPh[ph + 1] * 6.28);
        var ty = amp * Math.cos(time * 0.11 * (1 + blobPh[ph + 2]) + blobPh[ph + 3] * 6.28);
        var ax = 2.2 * (tx - ox) - 2.4 * vx;
        var ay = 2.2 * (ty - oy) - 2.4 * vy;
        if (act > 0.01 && evade > 0) {
          var dx = hx + ox - mx, dy = hy + oy - my;
          var d = Math.sqrt(dx * dx + dy * dy);
          if (d < Rf) {
            var f = 1 - d / Rf;
            f = f * f * 1.6 * evade * act;
            if (d < 1e-4) { dx = Math.cos(i); dy = Math.sin(i); d = 1; }
            ax += dx / d * f;
            ay += dy / d * f;
          }
        }
        vx += ax * dt; vy += ay * dt;
        ox += vx * dt; oy += vy * dt;
        var len = Math.sqrt(ox * ox + oy * oy);
        if (len > maxOff) { ox *= maxOff / len; oy *= maxOff / len; }
        blobOff[i * 2] = ox; blobOff[i * 2 + 1] = oy;
        blobVel[i * 2] = vx; blobVel[i * 2 + 1] = vy;
        j = i * 4;
        blobData[j] = hx; blobData[j + 1] = hy; blobData[j + 2] = ox; blobData[j + 3] = oy;
      }

      // stars: drift freely, scatter from the cursor
      var Rs = 0.17 * rScale;
      var relax = 1 - Math.exp(-dt * 1.2);
      var margin = 0.03;
      var drift = o.starDrift;
      for (i = 0; i < nStars; i++) {
        var b = i * STRIDE, v = i * 6;
        var x = sd[b] * asp, y = sd[b + 1];
        var depth = sd[b + 6];
        var svx = sv[v], svy = sv[v + 1];
        var ang = sv[v + 3] + Math.sin(time * 0.1 * sv[v + 4] + sv[v + 5]) * 1.4;
        var bs = sv[v + 2] * drift;
        var bx = Math.cos(ang) * bs, by = Math.sin(ang) * bs;
        if (act > 0.01 && evade > 0) {
          var sdx = x - mx, sdy = y - my;
          var sd2 = sdx * sdx + sdy * sdy;
          if (sd2 < Rs * Rs) {
            var sdist = Math.sqrt(sd2);
            var sf = 1 - sdist / Rs;
            var pa = sf * sf * 9 * evade * act * (0.5 + depth);
            if (sdist < 1e-4) { sdx = Math.cos(i); sdy = Math.sin(i); sdist = 1; }
            svx += sdx / sdist * pa * dt;
            svy += sdy / sdist * pa * dt;
          }
        }
        svx += (bx - svx) * relax;
        svy += (by - svy) * relax;
        var sp = Math.sqrt(svx * svx + svy * svy);
        if (sp > 0.9) { svx *= 0.9 / sp; svy *= 0.9 / sp; }
        x += svx * dt; y += svy * dt;
        var ux = x / asp;
        if (ux < -margin) ux += 1 + 2 * margin; else if (ux > 1 + margin) ux -= 1 + 2 * margin;
        if (y < -margin) y += 1 + 2 * margin; else if (y > 1 + margin) y -= 1 + 2 * margin;
        sd[b] = ux; sd[b + 1] = y;
        sv[v] = svx; sv[v + 1] = svy;
      }
    }

    function burst(ux, uy) {
      var asp = aspect();
      var cx = ux * asp, cy = uy;
      var strength = o.interaction * o.evade;
      if (strength <= 0) return;
      var i, dx, dy, d;
      for (i = 0; i < NB; i++) {
        dx = blobHome[i * 2] * asp + blobOff[i * 2] - cx;
        dy = blobHome[i * 2 + 1] + blobOff[i * 2 + 1] - cy;
        d = Math.sqrt(dx * dx + dy * dy);
        if (d < 0.6) {
          if (d < 1e-4) { dx = 1; dy = 0; d = 1; }
          var f = (1 - d / 0.6) * 1.1 * strength;
          blobVel[i * 2] += dx / d * f;
          blobVel[i * 2 + 1] += dy / d * f;
        }
      }
      for (i = 0; i < nStars; i++) {
        var b = i * STRIDE, v = i * 6;
        dx = sd[b] * asp - cx;
        dy = sd[b + 1] - cy;
        d = Math.sqrt(dx * dx + dy * dy);
        if (d < 0.45) {
          if (d < 1e-4) { dx = 1; dy = 0; d = 1; }
          var s = (1 - d / 0.45) * 1.2 * strength * (0.5 + sd[b + 6]);
          sv[v] += dx / d * s;
          sv[v + 1] += dy / d * s;
        }
      }
    }

    // ----- render -----
    function setShared(U, volumePass) {
      gl.uniform1i(U.uTex, 0);
      gl.uniform1i(U.uNoise, 1);
      gl.uniform2f(U.uImg, imgW, imgH);
      gl.uniform1f(U.uFocus, clamp(o.focusY, 0, 1));
      gl.uniform4fv(U.uBlob, blobData);
      gl.uniform1f(U.uBlobR, 0.25);
      gl.uniform1f(U.uTime, time);
      gl.uniform2f(U.uMouse, pt.x, pt.y);
      gl.uniform1f(U.uActive, pt.active);
      gl.uniform2f(U.uParallax, par.x, par.y);
      gl.uniform1f(U.uPush, o.interaction * (reduced && o.respectReducedMotion ? 0 : 1));
    }

    function draw() {
      if (!gl || !tex || gl.isContextLost()) return;
      var d = dpr();
      var useVolume = o.volume > 0.001;

      // camera: drifts on its own, and follows the pointer
      var rm = reduced && o.respectReducedMotion ? 0 : 1;
      par.x = ((pt.x - 0.5) * 2 * pt.active * 0.8 + Math.sin(time * 0.071) * 0.55 * rm) * o.parallax;
      par.y = ((pt.y - 0.5) * 2 * pt.active * 0.8 + Math.cos(time * 0.053) * 0.4 * rm) * o.parallax;

      gl.disable(gl.BLEND);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufC);
      gl.enableVertexAttribArray(0);
      gl.disableVertexAttribArray(1);
      gl.disableVertexAttribArray(2);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, noiseTex);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, volTex);

      // pass 1: volumetric clouds into the small texture
      if (useVolume) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.viewport(0, 0, volW, volH);
        gl.useProgram(progV);
        setShared(UV, true);
        gl.uniform2f(UV.uRes, volW, volH);
        gl.uniform1f(UV.uSteps, steps);
        gl.uniform1f(UV.uVol, o.volume);
        gl.uniform1f(UV.uDepth, o.depth);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }

      // pass 2: backdrop + clouds to the screen
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(progC);
      setShared(UC, false);
      gl.uniform2f(UC.uRes, canvas.width, canvas.height);
      gl.uniform1i(UC.uVolTex, 2);
      gl.uniform3f(UC.uRipple, ripple.x, ripple.y, ripple.t);
      gl.uniform1f(UC.uDistort, o.distortion);
      gl.uniform1f(UC.uDim, clamp(o.dim, 0, 0.95));
      if (!useVolume) {
        // nothing drawn into the volume texture: make it fully transparent
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // stars
      if (nStars > 0 && o.stars > 0) {
        gl.useProgram(progS);
        gl.bindBuffer(gl.ARRAY_BUFFER, bufS);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, sd.subarray(0, nStars * STRIDE));
        var stride = STRIDE * 4;
        gl.enableVertexAttribArray(0);
        gl.enableVertexAttribArray(1);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
        gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 8);
        gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 24);
        gl.uniform1f(US.uTime, time);
        gl.uniform1f(US.uDpr, d);
        gl.uniform1f(US.uStars, o.stars);
        gl.uniform1f(US.uMaxPoint, maxPoint);
        gl.uniform1f(US.uFocusD, 0.25 + clamp(o.focus, 0, 1) * 0.75);
        gl.uniform2f(US.uParallax, par.x * o.depth, par.y * o.depth);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.drawArrays(gl.POINTS, 0, nStars);
        gl.disable(gl.BLEND);
      }
    }

    function frame(now) {
      if (!running) return;
      raf = requestAnimationFrame(frame);

      var raw = (now - last) / 1000;
      last = now;
      var dt = Math.min(raw, 0.05);
      time += dt * o.speed;

      var kf = 1 - Math.exp(-dt * 12);
      pt.x += (pt.tx - pt.x) * kf;
      pt.y += (pt.ty - pt.y) * kf;
      pt.active += (pt.targetActive - pt.active) * (1 - Math.exp(-dt * 6));

      simulate(dt * o.speed);
      draw();

      // if the device cannot keep up: fewer ray steps first, then a smaller
      // volume texture, then a smaller canvas
      if (o.adaptive) {
        frameCount++;
        if (frameCount > 20) {
          accum += Math.min(raw, 0.2);
          if (frameCount >= 80) {
            if (accum / 60 > 0.036) {
              if (steps > 6) {
                steps = Math.max(6, steps - 3);
              } else if (volScale > 0.3) {
                volScale = Math.max(0.3, volScale - 0.1);
                resizeVolume();
              } else if (quality > 0.55) {
                quality = Math.max(0.55, quality - 0.15);
                resize();
              }
              draw();   // resizing clears the canvas, so redraw before it is shown
            }
            frameCount = 20;
            accum = 0;
          }
        }
      }
    }

    function start() {
      if (running || destroyed || fellBack || !tex) return;
      if (!visible || document.hidden) return;
      if (reduced && o.respectReducedMotion) { draw(); return; }
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }

    function stop() {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }

    // ----- input -----
    function toLocal(e) {
      var r = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - r.left) / r.width,
        y: 1 - (e.clientY - r.top) / r.height
      };
    }
    function onMove(e) {
      var p = toLocal(e);
      pt.tx = p.x;
      pt.ty = p.y;
      pt.targetActive = (p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1) ? 1 : 0;
    }
    function onDown(e) {
      var p = toLocal(e);
      if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return;
      pt.tx = p.x; pt.ty = p.y;
      if (e.pointerType === 'touch') { pt.x = p.x; pt.y = p.y; pt.targetActive = 1; }
      ripple.x = p.x; ripple.y = p.y; ripple.t = time;
      if (!(reduced && o.respectReducedMotion)) burst(p.x, p.y);
    }
    function onLeave() { pt.targetActive = 0; }
    function onUp(e) { if (e.pointerType === 'touch') pt.targetActive = 0; }

    // ----- visibility, motion preference, context loss -----
    var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    function onMotionPref() {
      reduced = !!(mq && mq.matches);
      stop();
      start();
    }
    function onVisibility() { if (document.hidden) stop(); else start(); }
    function onContextLost(e) { e.preventDefault(); stop(); }
    function onContextRestored() {
      try {
        initGL();
        uploadTexture();
        resize();
        start();
      } catch (err) { fallback(String(err && err.message || err)); }
    }

    var ro = null, io = null;
    function onWinResize() { resize(); draw(); }

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave, { passive: true });
    window.addEventListener('blur', onLeave);
    document.addEventListener('visibilitychange', onVisibility);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);
    if (mq) {
      if (mq.addEventListener) mq.addEventListener('change', onMotionPref);
      else if (mq.addListener) mq.addListener(onMotionPref);
    }
    reduced = !!(mq && mq.matches);

    if (window.ResizeObserver) {
      ro = new ResizeObserver(function () { resize(); draw(); });
      ro.observe(canvas);
    } else {
      window.addEventListener('resize', onWinResize);
    }
    if (window.IntersectionObserver && !isPage) {
      io = new IntersectionObserver(function (entries) {
        visible = entries[0].isIntersecting;
        if (visible) start(); else stop();
      });
      io.observe(canvas);
    }

    // ----- go -----
    try {
      initGL();
    } catch (err) {
      fallback(String(err && err.message || err));
    }

    if (!fellBack) {
      img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () {
        if (destroyed || fellBack) return;
        try {
          uploadTexture();
          resize();
          simulate(0);
          draw();
          cs.opacity = '1';
          start();
          if (typeof o.onReady === 'function') o.onReady();
        } catch (err) {
          fallback(String(err && err.message || err) +
            ' (if you opened this file directly from disk, serve it from a web server instead)');
        }
      };
      img.onerror = function () { fallback('could not load image "' + o.image + '"'); };
      img.src = o.image;
    }

    // ----- public handle -----
    return {
      canvas: canvas,
      pause: stop,
      resume: start,
      setOptions: function (next) {
        for (var key in next) o[key] = next[key];
        if (next.maxPixelRatio !== undefined || next.starCount !== undefined) resize();
        if (!running) draw();
      },
      destroy: function () {
        destroyed = true;
        stop();
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerdown', onDown);
        window.removeEventListener('pointerup', onUp);
        document.documentElement.removeEventListener('pointerleave', onLeave);
        window.removeEventListener('blur', onLeave);
        window.removeEventListener('resize', onWinResize);
        document.removeEventListener('visibilitychange', onVisibility);
        if (mq) {
          if (mq.removeEventListener) mq.removeEventListener('change', onMotionPref);
          else if (mq.removeListener) mq.removeListener(onMotionPref);
        }
        if (ro) ro.disconnect();
        if (io) io.disconnect();
        if (gl) {
          var ext = gl.getExtension('WEBGL_lose_context');
          if (ext) ext.loseContext();
        }
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
        if (!isPage) {
          host.style.position = prevPosition;
          host.style.isolation = prevIsolation;
        }
      }
    };
  }

  // <div data-nebula data-src="nebula.jpg" data-speed="1.2"></div>
  function autoInit() {
    var nodes = document.querySelectorAll('[data-nebula]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var opts = { image: el.getAttribute('data-src') };
      var numeric = ['volume', 'depth', 'focus', 'speed', 'distortion', 'cloudWander', 'stars', 'starCount',
                     'starDrift', 'evade', 'evadeRadius', 'interaction', 'parallax', 'dim', 'focusY', 'maxPixelRatio'];
      for (var j = 0; j < numeric.length; j++) {
        var attr = 'data-' + numeric[j].replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); });
        if (el.hasAttribute(attr)) opts[numeric[j]] = parseFloat(el.getAttribute(attr));
      }
      create(el, opts);
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoInit);
    else autoInit();
  }

  return { create: create, defaults: DEFAULTS };
});
