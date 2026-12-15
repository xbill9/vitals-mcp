#!/usr/bin/env node
// Vitals MCP server: live pulse, breathing, HRV, blinks and expressions from the
// Presage SmartSpectra SDK, as MCP tools for Claude Code and other agents.
//
//   node src/server.js                 stdio MCP server, live camera
//   VITALS_SOURCE=fake node src/server.js     synthetic signals, no camera, no key
//   VITALS_FILE=me.mp4 node src/server.js     a recorded video instead of the camera
//
// The camera turns on only after the person at the keyboard agrees: through the
// MCP client's own consent prompt (elicitation), or the Allow button on the local
// panel at http://127.0.0.1:7342/. Readings live in memory, for one hour at most.

import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { Store, METRICS, OP_NAMES } from './store.js';
import { VitalsSource } from './source.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(join(ROOT, '.env'))) process.loadEnvFile(join(ROOT, '.env'));

const PORT = Number(process.env.VITALS_PORT || 7342);
const MAX_MINUTES = 60;
const KIND = process.env.VITALS_SOURCE === 'fake' ? 'fake' : process.env.VITALS_FILE ? 'file' : 'camera';
const log = (m) => process.stderr.write(`[vitals] ${m}\n`);
if (KIND !== 'fake' && !process.env.SMARTSPECTRA_API_KEY) log('SMARTSPECTRA_API_KEY is not set; vitals_start will fail. Use VITALS_SOURCE=fake to try it without a key.');

const store = new Store();
const source = new VitalsSource(store, {
  kind: KIND, apiKey: process.env.SMARTSPECTRA_API_KEY, camera: process.env.CAMERA, file: process.env.VITALS_FILE, log,
});
const PANEL = `http://127.0.0.1:${PORT}/`;
let pendingMinutes = null; // a start the agent asked for, waiting for the panel's Allow button

const json = (o) => ({ content: [{ type: 'text', text: JSON.stringify(o, null, 2) }] });
const fail = (msg) => ({ isError: true, content: [{ type: 'text', text: msg }] });
const age = (s) => (s ? Math.round((Date.now() - s.t) / 100) / 10 : null);

function now() {
  const out = { ...source.status(), panel: PANEL, latest: {} };
  for (const k of Object.keys(METRICS)) {
    const s = store.latest[k];
    if (!s || METRICS[k].kind === 'event') continue;
    out.latest[k] = { value: Math.round(s.v * 10) / 10, unit: METRICS[k].unit, age_s: age(s),
      ...(s.confidence != null && { confidence: Math.round(s.confidence) }), ...(s.stable != null && { stable: s.stable }) };
  }
  out.blinks_last_60s = store.stats('blinks', { window_s: 60 }).count;
  if (!source.running && !Object.keys(out.latest).length) out.note = 'No readings. Call vitals_start; the person must agree before the camera turns on.';
  return out;
}

// ---- MCP tools ----------------------------------------------------------

const server = new McpServer({ name: 'vitals', version: '0.1.0' }, {
  instructions: 'Live pulse, breathing rate, HRV, blinks and expressions of the person at the keyboard, read from their webcam by the Presage SmartSpectra SDK, with their consent. Quote numbers from tool results; never compute a mean, count or trend yourself: call vitals_stats or vitals_compare. These are wellness readings for everyday use, not medical measurements: never diagnose or give medical advice.',
});
const metricEnum = z.enum(Object.keys(METRICS));
const windowShape = {
  window_s: z.number().positive().max(3600).optional().describe('Seconds back from the end of the window. Default 60.'),
  since_mark: z.string().optional().describe('Start the window at this mark instead of window_s.'),
  until_mark: z.string().optional().describe('End the window at this mark instead of now.'),
};

server.registerTool('vitals_start', {
  title: 'Turn on the camera and start measuring',
  description: 'Ask the person for consent, then turn on their webcam and start reading vitals. The camera turns off by itself after `minutes`. Pulse needs about 12 s of stillness, breathing rate 30 s, HRV 60 s.',
  inputSchema: { minutes: z.number().int().min(1).max(MAX_MINUTES).default(10).describe('Auto-stop after this many minutes (max 60).'), reason: z.string().max(200).describe('Shown to the person in the consent prompt: why you want to measure.') },
}, async ({ minutes, reason }) => {
  if (source.running) return json({ already_running: true, ...source.status() });
  if (KIND === 'fake') { await source.start(minutes); return json({ started: true, ...source.status() }); }
  if (server.server.getClientCapabilities()?.elicitation) {
    const r = await server.server.elicitInput({
      message: `Turn on your webcam to read pulse, breathing, HRV, blinks and expressions for up to ${minutes} min?\nWhy: ${reason}\nFrames stay on this machine and are not saved; readings are kept in memory only. Stop any time at ${PANEL}`,
      requestedSchema: { type: 'object', properties: { allow: { type: 'boolean', title: 'Turn on the camera', default: false } }, required: ['allow'] },
    });
    if (r.action !== 'accept' || r.content?.allow !== true) return json({ started: false, consent: r.action === 'accept' ? 'declined' : r.action });
    try { await source.start(minutes); } catch (e) { return fail(`start failed: ${e.message}`); }
    return json({ started: true, consent: 'given in client', ...source.status() });
  }
  pendingMinutes = minutes;
  return json({ started: false, consent: 'needed', ask_the_person: `Open ${PANEL} and press Allow to turn on the camera for ${minutes} min. Then call vitals_now.` });
});

server.registerTool('vitals_stop', {
  title: 'Turn off the camera',
  description: 'Turn off the camera now. Readings already taken stay in memory until vitals_forget or the server exits.',
  inputSchema: {},
}, async () => { await source.stop(); return json({ stopped: true, ...source.status() }); });

