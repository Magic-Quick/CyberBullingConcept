// Injected into every frame before page scripts (Playwright addInitScript).
// Collects engine-agnostic metrics into window.__perf. Writes nothing to the page.
// Keep allocation-free on hot paths: the harness must not create the garbage it measures.
(function instrument(cfg) {
  if (window.__perf) return;
  const now = () => performance.now();
  const P = (window.__perf = {
    cfg, step: 'load', steps: [], // [{name, t}]
    vsync: [],                     // [ts, jsMs, step] one per vsync with any rAF callback
    raf: { calls: 0 },
    gl: { contexts: 0, programs: 0, shaders: 0, linkMs: 0, compileMs: 0, syncMs: 0, texUploads: 0, texUploadMs: 0, texSubMs: 0, buffers: 0, liveTexBytes: 0, peakTexBytes: 0, deletes: 0, toDataURL: 0, toDataURLMs: 0 },
    glEvents: [],                  // [t, kind, ms, bytes, step]  (link / texUpload > 2 ms / toDataURL)
    longTasks: [], loaf: [],       // PerformanceObserver entries (main frame only)
    paints: {}, media: { created: 0, waiting: 0, stalled: 0 },
    marks: {},                     // custom timestamps set by scenarios
  });
  const markStep = (name) => { P.step = name; P.steps.push([name, now()]); };
  P.setStep = markStep;

  // ---------- rAF: one entry per vsync (sum of all callbacks in it) ----------
  const raf = window.requestAnimationFrame.bind(window);
  let lastTs = -1;
  window.requestAnimationFrame = (cb) => raf((ts) => {
    const t0 = now();
    try { cb(ts); } finally {
      const js = now() - t0;
      P.raf.calls++;
      const v = P.vsync;
      if (ts === lastTs && v.length) v[v.length - 1][1] += js;
      else { v.push([ts, js, P.step]); lastTs = ts; }
    }
  });
  // Heartbeat through the wrapper: every vsync is sampled even when the page itself is idle.
  const hb = () => window.requestAnimationFrame(hb);
  if (cfg.heartbeat !== false) hb();

  // ---------- WebGL ----------
  const texBytes = (w, h, fmt) => (w > 0 && h > 0 ? w * h * (fmt === 0x1909 /* LUMINANCE */ || fmt === 0x1903 /* RED */ ? 1 : 4) : 0);
  const srcSize = (s) => s ? [s.naturalWidth || s.videoWidth || s.displayWidth || s.width || 0, s.naturalHeight || s.videoHeight || s.displayHeight || s.height || 0] : [0, 0];
  for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!C) continue;
    const Pr = C.prototype;
    if (cfg.cold) {
      const salt = 'main_perf' + crypto.getRandomValues(new Uint32Array(1))[0];
      const ss = Pr.shaderSource;
      Pr.shaderSource = function (sh, src) {
        const re = /\bvoid\s+main\s*\(\s*(void)?\s*\)/;
        if (!re.test(src)) return ss.call(this, sh, src);
        return ss.call(this, sh, `${src.replace(re, `void ${salt}()`)}\nvoid main() { ${salt}(); }\n`);
      };
    }
    const timed = (name, after) => {
      const o = Pr[name]; if (!o) return;
      // apply(arguments): WebGL picks the overload by argument count, never pad with undefined.
      Pr[name] = function () {
        const t0 = now(); const r = o.apply(this, arguments); after.call(this, now() - t0, arguments, r); return r;
      };
    };
    timed('linkProgram', function (ms) { P.gl.programs++; P.gl.linkMs += ms; P.glEvents.push([now(), 'link', +ms.toFixed(2), 0, P.step]); });
    timed('compileShader', function (ms) { P.gl.shaders++; P.gl.compileMs += ms; });
    for (const n of ['getProgramParameter', 'getShaderParameter', 'getUniformLocation', 'getAttribLocation']) timed(n, function (ms) { P.gl.syncMs += ms; });
    timed('createBuffer', function () { P.gl.buffers++; });
    // Texture memory: remember the texture bound to TEXTURE_2D on the active unit.
    const ab = Pr.activeTexture, bt = Pr.bindTexture, dt = Pr.deleteTexture;
    Pr.activeTexture = function (u) { this.__unit = u; return ab.call(this, u); };
    Pr.bindTexture = function (target, tex) { if (target === 0x0de1) { (this.__bound ||= {})[this.__unit || 0x84c0] = tex; } return bt.call(this, target, tex); };
    Pr.deleteTexture = function (tex) { if (tex && tex.__bytes) { P.gl.liveTexBytes -= tex.__bytes; tex.__bytes = 0; } P.gl.deletes++; return dt.call(this, tex); };
    const account = (ctx, bytes) => {
      const tex = ctx.__bound && ctx.__bound[ctx.__unit || 0x84c0];
      if (!tex) return;
      P.gl.liveTexBytes += bytes - (tex.__bytes || 0); tex.__bytes = bytes;
      if (P.gl.liveTexBytes > P.gl.peakTexBytes) P.gl.peakTexBytes = P.gl.liveTexBytes;
    };
    timed('texImage2D', function (ms, a) {
      P.gl.texUploads++; P.gl.texUploadMs += ms;
      let bytes = 0;
      if (a[1] === 0) {
        if (a.length >= 9) bytes = texBytes(a[3], a[4], a[6]);
        else { const [w, h] = srcSize(a[5]); bytes = texBytes(w, h, a[3]); }
        account(this, bytes);
      }
      if (ms > 2) P.glEvents.push([now(), 'texUpload', +ms.toFixed(2), bytes, P.step]);
    });
    timed('texStorage2D', function (ms, a) { P.gl.texUploads++; P.gl.texUploadMs += ms; account(this, texBytes(a[3], a[4], 0) * (a[1] > 1 ? 1.33 : 1)); });
    timed('texSubImage2D', function (ms) { P.gl.texSubMs += ms; });
  }
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, opts) {
    const had = this.__ctxType;
    const ctx = gc.call(this, type, opts);
    if (ctx && !had && /webgl/.test(type)) { P.gl.contexts++; this.__ctxType = type; }
    return ctx;
  };
  const tdu = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function (a, b) {
    const t0 = now(); const r = tdu.call(this, a, b); const ms = now() - t0;
    P.gl.toDataURL++; P.gl.toDataURLMs += ms; P.glEvents.push([now(), 'toDataURL', +ms.toFixed(2), this.width * this.height * 4, P.step]);
    return r;
  };

  // ---------- Media ----------
  const A = window.Audio;
  if (A) {
    window.Audio = function (src) { P.media.created++; const a = new A(src); a.addEventListener('waiting', () => P.media.waiting++); a.addEventListener('stalled', () => P.media.stalled++); return a; };
    window.Audio.prototype = A.prototype;
  }

  // ---------- Long tasks / LoAF / paint (top-level document of this frame) ----------
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) P.longTasks.push([e.startTime, +e.duration.toFixed(1), P.step]); }).observe({ type: 'longtask', buffered: true });
  } catch {}
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        if (e.duration < 50) continue;
        const scripts = (e.scripts || []).map((s) => [+(s.duration).toFixed(1), (s.invoker || '').slice(0, 80), (s.sourceFunctionName || '').slice(0, 60), (s.sourceURL || '').split('/').pop().slice(0, 40) + ':' + (s.sourceCharPosition ?? '')]).sort((x, y) => y[0] - x[0]).slice(0, 3);
        P.loaf.push([e.startTime, +e.duration.toFixed(1), +(e.blockingDuration || 0).toFixed(1), +(e.renderStart ? e.startTime + e.duration - e.renderStart : 0).toFixed(1), P.step, scripts]);
      }
    }).observe({ type: 'long-animation-frame', buffered: true });
  } catch {}
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) P.paints[e.name] = +e.startTime.toFixed(1); }).observe({ type: 'paint', buffered: true });
  } catch {}
})(__PERF_CFG__);
