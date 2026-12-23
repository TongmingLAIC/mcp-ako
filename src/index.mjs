#!/usr/bin/env node
// mcp-ako - MCP server exposing the AKO benchmark evaluator as tools.
//
// Speaks newline-delimited JSON-RPC 2.0 on stdio, as MCP requires: every
// request gets a response line immediately, without waiting for stdin to close.
import { createInterface } from 'node:readline';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SERVER_INFO = { name: 'mcp-ako', version: '0.1.0' };
export const PROTOCOL_VERSION = '2024-11-05';

export const tools = [
  {
    name: 'ako_bench_summary',
    description: 'Summarize the latest AKO benchmark output for a kernel.',
    inputSchema: {
      type: 'object',
      properties: {
        kernel: { type: 'string', description: 'Kernel name, e.g. "softmax".' }
      },
      required: ['kernel']
    }
  },
  {
    name: 'ako_eval',
    description: 'Run the AKO KernelBench evaluator on a solution against a reference.',
    inputSchema: {
      type: 'object',
      properties: {
        solution: { type: 'string', description: 'Path to the candidate solution file.' },
        reference: { type: 'string', description: 'Path to the reference implementation.' }
      },
      required: ['solution']
    }
  }
];

/** Argument rules mirroring each tool's advertised inputSchema. */
const TOOL_ARGUMENTS = {
  ako_bench_summary: { required: ['kernel'], strings: ['kernel'] },
  ako_eval: { required: ['solution'], strings: ['solution', 'reference'] }
};

function error(id, code, message) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

/** Renders any decoded JSON value for an error message without invoking user toString. */
function show(value) {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return '<unprintable>';
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateArguments(name, args) {
  if (args !== undefined && !isPlainObject(args)) {
    return `Arguments for ${name} must be an object`;
  }
  const spec = TOOL_ARGUMENTS[name];
  for (const field of spec.required) {
    if (typeof args?.[field] !== 'string' || args[field].length === 0) {
      return `Missing required string argument "${field}" for ${name}`;
    }
  }
  for (const field of spec.strings) {
    if (args?.[field] !== undefined && typeof args[field] !== 'string') {
      return `Argument "${field}" for ${name} must be a string`;
    }
  }
  return null;
}

function respond(id, method, params) {
  switch (method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO
        }
      };
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools } };
    case 'tools/call': {
      const name = isPlainObject(params) ? params.name : undefined;
      if (typeof name !== 'string' || !tools.some((tool) => tool.name === name)) {
        return error(id, -32602, `Unknown tool: ${show(name)}`);
      }
      const args = isPlainObject(params) ? params.arguments : undefined;
      const problem = validateArguments(name, args);
      if (problem) return error(id, -32602, problem);
      if (name === 'ako_bench_summary') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: `ako bench summary for ${args.kernel}: run scripts/bench.sh on the host and pass the output back.`
              }
            ]
          }
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: `ako evaluator is not wired in this server; run bash scripts/bench.sh on the host for ${args.solution}.`
            }
          ]
        }
      };
    }
    default:
      return error(id, -32601, `Method not found: ${show(method)}`);
  }
}

/** Handle one JSON-RPC message; returns the response object, or null for notifications. */
export function handleMessage(message) {
  if (!isPlainObject(message)) {
    return error(null, -32600, 'Invalid Request');
  }
  const { id, method, params } = message;
  const isNotification = id === undefined;

  if (typeof method !== 'string' || method.length === 0) {
    return isNotification ? null : error(id, -32600, 'Invalid Request');
  }
  // JSON-RPC 2.0: a notification never gets a response, not even an error one.
  if (isNotification) return null;

  try {
    return respond(id, method, params);
  } catch (err) {
    return error(id, -32603, `Internal error: ${err instanceof Error ? err.message : 'unknown'}`);
  }
}

export function startServer({ input = process.stdin, output = process.stdout } = {}) {
  const rl = createInterface({ input, crlfDelay: Infinity });
  const write = (payload) => {
    try {
      output.write(JSON.stringify(payload) + '\n');
    } catch {
      // stdout closed: the client is gone
    }
  };

  rl.on('line', (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      write(error(null, -32700, 'Parse error'));
      return;
    }
    if (Array.isArray(message)) {
      // A batch is answered with one array; an empty batch is an invalid request.
      if (message.length === 0) {
        write(error(null, -32600, 'Invalid Request'));
        return;
      }
      const responses = message.map(handleMessage).filter((response) => response !== null);
      if (responses.length > 0) write(responses);
      return;
    }
    const response = handleMessage(message);
    if (response !== null) write(response);
  });
  return rl;
}

/** True when this file is the entry point, including through an npm/npx bin symlink. */
export function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    // import.meta.url is the resolved file; argv[1] can be a symlink.
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  startServer();
}
