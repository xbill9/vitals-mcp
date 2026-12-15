// Live end-to-end check: an MCP client drives the real server on the real camera.
// The person presses Allow on the panel; this script never turns the camera on itself.
//   node scripts/live-check.mjs [seconds]
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const SECS = Number(process.argv[2] || 120);
const call = async (c, name, args = {}) => {
  const r = await c.callTool({ name, arguments: args });
  if (r.isError) throw new Error(`${name}: ${r.content[0].text}`);
  return JSON.parse(r.content[0].text);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ts = () => new Date().toISOString().slice(11, 19);

const client = new Client({ name: 'live-check', version: '0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ['src/server.js'], stderr: 'inherit' }));
console.log(ts(), 'vitals_start ->', JSON.stringify(await call(client, 'vitals_start', { minutes: 10, reason: 'live end-to-end check' })));
while (!(await call(client, 'vitals_now')).running) await wait(1000);
console.log(ts(), 'camera on (Allow pressed)');
await call(client, 'vitals_mark', { label: 'start' });
const t0 = Date.now();
while (Date.now() - t0 < SECS * 1000) {
  await wait(10000);
  const n = await call(client, 'vitals_now');
  const v = Object.fromEntries(Object.entries(n.latest).map(([k, s]) => [k, `${s.value}${s.confidence != null ? `@${s.confidence}` : ''}`]));
  console.log(ts(), 'now', n.readiness?.hint ?? '-', JSON.stringify(v), 'blinks60', n.blinks_last_60s, n.last_error ? `ERR ${JSON.stringify(n.last_error)}` : '');
}
for (const [m, c] of [['pulse_bpm', 40], ['breathing_bpm', 45], ['hrv_rmssd_ms', 50], ['hrv_sdnn_ms', 50], ['blinks', 0], ['talking', 0], ['smile', 0]]) {
  console.log('STATS', JSON.stringify(await call(client, 'vitals_stats', { metric: m, since_mark: 'start', min_confidence: c })));
}
console.log('STATS pulse>=70', JSON.stringify(await call(client, 'vitals_stats', { metric: 'pulse_bpm', since_mark: 'start', where: { op: '>=', value: 70 } })));
console.log(ts(), 'vitals_stop ->', (await call(client, 'vitals_stop')).running);
await client.close();
