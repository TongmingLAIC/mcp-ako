# mcp-ako
<<<<<<< HEAD

MCP server that exposes the AKO kernel benchmark evaluator to Claude Code and other MCP clients.

## Install

```bash
npm install github:TongmingLAIC/mcp-ako
```

## Wire into Claude Code

```json
{ "mcpServers": { "ako": { "command": "npx", "args": ["mcp-ako"] } } }
```

## Tools

- `ako_eval` — run the KernelBench evaluator on a solution against a reference kernel
- `ako_bench_summary` — summarize the latest benchmark output

Requires a GPU host with PyTorch. See AKO4ALL for the full optimization loop.

## License

MIT
=======
MCP server exposing the AKO kernel benchmark evaluator to Claude Code and other MCP clients.
>>>>>>> 5ca9edf6206401cd560d3f7b5b92bbad4c49c934
