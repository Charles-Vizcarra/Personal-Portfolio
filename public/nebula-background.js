/*!
 * NebulaBackground
 * Animated, interactive WebGL background built from a nebula image.
 *
 *  - The nebula drifts subtly, with localized cursor distortion while hovering
 *  - Three parallax star layers drift and twinkle
 *  - Cursor / touch: lens distortion, parallax, star dispersal and a light ripple
 *  - Pauses when hidden or off-screen, respects prefers-reduced-motion,
 *    lowers resolution automatically on slow GPUs, and falls back to a static
 *    image if WebGL or the image is unavailable.
 *
 * No dependencies.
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
    speed: 1,               // overall animation speed (0 = frozen)
    stars: 1,               // star brightness / amount (0 = off)
    interaction: 1,         // strength of the pointer effects (0 = off)
    parallax: 1,            // how much layers shift with the pointer
    dim: 0.1,               // 0 to 1, darkens the whole background so text stays readable
    focusY: 0.42,           // 0 to 1, which part of the image stays in view on wide screens
    maxPixelRatio: 2,       // cap on devicePixelRatio (lower = faster)
    adaptive: true,         // automatically lower resolution on slow devices
    respectReducedMotion: true,
    zIndex: -1,
    onReady: null,
    onFallback: null
  };

  var VERT = [
    'attribute vec2 aPos;',
    'void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }'
  ].join('\n');

  var FRAG = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif',
    'uniform sampler2D uTex;',
    'uniform vec2 uRes;',
    'uniform vec2 uImg;',
    'uniform float uTime;',
    'uniform float uDpr;',
    'uniform vec2 uMouse;',
    'uniform vec2 uVel;',
    'uniform float uActive;',
    'uniform vec2 uParallax;',
    'uniform vec3 uRipple;',
    'uniform float uPush;',
    'uniform float uStars;',
    'uniform float uDim;',
    'uniform float uFocus;',

    'float hash21(vec2 p){',
    '  p = fract(p * vec2(123.34, 456.21));',
    '  p += dot(p, p + 45.32);',
    '  return fract(p.x * p.y);',
    '}',

    'float noise(vec2 p){',
    '  vec2 i = floor(p);',
    '  vec2 f = fract(p);',
    '  float a = hash21(i);',
    '  float b = hash21(i + vec2(1.0, 0.0));',
    '  float c = hash21(i + vec2(0.0, 1.0));',
    '  float d = hash21(i + vec2(1.0, 1.0));',
    '  vec2 u = f * f * (3.0 - 2.0 * f);',
    '  return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;',
    '}',

    'float fbm(vec2 p){',
    '  float v = 0.0;',
    '  float a = 0.5;',
    '  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);',
    '  for (int i = 0; i < 4; i++) {',
    '    v += a * noise(p);',
    '    p = m * p;',
    '    a *= 0.5;',
    '  }',
    '  return v;',
    '}',

    // three layers of stars: small and slow at the back, larger and faster at the front
    'vec3 stars(vec2 fragPx, vec2 mousePx, float t){',
    '  vec3 acc = vec3(0.0);',
    '  for (int i = 0; i < 3; i++) {',
    '    float fi = float(i);',
    '    float cell = (46.0 + fi * 38.0) * uDpr;',
    '    float depth = 0.4 + fi * 0.5;',
    '    vec2 pos = fragPx;',
    '    vec2 dpx = fragPx - mousePx;',
    '    float rr = length(dpx) / uRes.y;',
    '    pos += normalize(dpx + 0.001) * exp(-rr * rr * 40.0) * uActive * 30.0 * uDpr * depth * uPush;',
    '    pos += vec2(1.0, 0.35) * t * (5.0 + fi * 5.0) * uDpr;',
    '    pos -= uParallax * 30.0 * depth * uDpr;',
    '    vec2 g = pos / cell;',
    '    vec2 id = floor(g);',
    '    vec2 f = fract(g);',
    '    float h = hash21(id + fi * 17.0);',
    '    float prob = (0.24 - fi * 0.07) * min(uStars, 1.5);',
    '    float present = step(1.0 - prob, h);',
    '    vec2 o = vec2(hash21(id + 3.1 + fi), hash21(id + 9.7 + fi)) * 0.6 + 0.2;',
    '    float d = length(f - o) * cell;',
    '    float rad = (0.7 + fi * 0.55) * uDpr;',
    '    float tw = 0.55 + 0.45 * sin(t * (0.8 + 2.2 * hash21(id + 5.5)) + h * 40.0);',
    '    float core = smoothstep(rad * 1.4, 0.0, d);',
    '    float glow = exp(-(d * d) / (rad * rad * 9.0)) * 0.35;',
    '    float hb = hash21(id * 1.7 + 11.0 + fi);',
    '    float br = (core + glow) * tw * present * (0.55 + 0.9 * hb);',
    '    vec3 tint = mix(vec3(1.0, 0.96, 0.92), vec3(0.72, 0.66, 1.0), fract(h * 53.1));',
    '    acc += tint * br;',
    '  }',
    '  return acc * uStars;',
    '}',

    'void main(){',
    '  vec2 frag = gl_FragCoord.xy;',
    '  vec2 uv = frag / uRes;',
    '  float asp = uRes.x / uRes.y;',
    '  vec2 p = vec2(uv.x * asp, uv.y);',
    '  float t = uTime;',

    // pointer, in the same aspect-corrected space
    '  vec2 m = vec2(uMouse.x * asp, uMouse.y);',
    '  vec2 dm = p - m;',
    '  float fall = exp(-dot(dm, dm) * 14.0) * uActive;',

    // cloud flow: two layers of domain warping
    '  vec2 q = vec2(fbm(p * 1.6 + vec2(0.0, t * 0.045)), fbm(p * 1.6 + vec2(5.2, -t * 0.04)));',
    '  vec2 w = vec2(fbm(p * 2.4 + 2.2 * q + vec2(1.7, 9.2) + t * 0.03),',
    '                fbm(p * 2.4 + 2.2 * q + vec2(8.3, 2.8) - t * 0.032));',
    '  vec2 flow = w - 0.5;',

    // Warp only near the pointer, and only while it is over the page.
    '  vec2 disp = -dm * fall * 0.22 * uPush;',
    '  disp -= uVel * fall * 0.03 * uPush;',

    // A click ripple also bends the image briefly as it expands.
    '  float age = t - uRipple.z;',
    '  float on = step(0.0, age) * step(age, 3.0);',
    '  vec2 rippleWarpDelta = p - vec2(uRipple.x * asp, uRipple.y);',
    '  float rippleWarpDistance = length(rippleWarpDelta);',
    '  float rippleWarpFront = age * 0.55;',
    '  float rippleWave = sin((rippleWarpDistance - rippleWarpFront) * 34.0)',
      ' * exp(-abs(rippleWarpDistance - rippleWarpFront) * 10.0) * exp(-age * 1.4) * on;',
    '  disp += normalize(rippleWarpDelta + 0.0001) * rippleWave * 0.018 * uPush;',

    // Keep ambient motion to a tiny whole-image drift; cursor deformation stays local.
    '  vec2 suv = uv + vec2(disp.x / asp, disp.y);',
    '  suv += uParallax * 0.012 + vec2(sin(t * 0.05), cos(t * 0.04)) * 0.006;',
    '  vec2 size = uImg * max(uRes.x / uImg.x, uRes.y / uImg.y) * 1.08;',
    '  vec2 halfWin = (uRes / size) * 0.5;',
    '  vec2 center = vec2(0.5, clamp(uFocus, halfWin.y, 1.0 - halfWin.y));',
    '  vec2 iuv = (suv - 0.5) * uRes / size + center;',
    '  iuv = 1.0 - abs(1.0 - mod(iuv, 2.0));',
    '  vec3 col = texture2D(uTex, iuv).rgb;',
    '  float lum = dot(col, vec3(0.299, 0.587, 0.114));',

    // moving light inside the clouds + fine detail so wide screens do not look soft
    '  float breathe = fbm(p * 1.3 + vec2(t * 0.05, -t * 0.03));',
    '  col *= 0.9 + 0.2 * breathe;',
    '  float det = fbm(p * 7.0 + flow * 4.0 + t * 0.02);',
    '  col *= 0.95 + 0.1 * det;',

    // glow under the cursor
    '  col += vec3(0.55, 0.25, 0.9) * fall * (0.04 + lum * 0.5) * uPush;',

    // stars on top
    '  col += stars(frag, uMouse * uRes, t);',

    // Click ripple is a light pulse, not a displacement of the background image.
    '  float rippleAge = t - uRipple.z;',
    '  float rippleOn = step(0.0, rippleAge) * step(rippleAge, 3.0);',
    '  vec2 rippleDelta = p - vec2(uRipple.x * asp, uRipple.y);',
    '  float rippleRadius = rippleAge * 0.55;',
    '  float rippleGlow = exp(-abs(length(rippleDelta) - rippleRadius) * 42.0) * exp(-rippleAge * 1.4) * rippleOn;',
    '  col += vec3(0.55, 0.25, 0.9) * rippleGlow * 0.16 * uPush;',

    // vignette, dimming, grain
    '  float vig = smoothstep(1.25, 0.35, length((uv - 0.5) * vec2(asp * 0.9, 1.1)));',
    '  col *= 0.65 + 0.35 * vig;',
    '  col *= 1.0 - uDim;',
    '  col += (hash21(frag + fract(t) * 100.0) - 0.5) * 0.012;',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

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
    var gl = null, prog = null, buf = null, tex = null, U = {};
    var img = null, imgW = 1, imgH = 1;
    var raf = 0, running = false, destroyed = false, visible = true;
    var time = 3, last = 0;
    var quality = 1, frameCount = 0, accum = 0;
    var reduced = false;
    var pt = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, vx: 0, vy: 0, active: 0, targetActive: 0, px: 0, py: 0 };
    var ripple = { x: 0.5, y: 0.5, t: -100 };
    var fellBack = false;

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

    function initGL() {
      var attrs = { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' };
      gl = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
      if (!gl) throw new Error('WebGL not available');

      var vs = compile(gl.VERTEX_SHADER, VERT);
      var fs = compile(gl.FRAGMENT_SHADER, FRAG);
      prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      gl.useProgram(prog);

      buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      var loc = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

      var names = ['uTex', 'uRes', 'uImg', 'uTime', 'uDpr', 'uMouse', 'uVel', 'uActive', 'uParallax',
                   'uRipple', 'uPush', 'uStars', 'uDim', 'uFocus'];
      for (var i = 0; i < names.length; i++) U[names[i]] = gl.getUniformLocation(prog, names[i]);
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
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    // ----- sizing -----
    function dpr() {
      return Math.min(window.devicePixelRatio || 1, o.maxPixelRatio) * quality;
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
    }

    // ----- render -----
    function draw() {
      if (!gl || !tex || gl.isContextLost()) return;
      var d = dpr();
      var push = o.interaction * (reduced && o.respectReducedMotion ? 0 : 1);
      gl.uniform1i(U.uTex, 0);
      gl.uniform2f(U.uRes, canvas.width, canvas.height);
      gl.uniform2f(U.uImg, imgW, imgH);
      gl.uniform1f(U.uTime, time);
      gl.uniform1f(U.uDpr, d);
      gl.uniform2f(U.uMouse, pt.x, pt.y);
      gl.uniform2f(U.uVel, pt.vx, pt.vy);
      gl.uniform1f(U.uActive, pt.active);
      gl.uniform2f(U.uParallax, (pt.x - 0.5) * 2 * o.parallax * pt.active, (pt.y - 0.5) * 2 * o.parallax * pt.active);
      gl.uniform3f(U.uRipple, ripple.x, ripple.y, ripple.t);
      gl.uniform1f(U.uPush, push);
      gl.uniform1f(U.uStars, o.stars);
      gl.uniform1f(U.uDim, clamp(o.dim, 0, 0.95));
      gl.uniform1f(U.uFocus, clamp(o.focusY, 0, 1));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function frame(now) {
      if (!running) return;
      raf = requestAnimationFrame(frame);

      var raw = (now - last) / 1000;
      last = now;
      var dt = Math.min(raw, 0.1);
      time += dt * o.speed;

      // pointer smoothing
      var ox = pt.x, oy = pt.y;
      var kf = 1 - Math.exp(-dt * 9);
      pt.x += (pt.tx - pt.x) * kf;
      pt.y += (pt.ty - pt.y) * kf;
      var inv = dt > 0.0001 ? 1 / dt : 0;
      var kv = 1 - Math.exp(-dt * 6);
      pt.vx += (clamp((pt.x - ox) * inv, -3, 3) - pt.vx) * kv;
      pt.vy += (clamp((pt.y - oy) * inv, -3, 3) - pt.vy) * kv;
      pt.active += (pt.targetActive - pt.active) * (1 - Math.exp(-dt * 4));

      draw();

      // lower the resolution if the device cannot keep up
      if (o.adaptive && quality > 0.55) {
        frameCount++;
        if (frameCount > 20) {
          accum += raw;
          if (frameCount >= 80) {
            if (accum / 60 > 0.036) {
              quality = Math.max(0.55, quality - 0.15);
              resize();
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
      ro = new ResizeObserver(function () { resize(); if (!running) draw(); });
      ro.observe(canvas);
    } else {
      window.addEventListener('resize', resize);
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
        if (next.maxPixelRatio !== undefined) resize();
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
        window.removeEventListener('resize', resize);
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
      var numeric = ['speed', 'stars', 'interaction', 'parallax', 'dim', 'focusY', 'maxPixelRatio'];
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
