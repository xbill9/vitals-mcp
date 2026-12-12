import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store, slopePerMin } from '../src/store.js';

const at = (s) => 1_000_000 + s * 1000;
function filled() {
  let clock = at(0);
  const st = new Store({ now: () => clock });
  // the eleven ids from the counting test, as pulse values one second apart
  [0, 2, 3, 20, 21, 22, 23, 10, 11, 12, 13].forEach((v, i) => st.add('pulse_bpm', { t: at(i), v, confidence: i < 2 ? 30 : 80 }));
  clock = at(10);
  return { st, set: (s) => (clock = at(s)) };
}

test('count_where is exact and echoes its filter', () => {
  const { st } = filled();
  const r = st.stats('pulse_bpm', { window_s: 60, where: { op: '>=', value: 10 } });
  assert.equal(r.samples, 11);
  assert.equal(r.count_where, 8);
  assert.deepEqual(r.filter.where, { op: '>=', value: 10 });
  assert.equal(st.stats('pulse_bpm', { window_s: 60, where: { op: '>', value: 10 } }).count_where, 7);
});

test('mean, min, max, first, last', () => {
  const { st } = filled();
  const r = st.stats('pulse_bpm', { window_s: 60 });
  assert.equal(r.mean, 12.45);
  assert.deepEqual([r.min, r.max, r.first, r.last], [0, 23, 0, 13]);
});

test('min_confidence drops low-confidence samples', () => {
  const { st } = filled();
  assert.equal(st.stats('pulse_bpm', { window_s: 60, min_confidence: 40 }).samples, 9);
});

test('window_s limits the range', () => {
  const { st } = filled();
  assert.equal(st.stats('pulse_bpm', { window_s: 3 }).samples, 4); // t = 7..10
});

test('marks bound windows and compare subtracts in code', () => {
  const { st, set } = filled();
  set(5); st.mark('start');
  set(10);
  const c = st.compare('pulse_bpm', { window_s: 5, until_mark: 'start' }, { since_mark: 'start' });
  assert.equal(c.a.samples, 6);   // t = 0..5
  assert.equal(c.b.samples, 6);   // t = 5..10
  assert.equal(c.b_minus_a.mean, Math.round((c.b.mean - c.a.mean) * 100) / 100);
  assert.throws(() => st.stats('pulse_bpm', { since_mark: 'nope' }), /no mark named "nope"/);
});

test('blinks report count and rate per minute', () => {
  let clock = at(0);
  const st = new Store({ now: () => clock });
  for (let i = 0; i < 15; i++) st.add('blinks', { t: at(i * 2), v: 1 });
  clock = at(30);
  const r = st.stats('blinks', { window_s: 30 });
  assert.equal(r.count, 15);
  assert.equal(r.per_minute, 30);
});

test('talking reports a fraction', () => {
  let clock = at(0);
  const st = new Store({ now: () => clock });
  [1, 0, 0, 1].forEach((v, i) => st.add('talking', { t: at(i), v }));
  clock = at(4);
  assert.equal(st.stats('talking', { window_s: 10 }).fraction, 0.5);
});

test('slope is per minute', () => {
  assert.equal(slopePerMin([{ t: 0, v: 60 }, { t: 60000, v: 66 }, { t: 120000, v: 72 }]), 6);
  assert.equal(slopePerMin([{ t: 0, v: 1 }]), null);
});

test('old samples age out and clear forgets everything', () => {
  let clock = at(0);
  const st = new Store({ now: () => clock, maxAgeMs: 10_000 });
  st.add('pulse_bpm', { t: at(0), v: 70 });
  clock = at(20); st.add('pulse_bpm', { t: at(20), v: 71 });
  assert.equal(st.series.pulse_bpm.length, 1);
  st.mark('x'); st.clear();
  assert.equal(st.series.pulse_bpm.length, 0);
  assert.equal(st.marks.length, 0);
});

test('unknown metric and bad op are refused', () => {
  const { st } = filled();
  assert.throws(() => st.stats('blood_pressure', {}), /unknown metric/);
  assert.throws(() => st.stats('pulse_bpm', { where: { op: '=>', value: 1 } }), /where.op/);
});
