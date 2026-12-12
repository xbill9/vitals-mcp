// Drives the real server over stdio with the MCP client, using the fake source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const PORT = 7399;
const parse = (r) => JSON.parse(r.content[0].text);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('fake source end to end over MCP and the panel', async () => {
  const transport = new StdioClientTransport({ command: process.execPath, args: ['src/server.js'],
    env: { ...process.env, VITALS_SOURCE: 'fake', VITALS_PORT: String(PORT) }, stderr: 'ignore' });
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(transport);
  try {
    const tools = (await client.listTools()).tools.map((t) => t.name).sort();
    assert.deepEqual(tools, ['vitals_compare', 'vitals_forget', 'vitals_mark', 'vitals_now', 'vitals_start', 'vitals_stats', 'vitals_stop']);

    assert.equal(parse(await client.callTool({ name: 'vitals_now', arguments: {} })).running, false);
    assert.equal(parse(await client.callTool({ name: 'vitals_start', arguments: { minutes: 1, reason: 'test' } })).started, true);
    await client.callTool({ name: 'vitals_mark', arguments: { label: 'a' } });
    await wait(3000);
    const now = parse(await client.callTool({ name: 'vitals_now', arguments: {} }));
    assert.equal(now.source, 'fake');
    assert.ok(now.latest.pulse_bpm.value > 50);

    const st = parse(await client.callTool({ name: 'vitals_stats', arguments: { metric: 'pulse_bpm', since_mark: 'a', where: { op: '>=', value: 0 } } }));
    assert.ok(st.samples >= 4);
    assert.equal(st.count_where, st.samples);

    const bad = await client.callTool({ name: 'vitals_stats', arguments: { metric: 'pulse_bpm', since_mark: 'zzz' } });
    assert.equal(bad.isError, true);

    // panel: status line, Host check, token check
    const line = await (await fetch(`http://127.0.0.1:${PORT}/statusline`)).text();
    assert.match(line, /^♥ \d+ bpm/);
    assert.equal((await fetch(`http://127.0.0.1:${PORT}/stop`, { method: 'POST' })).status, 403);
    const page = await (await fetch(`http://127.0.0.1:${PORT}/`)).text();
    const token = page.match(/const TOKEN = '([0-9a-f]{32})'/)[1];
    assert.equal((await fetch(`http://127.0.0.1:${PORT}/stop`, { method: 'POST', headers: { 'x-vitals-token': token } })).status, 200);
    assert.equal(parse(await client.callTool({ name: 'vitals_now', arguments: {} })).running, false);

    await client.callTool({ name: 'vitals_forget', arguments: {} });
    assert.deepEqual(parse(await client.callTool({ name: 'vitals_now', arguments: {} })).latest, {});
  } finally { await client.close(); }
});
