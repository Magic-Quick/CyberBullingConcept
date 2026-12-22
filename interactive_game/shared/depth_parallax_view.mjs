// WebGL2 24-step depth-map ray-marching parallax (same shader & inverted mouse feel as Chronicles DepthParallax.ts)

const VERTEX_SHADER = `#version 300 es
in vec2 aPosition;
out vec2 vUv;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
  vUv = vec2(aPosition.x * 0.5 + 0.5, 0.5 - aPosition.y * 0.5);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 finalColor;
uniform sampler2D uColor;
uniform sampler2D uDepth;
uniform vec2 uCamera;
uniform vec2 uCover;
uniform float uStrength;
uniform float uAspect;
uniform vec2 uSpan;
uniform vec2 uCenter;

float heightAt(vec2 uv) {
  return texture(uDepth, clamp(uv, vec2(0.001), vec2(0.999))).r;
}

vec2 projectDepth(vec2 base, vec2 ray) {
  vec2 uv = base + ray * 0.5;
  vec2 previous = uv;
  float previousDelta = 1.0 - heightAt(uv);
  if (previousDelta < 0.0001) return uv;
  for (int i = 1; i <= 24; i++) {
    previous = uv;
    float layer = float(i) / 24.0;
    uv = base + ray * (0.5 - layer);
    float delta = 1.0 - heightAt(uv) - layer;
    if (delta <= 0.0) {
      return mix(previous, uv, clamp(previousDelta / max(previousDelta - delta, 0.00001), 0.0, 1.0));
    }
    previousDelta = delta;
  }
  return uv;
}

void main() {
  vec2 base = (vUv - 0.5) * uSpan + uCenter;
  vec2 ray = uCamera * uStrength * vec2(1.0, uAspect) * uCover;
  vec2 uv = dot(ray, ray) < 0.00000001 ? base : projectDepth(base, ray);
  finalColor = texture(uColor, clamp(uv, vec2(0.001), vec2(0.999)));
}`;

const DEPTH_MAP_LOOKUP = [
  {
    match: 'ship_cistam',
    depthUrl: 'shared/ship_cistam_depth.webp',
    strength: 0.022,
    zoom: 1.06,
  },
  {
    match: 'ai_lord_throne_book_reading_narrator',
    depthUrl: '../assets/d86fb75d491956edf037-Ch-UPT7N.webp',
    strength: 0.026,
    zoom: 1.07,
  },
  {
    match: 'ai_lord_face_closeup_canonical_1080p',
    depthUrl: '../assets/5d7ef2e1d50f34fb4ac3-BpBJqKKJ.webp',
    strength: 0.024,
    zoom: 1.06,
  },
  {
    match: 'ai_lord_face_extreme_closeup_canonical_1080p',
    depthUrl: '../assets/c49140c604e7c15294d3-BfroiPKf.webp',
    strength: 0.022,
    zoom: 1.06,
  },
];

export function resolveDepthProfile(imageUrl) {
  if (!imageUrl) return null;
  const str = String(imageUrl);
  for (const item of DEPTH_MAP_LOOKUP) {
    if (str.includes(item.match)) return item;
  }
  return null;
}

/**
 * Reusable single-WebGL2-context 3D depth viewer that can be mounted inside any `.player-media-box`.
 * Inverted mouse control + smooth return to gentle elliptical orbit after 1.3s idle.
 */
export class PlayerDepthParallax {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'player-depth-canvas';
    this.canvas.style.cssText = 'position:absolute; inset:0; width:100%; height:100%; display:block; pointer-events:none;';
    this.gl = null;
    this.program = null;
    this.locations = {};
    this.cache = new Map();
    this.pair = null;
    this.container = null;
    this.fallbackImg = null;
    this.currentUrl = '';
    this.currentProfile = null;
    this.failed = false;
    this.rafId = 0;
    this.gen = 0;

