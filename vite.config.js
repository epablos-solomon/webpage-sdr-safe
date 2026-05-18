import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';

/**
 * Middleware that proxies an arbitrary URL through our origin, stripping
 * frame-blocking headers (X-Frame-Options, CSP) so the response can be
 * embedded in an <iframe>. Used for SAFE sales demos where the target site
 * has consented to being embedded.
 *
 * Request:  GET /iframe-proxy?url=<encoded-target-url>
 * Response: passthrough body, with frame-blocking headers removed.
 *           For HTML responses a <base href> is injected so relative URLs
 *           resolve against the real origin instead of the proxy.
 */
function iframeProxyPlugin() {
  return {
    name: 'safe-iframe-proxy',
    configureServer(server) {
      server.middlewares.use('/iframe-proxy', (req, res) => {
        const reqUrl = new URL(req.url, 'http://localhost');
        const target = reqUrl.searchParams.get('url');
        if (!target) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'text/plain');
          res.end('Missing url query parameter');
          return;
        }

        let targetUrl;
        try {
          targetUrl = new URL(target);
        } catch {
          res.statusCode = 400;
          res.end('Invalid url');
          return;
        }

        const lib = targetUrl.protocol === 'https:' ? httpsRequest : httpRequest;
        const headers = {
          'user-agent':
            req.headers['user-agent'] ||
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
          accept: req.headers['accept'] || 'text/html,application/xhtml+xml,*/*',
          'accept-language': req.headers['accept-language'] || 'en-US,en;q=0.9',
          'accept-encoding': 'identity',
        };

        const proxyReq = lib(
          {
            method: 'GET',
            hostname: targetUrl.hostname,
            port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
            path: targetUrl.pathname + targetUrl.search,
            headers,
          },
          (proxyRes) => {
            const respHeaders = { ...proxyRes.headers };
            delete respHeaders['x-frame-options'];
            delete respHeaders['content-security-policy'];
            delete respHeaders['content-security-policy-report-only'];
            delete respHeaders['cross-origin-opener-policy'];
            delete respHeaders['cross-origin-embedder-policy'];

            const status = proxyRes.statusCode || 502;

            if (status >= 300 && status < 400 && respHeaders.location) {
              const absolute = new URL(respHeaders.location, targetUrl).toString();
              respHeaders.location = '/iframe-proxy?url=' + encodeURIComponent(absolute);
            }

            const contentType = String(respHeaders['content-type'] || '');
            const isHtml = contentType.includes('text/html');

            if (isHtml) {
              delete respHeaders['content-length'];
              const chunks = [];
              proxyRes.on('data', (chunk) => chunks.push(chunk));
              proxyRes.on('end', () => {
                let body = Buffer.concat(chunks).toString('utf8');
                const baseHref = targetUrl.origin + targetUrl.pathname.replace(/[^/]*$/, '');
                const baseTag = `<base href="${baseHref}">`;
                if (/<head[^>]*>/i.test(body)) {
                  body = body.replace(/<head[^>]*>/i, (m) => m + baseTag);
                } else {
                  body = baseTag + body;
                }
                res.writeHead(status, respHeaders);
                res.end(body);
              });
              proxyRes.on('error', () => {
                res.statusCode = 502;
                res.end('Upstream error');
              });
            } else {
              res.writeHead(status, respHeaders);
              proxyRes.pipe(res);
            }
          }
        );

        proxyReq.on('error', (err) => {
          if (!res.headersSent) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'text/plain');
          }
          res.end('Proxy error: ' + err.message);
        });

        proxyReq.end();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), iframeProxyPlugin()],
  server: {
    port: 5173,
    host: true,
  },
});
