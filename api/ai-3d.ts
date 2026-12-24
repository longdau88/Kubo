import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  handleAi3dProxyRequest,
  type Ai3dProxyRequest,
} from '../src/core/ai/ai3dProxyHandler.js';

export const config = {
  maxDuration: 60,
};

async function readJsonBody(req: IncomingMessage & { body?: unknown }): Promise<unknown> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: 'Method Not Allowed. Use POST.' }));
    return;
  }

  try {
    const body = (await readJsonBody(req)) as Ai3dProxyRequest;
    const result = await handleAi3dProxyRequest(body);

    res.statusCode = result.status;
    res.setHeader('Cache-Control', 'no-store');
    if (result.kind === 'binary') {
      res.setHeader('Content-Type', result.contentType);
      res.end(Buffer.from(result.buffer));
    } else {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(result.body));
    }
  } catch (err) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : 'Yêu cầu JSON không hợp lệ.',
      })
    );
  }
}
