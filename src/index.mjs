#!/usr/bin/env node
// mcp-ako — minimal MCP server: expose the AKO benchmark evaluator as MCP tools.
import { readFileSync } from 'node:fs';
const tools = [
  { name: 'ako_bench_summary', description: 'Summarize the latest AKO benchmark output for a kernel.' },
  { name: 'ako_eval', description: 'Run the AKO KernelBench evaluator on a solution against a reference.' },
];
const buf = [];
process.stdin.on('data', (d) => buf.push(d));
process.stdin.on('end', () => {
  try {
    const req = JSON.parse(Buffer.concat(buf).toString());
    if (req.method === 'initialize') {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'mcp-ako', version: '0.1.0' } } }));
    } else if (req.method === 'tools/list') {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { tools } }));
    } else if (req.method === 'tools/call') {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { content: [{ type: 'text', text: 'ako evaluator stub: run bash scripts/bench.sh on the host.' }] } }));
    }
  } catch (e) {}
});