server.registerTool('vitals_forget', {
  title: 'Delete all readings',
  description: 'Delete every reading and mark held in memory.',
  inputSchema: {},
}, async () => { store.clear(); return json({ forgotten: true }); });

server.registerTool('vitals_now', {
  title: 'Latest readings',
  description: 'Latest value of each signal with its age in seconds and the SDK confidence (0-100), whether the camera is on, and the SDK positioning hint (e.g. "Move up") when the person is not in frame.',
  inputSchema: {},
  annotations: { readOnlyHint: true },
}, async () => json(now()));

server.registerTool('vitals_stats', {
  title: 'Statistics over a window',
  description: 'Exact statistics for one signal over a time window, computed by the server: samples, mean, min, max, first, last, least-squares slope per minute, and with `where` the exact count of samples matching it. blinks returns count and per_minute; talking returns the fraction of samples talking. Quote these numbers; do not recompute them. The result echoes the filter that was applied: check it matches the question.',
  inputSchema: {
    metric: metricEnum, ...windowShape,
    min_confidence: z.number().min(0).max(100).optional().describe('Drop samples below this SDK confidence. Presage marks pulse stable at 40, breathing at 45, HRV at 50.'),
    where: z.object({ op: z.enum(OP_NAMES), value: z.number() }).optional().describe('Count samples where value <op> value, e.g. {"op": ">=", "value": 100}.'),
  },
  annotations: { readOnlyHint: true },
}, async ({ metric, ...opts }) => { try { return json(store.stats(metric, opts)); } catch (e) { return fail(e.message); } });

server.registerTool('vitals_mark', {
  title: 'Mark a moment',
  description: 'Put a named mark at the current time ("start review", "after break") so later stats and comparisons can use it as a window edge. Reusing a label moves it.',
  inputSchema: { label: z.string().min(1).max(60) },
}, async ({ label }) => json({ marked: store.mark(label), marks: store.marks }));

server.registerTool('vitals_compare', {
  title: 'Compare two windows',
  description: 'Statistics for one signal over two windows, and b minus a for mean, min, max, per_minute and fraction, computed by the server. Each window takes window_s / since_mark / until_mark. Typical: a = {until_mark: "start"} with window_s 120, b = {since_mark: "start"}.',
  inputSchema: {
    metric: metricEnum, min_confidence: z.number().min(0).max(100).optional(),
    a: z.object(windowShape), b: z.object(windowShape),
  },
  annotations: { readOnlyHint: true },
}, async ({ metric, min_confidence, a, b }) => {
  try { return json(store.compare(metric, { ...a, min_confidence }, { ...b, min_confidence })); } catch (e) { return fail(e.message); }
});

// ---- Local panel and status line -----------------------------------------
// 127.0.0.1 only. The Host check blocks DNS rebinding; the token, which only the
// panel page itself can read, blocks other web pages from turning the camera on.

const TOKEN = randomBytes(16).toString('hex');
const PAGE = readFileSync(join(ROOT, 'src', 'panel.html'), 'utf8').replace('__TOKEN__', TOKEN);

// The status line shows a value only once the SDK is confident in it, at Presage's stable thresholds.
const STABLE = { pulse_bpm: 40, breathing_bpm: 45, hrv_rmssd_ms: 50 };
const confident = (metric) => {
  const s = store.series[metric];
  for (let i = s.length - 1; i >= 0; i--) if ((s[i].confidence ?? 0) >= STABLE[metric]) return s[i];
  return null;
};

function statusLine() {
  const L = Object.fromEntries(Object.keys(STABLE).map((m) => [m, confident(m)])), f = (s, d = 0) => (s ? s.v.toFixed(d) : '–');
  const cam = source.running ? (source.readiness && !source.readiness.ok ? `cam: ${source.readiness.hint}` : 'cam on') : 'cam off';
  if (!source.running && !L.pulse_bpm && !L.breathing_bpm) return 'vitals: off';
  return `♥ ${f(L.pulse_bpm)} bpm · breath ${f(L.breathing_bpm)}/min · HRV ${f(L.hrv_rmssd_ms)} ms · ${cam}`;
}

const http_ = http.createServer(async (req, res) => {
  const host = req.headers.host || '';
  if (host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) { res.writeHead(403).end(); return; }
  const url = new URL(req.url, PANEL);
  const send = (code, body, type = 'application/json') => res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }).end(typeof body === 'string' ? body : JSON.stringify(body));
  if (req.method === 'GET' && url.pathname === '/') return send(200, PAGE, 'text/html; charset=utf-8');
  if (req.method === 'GET' && url.pathname === '/statusline') return send(200, statusLine(), 'text/plain; charset=utf-8');
  if (req.method === 'GET' && url.pathname === '/now') return send(200, { ...now(), pending_minutes: pendingMinutes });
  if (req.method !== 'POST' || req.headers['x-vitals-token'] !== TOKEN) return send(403, { error: 'forbidden' });
  try {
    if (url.pathname === '/allow') { await source.start(pendingMinutes ?? Number(url.searchParams.get('minutes') || 10)); pendingMinutes = null; }
    else if (url.pathname === '/stop') { pendingMinutes = null; await source.stop(); }
    else if (url.pathname === '/forget') store.clear();
    else return send(404, { error: 'not found' });
    send(200, now());
  } catch (e) { send(500, { error: e.message }); }
});
http_.on('error', (e) => log(`panel not started: ${e.message} (another vitals server may own port ${PORT})`));
http_.listen(PORT, '127.0.0.1', () => log(`panel ${PANEL} (source: ${KIND})`));

let exiting = null;
const shutdown = () => (exiting ??= source.stop().catch(() => {}).then(() => process.exit(0)));
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
process.stdin.on('close', shutdown);

await server.connect(new StdioServerTransport());