    // Camera state
    this.camX = 0;
    this.camY = 0;
    this.targetX = 0;
    this.targetY = 0;
    this.manualMix = 0;
    this.lastPointer = -Infinity;
    this.lastFrame = performance.now();
    this.startTime = performance.now();
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerLeave = this.onPointerLeave.bind(this);
    this.tick = this.tick.bind(this);

    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    document.addEventListener('pointerleave', this.onPointerLeave);
  }

  initGl() {
    if (this.gl) return true;
    if (this.failed) return false;
    try {
      const gl = this.canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: true,
      });
      if (!gl) throw new Error('WebGL2 unavailable');
      const compile = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          throw new Error(gl.getShaderInfoLog(s) || 'Shader compile error');
        }
        return s;
      };
      const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
      const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
      const program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program) || 'Program link error');
      }

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
      gl.useProgram(program);
      const pos = gl.getAttribLocation(program, 'aPosition');
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);

      for (const name of ['uColor', 'uDepth', 'uCamera', 'uCover', 'uStrength', 'uAspect', 'uSpan', 'uCenter']) {
        this.locations[name] = gl.getUniformLocation(program, name);
      }
      gl.uniform1i(this.locations.uColor, 0);
      gl.uniform1i(this.locations.uDepth, 1);

      this.gl = gl;
      this.program = program;
      return true;
    } catch (err) {
      this.failed = true;
      console.warn('[PlayerDepthParallax] fallback to 2D:', err);
      return false;
    }
  }

  onPointerMove(ev) {
    if (!this.container) return;
    const rect = this.container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(-1, Math.min(1, ((ev.clientX - rect.left) / rect.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, ((ev.clientY - rect.top) / rect.height) * 2 - 1));
    // Inverted mouse feel matching Chronicles film
    this.targetX = -nx;
    this.targetY = -ny;
    this.lastPointer = performance.now();
  }

  onPointerLeave() {
    this.lastPointer = -Infinity;
  }

  loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
  }

  uploadTexture(img) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    return tex;
  }

  mount(container, imageUrl) {
    this.container = container;
    this.fallbackImg = container.querySelector('img');
    container.style.position = 'relative';

    const profile = resolveDepthProfile(imageUrl);
    if (!profile || this.reduced.matches || !this.initGl()) {
      this.currentProfile = null;
      this.currentUrl = imageUrl || '';
      this.canvas.remove();
      if (this.fallbackImg) this.fallbackImg.style.opacity = '1';
      // Gentle CSS 3D tilt fallback for images without a depth map (e.g., Slack screenshots)
      this.startLoop();
      return;
    }

    if (this.canvas.parentElement !== container) {
      container.appendChild(this.canvas);
    }

    const cacheKey = `${imageUrl}|${profile.depthUrl}`;
    this.currentProfile = profile;
    this.currentUrl = imageUrl;

    const cached = this.cache.get(cacheKey);
    if (cached) {
      this.pair = cached;
      this.canvas.dataset.depthState = 'active';
      if (this.fallbackImg) this.fallbackImg.style.opacity = '0';
      this.startLoop();
      return;
    }

    const gen = ++this.gen;
    this.canvas.dataset.depthState = 'loading';
    Promise.all([this.loadImage(imageUrl), this.loadImage(profile.depthUrl)])
      .then(([colorImg, depthImg]) => {
        if (gen !== this.gen || this.failed || !this.gl) return;
        const pair = {
          color: this.uploadTexture(colorImg),
          depth: this.uploadTexture(depthImg),
          width: colorImg.naturalWidth || 16,
          height: colorImg.naturalHeight || 9,
        };
        this.cache.set(cacheKey, pair);
        this.pair = pair;
        this.canvas.dataset.depthState = 'active';
        if (this.fallbackImg) this.fallbackImg.style.opacity = '0';
        this.startLoop();
      })
      .catch(() => {
        if (gen === this.gen) {
          this.canvas.dataset.depthState = 'fallback';
          if (this.fallbackImg) this.fallbackImg.style.opacity = '1';
        }
      });
  }

  startLoop() {
    if (!this.rafId) {
      this.lastFrame = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  tick(now) {
    this.rafId = 0;
    if (!this.container || !this.container.isConnected) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
    this.lastFrame = now;

    // Smooth blend between manual pointer control and gentle 32s auto orbit (returns after 1.3s idle)
    const manualActive = (now - this.lastPointer) < 1300;
    const blendSpeed = manualActive ? 4.5 : 1.4;
    this.manualMix += ((manualActive ? 1 : 0) - this.manualMix) * Math.min(1, dt * blendSpeed);

    const t = ((now - this.startTime) / 1000) * (Math.PI * 2 / 32);
    const autoX = Math.sin(t) * 0.42;
    const autoY = Math.cos(t * 1.3) * 0.28;

    const goalX = autoX * (1 - this.manualMix) + this.targetX * this.manualMix;
    const goalY = autoY * (1 - this.manualMix) + this.targetY * this.manualMix;

    const ease = 1 - Math.exp(-dt * 8.5);
    this.camX += (goalX - this.camX) * ease;
    this.camY += (goalY - this.camY) * ease;

    if (this.currentProfile && this.pair && this.gl) {
      this.drawGl();
    } else if (this.fallbackImg && !this.reduced.matches) {
      // Subtle 3D perspective tilt for flat images (like masked Slack screenshots)
      const rx = (this.camY * 5).toFixed(2);
      const ry = (-this.camX * 6).toFixed(2);
      this.fallbackImg.style.transform = `perspective(700px) rotateX(${rx}deg) rotateY(${ry}deg) scale(1.04)`;
    }

    this.rafId = requestAnimationFrame(this.tick);
  }

  drawGl() {
    const gl = this.gl;
    const rect = this.container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round(rect.width * dpr));
    const h = Math.max(2, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    gl.viewport(0, 0, w, h);
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.pair.color);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.pair.depth);

    const imgAspect = this.pair.width / Math.max(1, this.pair.height);
    const boxAspect = w / Math.max(1, h);
    let coverX = 1;
    let coverY = 1;
    if (boxAspect > imgAspect) coverY = imgAspect / boxAspect;
    else coverX = boxAspect / imgAspect;

    const zoom = this.currentProfile.zoom || 1.06;
    const spanX = coverX / zoom;
    const spanY = coverY / zoom;

    gl.uniform2f(this.locations.uCamera, this.camX, this.camY);
    gl.uniform2f(this.locations.uCover, coverX, coverY);
    gl.uniform1f(this.locations.uStrength, this.currentProfile.strength || 0.024);
    gl.uniform1f(this.locations.uAspect, boxAspect);
    gl.uniform2f(this.locations.uSpan, spanX, spanY);
    gl.uniform2f(this.locations.uCenter, 0.5, 0.5);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    this.canvas.dataset.cam = `${this.camX.toFixed(3)},${this.camY.toFixed(3)}`;
  }
}
