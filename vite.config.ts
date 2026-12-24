import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {
  handleAi3dProxyRequest,
  type Ai3dProxyRequest,
} from './src/core/ai/ai3dProxyHandler';

function kuboAi3dDevProxy(): Plugin {
  return {
    name: 'kubo-ai-3d-dev-proxy',
    configureServer(server) {
      server.middlewares.use('/api/ai-3d', (req, res, next) => {
        if (req.method !== 'POST') {
          next();
          return;
        }
        const chunks: Uint8Array[] = [];
        req.on('data', (chunk: Uint8Array) => chunks.push(chunk));
        req.on('end', () => {
          void (async () => {
            try {
              const totalLen = chunks.reduce((sum, c) => sum + c.byteLength, 0);
              const merged = new Uint8Array(totalLen);
              let offset = 0;
              for (const c of chunks) {
                merged.set(c, offset);
                offset += c.byteLength;
              }
              const rawText = new TextDecoder().decode(merged);
              const payload = JSON.parse(rawText) as Ai3dProxyRequest;
              const result = await handleAi3dProxyRequest(payload);

              if (result.kind === 'binary') {
                res.statusCode = result.status;
                res.setHeader('Content-Type', result.contentType);
                res.setHeader('Cache-Control', 'no-store');
                res.end(Buffer.from(result.buffer));
              } else {
                if (result.status >= 400) {
                  console.error(
                    `[Kubo /api/ai-3d] ${payload.action} -> HTTP ${result.status}:`,
                    result.body?.error
                  );
                }
                res.statusCode = result.status;
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.setHeader('Cache-Control', 'no-store');
                res.end(JSON.stringify(result.body));
              }
            } catch (err) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({
                  ok: false,
                  error: err instanceof Error ? err.message : 'Lỗi đọc dữ liệu yêu cầu.',
                })
              );
            }
          })();
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), kuboAi3dDevProxy()],
  optimizeDeps: {
    exclude: ['@mlightcad/libredwg-web'],
  },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('node_modules/@mlightcad/libredwg-web')) return 'vendor-libredwg';
          if (id.includes('node_modules/three/examples/jsm')) return 'vendor-three-addons';
          if (id.includes('node_modules/three')) return 'vendor-three-core';
          if (id.includes('node_modules/lucide-react')) return 'vendor-icons';
          if (
            id.includes('node_modules/react') ||
            id.includes('node_modules/react-dom') ||
            id.includes('node_modules/zustand')
          ) {
            return 'vendor-react';
          }
          return 'vendor-misc';
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api/v1': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
});
