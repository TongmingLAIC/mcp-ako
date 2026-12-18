import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const serverPath = join(here, '..', 'src', 'index.mjs');

function start() {
  const child = spawn(process.execPath, [serverPath], { stdio: ['pipe', 'pipe', 'pipe'] });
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
