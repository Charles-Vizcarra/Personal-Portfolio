// Interactive purple planet — drag to rotate, auto-rotates, light stays fixed.
//
//   import { createPlanet } from './planet.js';
//   const planet = createPlanet(document.getElementById('planet'));
//
// The container just needs a size (e.g. width/height in CSS). Background is transparent.

import * as THREE from 'three';

// Light direction in view space (x = right, y = up, z = toward the viewer).
// Comes from the right, a little above and slightly behind -> lit crescent on the upper-right edge.
// This never changes, so the bright spot stays put no matter how the planet turns.
const LIGHT_DIR = new THREE.Vector3(0.7, 0.7, -0.45).normalize();

const VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;      // geometric sphere normal in VIEW-ALIGNED world space (does not rotate with the planet)
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    // The planet sits at the origin, so (world position - centre) is the normal of the sphere
    // at this screen location. It depends on where the pixel is, not on how the planet is turned.
    vN = normalize(wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SURFACE_FRAG = /* glsl */ `
  uniform sampler2D uAlbedo;
  uniform sampler2D uLights;
  uniform vec3 uLightDir;
  varying vec2 vUv;
  varying vec3 vN;

  float fresnelSchlick(float c, float f0) { return f0 + (1.0 - f0) * pow(1.0 - c, 5.0); }

  void main() {
    vec3 N = normalize(vN);
    vec3 V = vec3(0.0, 0.0, 1.0);                 // orthographic camera looks down -Z
    float ndl = dot(N, uLightDir);
    float ndv = clamp(dot(N, V), 0.0, 1.0);

    vec3 albedo = texture2D(uAlbedo, vUv).rgb;    // linear (texture is flagged sRGB)
    vec3 lightsTex = texture2D(uLights, vUv).rgb;

    // sunlight + faint self-glow so the night side keeps a hint of cloud texture
    // (night side stays almost black, like the reference)
    float day = smoothstep(-0.05, 0.9, ndl);
    vec3 col = albedo * (vec3(1.2, 0.72, 1.1) * day * 4.2 + 0.006);

    // dim blue fill light from the upper-left edge (also fixed to the view, never rotates)
    vec3 fillDir = normalize(vec3(-0.9, 0.3, -0.3));
    float fill = max(dot(N, fillDir), 0.0);
    col += albedo * vec3(0.12, 0.40, 1.6) * pow(fill, 5.0) * 0.8;

    // city-light specks on the dark side
    col += lightsTex * 6.0;

    // glowing limb: only where the surface faces the light, strongest at the silhouette
    float F = fresnelSchlick(ndv, 0.1436);
    float rim = clamp((F - 0.35) / 0.60, 0.0, 1.0);
    float lit = clamp((ndl - 0.15) / 0.80, 0.0, 1.0);
    col += vec3(0.95, 0.18, 0.95) * rim * lit * 2.6;

    // faint cool blue haze on the shadow-side limb
    col += vec3(0.10, 0.25, 0.95) * rim * (1.0 - lit) * 0.3;

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

const ATMO_FRAG = /* glsl */ `
  uniform vec3 uLightDir;
  varying vec3 vN;

  void main() {
    vec3 N = normalize(vN);
    float ndv = abs(N.z);
    float ndl = dot(N, uLightDir);
    float F = 0.0311 + (1.0 - 0.0311) * pow(1.0 - ndv, 5.0);
    float afr = clamp((F - 0.55) / 0.45, 0.0, 1.0);
    float alit = clamp((ndl - 0.10) / 0.80, 0.0, 1.0);
    float a = afr * alit;
    gl_FragColor = vec4(vec3(0.85, 0.20, 1.0) * a * 1.2, a);
    #include <colorspace_fragment>
  }
`;

export function createPlanet(container, options = {}) {
  const {
    albedoUrl = '/planet/albedo.jpg',
    lightsUrl = '/planet/lights.png',
    autoRotateSpeed = 0.26,
    dragSensitivity = 0.006,
    touchAction = 'none',
    maxPixelRatio = 2,
    onReady = () => {},
  } = options;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
  const canvas = renderer.domElement;
  canvas.style.cssText = `display:block;width:100%;height:100%;cursor:grab;touch-action:${touchAction};user-select:none;-webkit-user-select:none`;
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', 'Interactive 3D planet. Drag to rotate; use the arrow keys when focused.');
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  camera.position.set(0, 0, 8);

  const loader = new THREE.TextureLoader();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  let loadedTextures = 0;
  const loadTex = (url) => {
    const t = loader.load(
      url,
      () => {
        loadedTextures += 1;
        if (loadedTextures === 2) onReady();
      },
      undefined,
      (error) => console.error(`Failed to load planet texture: ${url}`, error),
    );
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = maxAniso;
    return t;
  };

  const lightUniform = { value: LIGHT_DIR.clone() };

  const planetMat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: SURFACE_FRAG,
    uniforms: { uAlbedo: { value: loadTex(albedoUrl) }, uLights: { value: loadTex(lightsUrl) }, uLightDir: lightUniform },
    toneMapped: false,
  });
  const planet = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), planetMat);
  scene.add(planet);

  const atmoMat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: ATMO_FRAG,
    uniforms: { uLightDir: lightUniform },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.018, 96, 48), atmoMat);
  scene.add(atmo); // never rotates, only the planet does

  // start with a pleasant orientation + axial tilt
  const spinAxis = new THREE.Vector3(0.2, 1.0, 0.3).normalize();
  planet.quaternion.setFromEuler(new THREE.Euler(0.35, 2.4, -0.2));

  // ---- rotation state ----
  const autoVel = spinAxis.clone().multiplyScalar(autoRotateSpeed);   // world angular velocity (rad/s)
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let autoEnabled = !reducedMotion.matches;
  const vel = autoEnabled ? autoVel.clone() : new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const tmpAxis = new THREE.Vector3();
  let dragging = false;
  let activePointerId = null;
  let lastX = 0, lastY = 0, lastT = 0;

  const rotateBy = (axis, angle) => {
    tmpQ.setFromAxisAngle(axis, angle);
    planet.quaternion.premultiply(tmpQ).normalize();
  };

  const onPointerDown = (e) => {
    if (e.button !== 0 || dragging) return;
    dragging = true;
    activePointerId = e.pointerId;
    lastX = e.clientX; lastY = e.clientY; lastT = performance.now();
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
    vel.set(0, 0, 0);
  };
  const onPointerMove = (e) => {
    if (!dragging) return;
    const now = performance.now();
    const dt = Math.max((now - lastT) / 1000, 1 / 240);
    const dx = (e.clientX - lastX) * dragSensitivity;
    const dy = (e.clientY - lastY) * dragSensitivity;
    lastX = e.clientX; lastY = e.clientY; lastT = now;
    // drag right -> surface moves right (spin about screen Y), drag down -> surface moves down (spin about screen X)
    rotateBy(tmpAxis.set(0, 1, 0), dx);
    rotateBy(tmpAxis.set(1, 0, 0), dy);
    // remember the flick so it coasts after release
    const inst = new THREE.Vector3(dy / dt, dx / dt, 0);
    vel.lerp(inst, 0.5);
  };
  const endDrag = (e) => {
    if (!dragging || activePointerId !== e.pointerId) return;
    dragging = false;
    activePointerId = null;
    canvas.style.cursor = 'grab';
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    if (performance.now() - lastT > 100) vel.set(0, 0, 0); // held still before releasing -> no fling
  };
  const onKeyDown = (e) => {
    const angle = 0.12;
    if (e.key === 'ArrowLeft') rotateBy(tmpAxis.set(0, 1, 0), -angle);
    else if (e.key === 'ArrowRight') rotateBy(tmpAxis.set(0, 1, 0), angle);
    else if (e.key === 'ArrowUp') rotateBy(tmpAxis.set(1, 0, 0), -angle);
    else if (e.key === 'ArrowDown') rotateBy(tmpAxis.set(1, 0, 0), angle);
    else return;
    e.preventDefault();
  };
  const onReducedMotionChange = () => {
    autoEnabled = !reducedMotion.matches;
    if (!autoEnabled && !dragging) vel.set(0, 0, 0);
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', endDrag);
  canvas.addEventListener('keydown', onKeyDown);
  reducedMotion.addEventListener('change', onReducedMotionChange);

  // ---- sizing ----
  const resize = () => {
    const w = Math.max(container.clientWidth, 1);
    const h = Math.max(container.clientHeight, 1);
    renderer.setSize(w, h, false);
    const aspect = w / h;
    const half = 1;
    if (aspect >= 1) { camera.left = -half * aspect; camera.right = half * aspect; camera.top = half; camera.bottom = -half; }
    else { camera.left = -half; camera.right = half; camera.top = half / aspect; camera.bottom = -half / aspect; }
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  // ---- loop (pauses when off-screen / tab hidden) ----
  let visible = true;
  const io = new IntersectionObserver((entries) => { visible = entries[0].isIntersecting; }, { threshold: 0 });
  io.observe(container);

  let prev = performance.now();
  let raf = 0;
  const frame = (t) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((t - prev) / 1000, 0.1);
    prev = t;
    if (!visible || document.hidden) return;
    if (!dragging) {
      // ease the spin back to the gentle auto-rotation after a fling
      const target = autoEnabled ? autoVel : tmpAxis.set(0, 0, 0);
      vel.lerp(target, 1 - Math.exp(-dt * 1.2));
      const speed = vel.length();
      if (speed > 1e-6) rotateBy(tmpAxis.copy(vel).normalize(), speed * dt);
    }
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(frame);

  return {
    canvas,
    renderer,
    setAutoRotate(on) { autoEnabled = !!on; },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect(); io.disconnect();
      planet.geometry.dispose(); atmo.geometry.dispose();
      planetMat.uniforms.uAlbedo.value.dispose(); planetMat.uniforms.uLights.value.dispose();
      planetMat.dispose(); atmoMat.dispose();
      renderer.dispose();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', endDrag);
      canvas.removeEventListener('pointercancel', endDrag);
      canvas.removeEventListener('lostpointercapture', endDrag);
      canvas.removeEventListener('keydown', onKeyDown);
      reducedMotion.removeEventListener('change', onReducedMotionChange);
      canvas.remove();
    },
  };
}
