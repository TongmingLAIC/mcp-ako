import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const serverPath = join(here, '..', 'src', 'index.mjs');

function start(entry = serverPath) {
  const child = spawn(process.execPath, [entry], { stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = createInterface({ input: child.stdout });
  const pending = [];
  const waiters = [];
  lines.on('line', (line) => {
    const payload = JSON.parse(line);
    const waiter = waiters.shift();
    if (waiter) waiter(payload);
    else pending.push(payload);
  });
  const next = () => (pending.length ? Promise.resolve(pending.shift()) : new Promise((resolve) => waiters.push(resolve)));
  const send = (message) => child.stdin.write((typeof message === 'string' ? message : JSON.stringify(message)) + '\n');
  return { child, send, next };
}

test('initialize answers without closing stdin', async () => {
  const { child, send, next } = start();
  try {
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    const response = await next();
    assert.equal(response.id, 1);
    assert.equal(response.result.serverInfo.name, 'mcp-ako');
    assert.equal(response.result.protocolVersion, '2024-11-05');
    assert.deepEqual(response.result.capabilities, { tools: {} });
  } finally {
    child.kill();
  }
});

test('tools/list carries an input schema for every tool', async () => {
  const { child, send, next } = start();
  try {
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const response = await next();
    assert.ok(response.result.tools.length >= 2);
    for (const tool of response.result.tools) {
      assert.equal(typeof tool.name, 'string');
      assert.equal(typeof tool.description, 'string');
      assert.equal(tool.inputSchema.type, 'object');
    }
  } finally {
    child.kill();
  }
});

test('unknown tool and unknown method are JSON-RPC errors, not silence', async () => {
  const { child, send, next } = start();
  try {
    send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'nope', arguments: {} } });
    const unknownTool = await next();
    assert.equal(unknownTool.error.code, -32602);

    send({ jsonrpc: '2.0', id: 4, method: 'resources/list' });
    const unknownMethod = await next();
    assert.equal(unknownMethod.error.code, -32601);
  } finally {
    child.kill();
  }
});

test('malformed input gets a parse error and the server keeps serving', async () => {
  const { child, send, next } = start();
  try {
    send('{not json');
    const parseError = await next();
    assert.equal(parseError.id, null);
    assert.equal(parseError.error.code, -32700);

    send({ jsonrpc: '2.0', id: 5, method: 'ping' });
    const pong = await next();
    assert.deepEqual(pong.result, {});
  } finally {
    child.kill();
  }
});

test('notifications produce no response line', async () => {
  const { child, send, next } = start();
  try {
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 9, method: 'ping' });
    const response = await next();
    assert.equal(response.id, 9);
  } finally {
    child.kill();
  }
});

test('tools/call returns text content for a known tool', async () => {
  const { child, send, next } = start();
  try {
    send({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'ako_bench_summary', arguments: { kernel: 'softmax' } } });
    const response = await next();
    assert.equal(response.result.content[0].type, 'text');
    assert.match(response.result.content[0].text, /softmax/);
  } finally {
    child.kill();
  }
});

test('starts when invoked through an npm bin symlink', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-ako-bin-'));
  const link = join(dir, 'mcp-ako');
  symlinkSync(serverPath, link);
  const { child, send, next } = start(link);
  try {
    send({ jsonrpc: '2.0', id: 7, method: 'initialize', params: {} });
    const response = await next();
    assert.equal(response.id, 7);
    assert.equal(response.result.serverInfo.name, 'mcp-ako');
  } finally {
    child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a notification that fails validation still produces no response line', async () => {
  const { child, send, next } = start();
  try {
    send({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'nope' } });
    send({ jsonrpc: '2.0', id: 8, method: 'ping' });
    const response = await next();
    assert.equal(response.id, 8);
    assert.deepEqual(response.result, {});
  } finally {
    child.kill();
  }
});

test('bad tool names and arguments are -32602 and the server keeps serving', async () => {
  const { child, send, next } = start();
  try {
    send({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: { toString: null }, arguments: {} } });
    assert.equal((await next()).error.code, -32602);

    send({ jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'ako_bench_summary', arguments: { kernel: { toString: null } } } });
    assert.equal((await next()).error.code, -32602);

    send({ jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'ako_bench_summary' } });
    assert.equal((await next()).error.code, -32602);

    send({ jsonrpc: '2.0', id: 13, method: 'ping' });
    const pong = await next();
    assert.equal(pong.id, 13);
    assert.deepEqual(pong.result, {});
  } finally {
    child.kill();
  }
});

test('batches get one array response, notifications are left out, empty batch is invalid', async () => {
  const { child, send, next } = start();
  try {
    send([
      { jsonrpc: '2.0', id: 20, method: 'ping' },
      { jsonrpc: '2.0', id: 21, method: 'ping' }
    ]);
    const batch = await next();
    assert.ok(Array.isArray(batch));
    assert.deepEqual(batch.map((response) => response.id), [20, 21]);

    send([
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 22, method: 'ping' }
    ]);
    const mixed = await next();
    assert.ok(Array.isArray(mixed));
    assert.deepEqual(mixed.map((response) => response.id), [22]);

    send([]);
    const empty = await next();
    assert.equal(Array.isArray(empty), false);
    assert.equal(empty.id, null);
    assert.equal(empty.error.code, -32600);

    send({ jsonrpc: '2.0', id: 23, method: 'ping' });
    assert.equal((await next()).id, 23);
  } finally {
    child.kill();
  }
});
