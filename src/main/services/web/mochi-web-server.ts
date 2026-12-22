/* "mochi-web": a small MCP server over stdio. An agent CLI starts it as a normal MCP server (node mochi-web-mcp.cjs)
   and talks to it through stdin and stdout, one JSON message per line. It needs no account and no key, and it makes no
   connection except the web pages and search pages the agent asks for. It has no access to Mochi itself. */
import readline from 'readline';
import type { Readable, Writable } from 'stream';
import { createWebMcp, defaultWebDeps, type WebMcpDeps } from './web-mcp.service';

export function runStdioServer(input: Readable, output: Writable, deps: WebMcpDeps = defaultWebDeps()): Promise<void> {
  const handle = createWebMcp(deps);
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  const pending = new Set<Promise<void>>();
  lines.on('line', (line) => {
    const text = line.trim();
    if (!text || text.length > 1_000_000) return;
    const job = (async () => {
      let msg: unknown;
      try {
        msg = JSON.parse(text);
      } catch {
        output.write(
          `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`
        );
        return;
      }
      const res = await handle(msg);
      if (res) output.write(`${JSON.stringify(res)}\n`);
    })().finally(() => pending.delete(job));
    pending.add(job);
  });
  return new Promise((resolve) => {
    lines.on('close', () => void Promise.all([...pending]).then(() => resolve()));
  });
}

/* Runs only when this file is the program (the bundled mochi-web-mcp.cjs), not when a test imports it. */
if (typeof require !== 'undefined' && require.main === module) {
  void runStdioServer(process.stdin, process.stdout).then(() => process.exit(0));
}
