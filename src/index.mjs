#!/usr/bin/env node
// mcp-ako - MCP server exposing the AKO benchmark evaluator as tools.
//
// Speaks newline-delimited JSON-RPC 2.0 on stdio, as MCP requires: every
// request gets a response line immediately, without waiting for stdin to close.
import { createInterface } from 'node:readline';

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

function error(id, code, message) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

/** Handle one JSON-RPC message; returns the response object, or null for notifications. */
export function handleMessage(message) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return error(null, -32600, 'Invalid Request');
  }
  const { id, method, params } = message;
  const isNotification = id === undefined;

  if (typeof method !== 'string' || method.length === 0) {
    return error(id, -32600, 'Invalid Request');
  }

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
      const name = params?.name;
      if (typeof name !== 'string' || !tools.some((tool) => tool.name === name)) {
        return error(id, -32602, `Unknown tool: ${String(name)}`);
      }
      const args = params?.arguments ?? {};
      if (name === 'ako_bench_summary') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: `ako bench summary for ${args.kernel ?? 'unknown'}: run scripts/bench.sh on the host and pass the output back.`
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
              text: `ako evaluator is not wired in this server; run bash scripts/bench.sh on the host for ${args.solution ?? 'the solution'}.`
            }
          ]
        }
      };
    }
    default:
      if (isNotification) return null;
      return error(id, -32601, `Method not found: ${method}`);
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
    const responses = Array.isArray(message) ? message.map(handleMessage) : [handleMessage(message)];
    for (const response of responses) {
      if (response && response.id !== undefined) write(response);
    }
  });
  return rl;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startServer();
}
