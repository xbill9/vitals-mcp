// Feeds a Store from the SmartSpectra SDK (camera or video file), or from a
// synthetic generator for tests. Every reading carries the source it came from.

const EXPR = { 5: 'smile', 6: 'neutral', 8: 'surprise' }; // ExpressionType ids: happy, neutral, surprise
const tsMs = (ts) => (ts == null ? Date.now() : Number(ts) / 1000); // SDK timestamps are µs since epoch

export class VitalsSource {
  constructor(store, { kind = 'camera', apiKey, camera, file, log = () => {} } = {}) {
    Object.assign(this, { store, kind, apiKey, camera, file, log });
    this.sdk = null;
    this.running = false;
    this.startedAt = null;
    this.stopAt = null;
    this.readiness = null;     // { code, hint, at }
    this.lastError = null;
    this.lastTs = {};          // per metric, newest timestamp already stored
    this.wasBlinking = false;
    this.timer = null;
  }

  status() {
    return {
      source: this.kind,
      camera_on: this.running && this.kind === 'camera',
      running: this.running,
      started_at: this.startedAt && new Date(this.startedAt).toISOString(),
      auto_stop_at: this.stopAt && new Date(this.stopAt).toISOString(),
      readiness: this.readiness,
      last_error: this.lastError,
    };
  }

  async start(minutes) {
    if (this.running) return;
    if (this.stopping) await this.stopping;
    // A new session starts clean: no error, hint or dedup state left over from the last one.
    Object.assign(this, { lastError: null, readiness: null, lastTs: {}, wasBlinking: false });
    this.startedAt = Date.now();
    this.stopAt = this.startedAt + minutes * 60000;
    this.timer = setTimeout(() => this.stop().catch(() => {}), minutes * 60000);
    this.running = true;
    if (this.kind === 'fake') return this.startFake();
    const S = await import('@smartspectra/node-sdk');
    this.S = S;
    this.sdk = new S.SmartSpectraSDK({
      apiKey: this.apiKey,
      requestedMetrics: [...S.breathingMetrics, ...S.cardioMetrics, ...S.faceMetrics],
      enableTelemetry: false,
      logLevel: S.SmartSpectraLogLevel.kError,
    });
    this.sdk.on('metrics', (buf) => this.onMetrics(S.decodeMetrics(buf)));
    this.sdk.on('validationStatus', (code, _ts, hint) => { this.readiness = { code, ok: code === 0, hint, at: new Date().toISOString() }; });
    this.sdk.on('error', (code, message, retryable) => { if (!this.running) return; this.lastError = { code, message, retryable, at: new Date().toISOString() }; this.log(`sdk error ${code} ${message}`); });
    if (this.kind === 'file') this.sdk.useFile(this.file, { interframeDelayMs: 33 });
    else this.sdk.useCamera(this.camera ? S.CameraSelection.byId(this.camera) : S.CameraSelection.default);
    this.sdk.start();
    this.log(`${this.kind} on`);
  }

  // One teardown at a time: a second caller waits for the first instead of racing it.
  stop() {
    clearTimeout(this.timer); clearInterval(this.fakeTimer);
    this.running = false;
    this.stopAt = null;
    const s = this.sdk; this.sdk = null;
    if (s) this.stopping = (async () => {
      try { await s.stopAsync(); } finally { await s.destroy(); this.log(`${this.kind} off`); }
    })().finally(() => { this.stopping = null; });
    return this.stopping ?? Promise.resolve();
  }

  // Store only samples newer than the last one kept for that metric.
  put(metric, t, v, confidence, stable) {
    if (v == null || !Number.isFinite(v)) return;
    if (this.lastTs[metric] != null && t <= this.lastTs[metric]) return;
    this.lastTs[metric] = t;
    this.store.add(metric, { t, v, confidence, stable });
  }

  onMetrics(m) {
    if (Buffer.isBuffer(m)) return; // decoder not registered
    for (const p of m.cardio?.pulseRate ?? []) this.put('pulse_bpm', tsMs(p.timestamp), p.value, p.confidence, p.stable);
    for (const h of m.cardio?.hrv ?? []) {
      const t = tsMs(h.timestamp);
      if (!h.confidence) continue; // confidence is 0 until the 60 s window fills
      this.put('hrv_rmssd_ms', t, h.rmssd, h.confidence, h.stable);
      this.put('hrv_sdnn_ms', t, h.sdnn, h.confidence, h.stable);
      this.put('hrv_mean_nn_ms', t, h.meanNn, h.confidence, h.stable);
    }
    for (const b of m.breathing?.rate ?? []) if (b.confidence) this.put('breathing_bpm', tsMs(b.timestamp), b.value, b.confidence, b.stable);
    for (const b of m.face?.blinking ?? []) {
      if (b.detected && !this.wasBlinking) this.put('blinks', tsMs(b.timestamp), 1);
      this.wasBlinking = !!b.detected;
    }
    for (const k of m.face?.talking ?? []) this.put('talking', tsMs(k.timestamp), k.detected ? 1 : 0);
    for (const e of m.face?.expression ?? []) {
      for (const s of e.scores ?? []) if (EXPR[s.type]) this.put(EXPR[s.type], tsMs(e.timestamp), s.confidence);
    }
  }

  // Synthetic signals for tests and the no-camera demo mode. Labelled source "fake".
  startFake() {
    const t0 = Date.now();
    this.readiness = { code: 0, ok: true, hint: 'fake source', at: new Date().toISOString() };
    let blinkAt = t0 + 3000;
    this.fakeTimer = setInterval(() => {
      const t = Date.now(), m = (t - t0) / 60000;
      this.put('pulse_bpm', t, 70 + 8 * Math.sin(m * 2) + m * 2, 80, true);
      this.put('breathing_bpm', t, 14 - Math.min(m, 4), 70, true);
      if (t - t0 > 60000) {
        this.put('hrv_rmssd_ms', t, 40 + 5 * Math.sin(m), 60, true);
        this.put('hrv_sdnn_ms', t, 50 + 5 * Math.cos(m), 60, true);
        this.put('hrv_mean_nn_ms', t, 60000 / (70 + 8 * Math.sin(m * 2)), 60, true);
      }
      if (t >= blinkAt) { this.put('blinks', t, 1); blinkAt = t + 2500 + 2000 * Math.random(); }
      this.put('talking', t, Math.sin(m * 6) > 0.6 ? 1 : 0);
      this.put('smile', t, 50 + 50 * Math.sin(m * 3));
      this.put('neutral', t, 50 - 50 * Math.sin(m * 3));
      this.put('surprise', t, 5);
    }, 500);
  }
}
