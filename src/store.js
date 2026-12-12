// In-memory sample store and the arithmetic the tools return.
// Every count, mean, slope and comparison an agent quotes is computed here,
// never by the model. Nothing is written to disk.

export const METRICS = {
  pulse_bpm:      { unit: 'beats/min', kind: 'value' },
  breathing_bpm:  { unit: 'breaths/min', kind: 'value' },
  hrv_rmssd_ms:   { unit: 'ms', kind: 'value' },
  hrv_sdnn_ms:    { unit: 'ms', kind: 'value' },
  hrv_mean_nn_ms: { unit: 'ms', kind: 'value' },
  blinks:         { unit: 'blinks', kind: 'event' },
  talking:        { unit: 'fraction of samples', kind: 'flag' },
  smile:          { unit: 'confidence 0-100', kind: 'value' },
  surprise:       { unit: 'confidence 0-100', kind: 'value' },
  neutral:        { unit: 'confidence 0-100', kind: 'value' },
};

const OPS = {
  '>': (a, b) => a > b, '>=': (a, b) => a >= b,
  '<': (a, b) => a < b, '<=': (a, b) => a <= b,
  '==': (a, b) => a === b, '!=': (a, b) => a !== b,
};
export const OP_NAMES = Object.keys(OPS);

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

export class Store {
  constructor({ maxAgeMs = 60 * 60 * 1000, now = () => Date.now() } = {}) {
    this.maxAgeMs = maxAgeMs;
    this.now = now;
    this.clear();
  }

  clear() {
    this.series = Object.fromEntries(Object.keys(METRICS).map((k) => [k, []]));
    this.marks = [];
    this.latest = {};
  }

  // sample: { t (ms epoch), v (number), confidence?, stable? }
  add(metric, sample) {
    const s = this.series[metric];
    if (!s) throw new Error(`unknown metric ${metric}`);
    s.push(sample);
    this.latest[metric] = sample;
    const cutoff = this.now() - this.maxAgeMs;
    while (s.length && s[0].t < cutoff) s.shift();
  }

  mark(label) {
    const m = { label, t: this.now() };
    this.marks = this.marks.filter((x) => x.label !== label);
    this.marks.push(m);
    return m;
  }

  findMark(label) {
    const m = this.marks.find((x) => x.label === label);
    if (!m) throw new Error(`no mark named "${label}"; marks: ${this.marks.map((x) => x.label).join(', ') || 'none'}`);
    return m;
  }

  // Resolve a window to [from, to] in ms. since_mark wins over window_s.
  range({ window_s, since_mark, until_mark } = {}) {
    const to = until_mark ? this.findMark(until_mark).t : this.now();
    const from = since_mark ? this.findMark(since_mark).t : to - (window_s ?? 60) * 1000;
    return { from, to };
  }

  stats(metric, opts = {}) {
    const def = METRICS[metric];
    if (!def) throw new Error(`unknown metric ${metric}; one of ${Object.keys(METRICS).join(', ')}`);
    const { from, to } = this.range(opts);
    const minConf = opts.min_confidence ?? 0;
    const rows = this.series[metric].filter(
      (s) => s.t >= from && s.t <= to && (s.confidence == null || s.confidence >= minConf));
    const span_s = (to - from) / 1000;
    const out = {
      metric, unit: def.unit,
      window: { from: new Date(from).toISOString(), to: new Date(to).toISOString(), seconds: round(span_s, 1) },
      filter: { min_confidence: minConf, where: opts.where ?? null },
      samples: rows.length,
    };
    if (def.kind === 'event') {
      out.count = rows.length;
      out.per_minute = span_s > 0 ? round(rows.length / (span_s / 60)) : null;
      return out;
    }
    if (def.kind === 'flag') {
      const on = rows.filter((s) => s.v).length;
      out.fraction = rows.length ? round(on / rows.length, 3) : null;
      return out;
    }
    if (!rows.length) return out;
    const vs = rows.map((s) => s.v);
    const mean = vs.reduce((a, b) => a + b, 0) / vs.length;
    Object.assign(out, {
      mean: round(mean), min: round(Math.min(...vs)), max: round(Math.max(...vs)),
      first: round(vs[0]), last: round(vs.at(-1)),
      slope_per_min: round(slopePerMin(rows)),
    });
    if (opts.where) {
      const f = OPS[opts.where.op];
      if (!f) throw new Error(`where.op must be one of ${OP_NAMES.join(' ')}`);
      out.count_where = rows.filter((s) => f(s.v, opts.where.value)).length;
    }
    return out;
  }

  // Two windows of one metric, and the difference b - a, all computed here.
  compare(metric, a, b) {
    const sa = this.stats(metric, a);
    const sb = this.stats(metric, b);
    const diff = {};
    for (const k of ['mean', 'min', 'max', 'per_minute', 'fraction']) {
      if (sa[k] != null && sb[k] != null) diff[k] = round(sb[k] - sa[k]);
    }
    return { metric, a: sa, b: sb, b_minus_a: diff };
  }
}

// Least-squares slope of value over time, in units per minute.
export function slopePerMin(rows) {
  if (rows.length < 2) return null;
  const t0 = rows[0].t;
  const xs = rows.map((r) => (r.t - t0) / 60000), ys = rows.map((r) => r.v);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, den = 0;
  for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  return den ? num / den : null;
}
