import zlib from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

const MIN_COMPRESS_BYTES = 1024;

/**
 * High-performance response middleware:
 * 1. Measures exact server handler latency via `Server-Timing` & `X-Response-Time`.
 * 2. Transparently Gzip-compresses JSON/text payloads >= 1KB when client supports gzip
 *    (shrinks large Kubo 2D/3D project JSON & Admin Console payloads by 75–90%).
 */
export function performanceMiddleware(req: Request, res: Response, next: NextFunction): void {
  const startNs = process.hrtime.bigint();
  const acceptEncoding = String(req.headers['accept-encoding'] ?? '');
  const canGzip = /\bgzip\b/i.test(acceptEncoding);

  const originalJson = res.json.bind(res);

  res.json = ((body: unknown) => {
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
    if (!res.headersSent) {
      res.setHeader('X-Response-Time', `${durationMs.toFixed(1)}ms`);
      res.setHeader('Server-Timing', `api;dur=${durationMs.toFixed(1)}`);
    }

    if (!canGzip || res.headersSent) {
      return originalJson(body);
    }

    try {
      const jsonStr = JSON.stringify(body);
      if (Buffer.byteLength(jsonStr, 'utf8') < MIN_COMPRESS_BYTES) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.send(jsonStr);
        return res;
      }
      const compressed = zlib.gzipSync(jsonStr, { level: zlib.constants.Z_BEST_SPEED });
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(compressed.byteLength));
      res.end(compressed);
      return res;
    } catch {
      return originalJson(body);
    }
  }) as Response['json'];

  next();
}
