import { spawn } from 'node:child_process';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

const origins = new Set(['http://127.0.0.1:1420', 'http://localhost:1420']);
let running = false;
const script = join(process.cwd(), 'scripts', 'telegram_bridge.py');

function reply(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function launch(program: string, args: string[], body: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, [...args, '-I', script], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = ''; let error = '';
    const timer = setTimeout(() => child.kill(), 60_000);
    child.stdout.on('data', (part: Buffer) => { output = (output + part.toString('utf8')).slice(0, 4_000_000); });
    child.stderr.on('data', (part: Buffer) => { error = (error + part.toString('utf8')).slice(0, 4_000); });
    child.on('error', (cause) => { clearTimeout(timer); reject(cause); });
    child.on('close', () => { clearTimeout(timer); output ? resolve(output) : reject(new Error(error || 'Telegram process failed or timed out')); });
    child.stdin.end(body);
  });
}

export function telegramDevServer(): Plugin {
  return { name: 'unfold-telegram-bridge', apply: 'serve', configureServer(server) {
    server.middlewares.use('/__unfold/telegram', async (req: IncomingMessage, res: ServerResponse) => {
      if (req.method !== 'POST' || !origins.has(req.headers.origin ?? '')) { reply(res, 403, { ok: false, error: 'Not allowed' }); return; }
      if (running) { reply(res, 429, { ok: false, error: 'Telegram is busy' }); return; }
      const chunks: Buffer[] = []; let size = 0;
      for await (const part of req) { size += part.length; if (size > 100_000) { reply(res, 413, { ok: false, error: 'Request too large' }); return; } chunks.push(part); }
      const body = Buffer.concat(chunks).toString('utf8');
      try { JSON.parse(body); } catch { reply(res, 400, { ok: false, error: 'Invalid JSON' }); return; }
      running = true;
      try {
        const output = await launch('py', ['-3'], body).catch((cause: NodeJS.ErrnoException) => cause.code === 'ENOENT' ? launch('python', [], body) : Promise.reject(cause));
        reply(res, 200, JSON.parse(output));
      } catch (cause) { reply(res, 503, { ok: false, error: cause instanceof Error ? cause.message : 'Telegram unavailable' }); }
      finally { running = false; }
    });
  } };
}
