import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Inlines the built CSS stylesheet into dist/index.html so there is zero
 * render-blocking stylesheet round-trip on first paint (FCP/LCP).
 */
function inlineBuiltCss(): Plugin {
  return {
    name: 'inline-built-css',
    enforce: 'post',
    apply: 'build',
    generateBundle(_options, bundle) {
      const htmlAsset = bundle['index.html'];
      if (!htmlAsset || htmlAsset.type !== 'asset') return;

      let html =
        typeof htmlAsset.source === 'string'
          ? htmlAsset.source
          : Buffer.from(htmlAsset.source).toString('utf8');

      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (chunk.type === 'asset' && fileName.endsWith('.css')) {
          const css =
            typeof chunk.source === 'string'
              ? chunk.source
              : Buffer.from(chunk.source).toString('utf8');
          const linkPattern = new RegExp(
            `<link[^>]+href=["']/?${fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>`,
            'i',
          );
          if (linkPattern.test(html)) {
            html = html.replace(linkPattern, `<style>${css}</style>`);
            delete bundle[fileName];
          }
        }
      }

      htmlAsset.source = html;
    },
  };
}

/**
 * Serves Brotli / Gzip compressed responses + immutable cache headers
 * during `vite preview` so local Lighthouse audits reflect real production
 * transfer sizes instead of uncompressed raw JS.
 */
function previewCompression(): Plugin {
  const compressibleExts = new Set([
    '.html',
    '.js',
    '.mjs',
    '.css',
    '.svg',
    '.json',
    '.txt',
  ]);
  const mimeTypes: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
  };

  return {
    name: 'preview-compression',
    configurePreviewServer(server) {
      const distDir = path.resolve(__dirname, 'dist');
      const cache = new Map<
        string,
        { raw: Buffer; br: Buffer; gzip: Buffer; contentType: string }
      >();

      const getCompressed = (filePath: string) => {
        const cached = cache.get(filePath);
        if (cached) return cached;
        if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
          return null;
        }
        const ext = path.extname(filePath).toLowerCase();
        if (!compressibleExts.has(ext)) return null;
        const raw = fs.readFileSync(filePath);
        const entry = {
          raw,
          br: zlib.brotliCompressSync(raw, {
            params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 },
          }),
          gzip: zlib.gzipSync(raw, { level: 6 }),
          contentType: mimeTypes[ext] ?? 'application/octet-stream',
        };
        cache.set(filePath, entry);
        return entry;
      };

      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        const urlPath = (req.url ?? '/').split('?')[0];
        if (urlPath.startsWith('/api')) return next();

        let filePath = path.join(
          distDir,
          urlPath === '/' ? 'index.html' : urlPath,
        );
        const hasExt = path.extname(urlPath) !== '';
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          if (hasExt) return next();
          filePath = path.join(distDir, 'index.html');
        }

        const entry = getCompressed(filePath);
        if (!entry) return next();

        const acceptEncoding = String(req.headers['accept-encoding'] ?? '');
        const isAsset = urlPath.startsWith('/assets/');
        res.setHeader('Content-Type', entry.contentType);
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader(
          'Cache-Control',
          isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
        );

        let body = entry.raw;
        if (acceptEncoding.includes('br')) {
          res.setHeader('Content-Encoding', 'br');
          body = entry.br;
        } else if (acceptEncoding.includes('gzip')) {
          res.setHeader('Content-Encoding', 'gzip');
          body = entry.gzip;
        }

        res.setHeader('Content-Length', String(body.length));
        res.statusCode = 200;
        if (req.method === 'HEAD') {
          res.end();
        } else {
          res.end(body);
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), inlineBuiltCss(), previewCompression()],
  build: {
    target: 'es2020',
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/scheduler/') ||
            id.includes('\\react\\') ||
            id.includes('\\react-dom\\') ||
            id.includes('\\scheduler\\')
          ) {
            return 'react-vendor';
          }
          if (id.includes('qrcode.react')) {
            return 'qr-vendor';
          }
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});
