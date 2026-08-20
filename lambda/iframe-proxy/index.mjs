// AWS Lambda — iframe-proxy
//
// Mirrors the Vite dev middleware in vite.config.js. Fetches an arbitrary URL
// server-side, strips frame-blocking headers (X-Frame-Options, CSP), and
// injects a <base href> so the browser resolves relative asset URLs against
// the real origin.
//
// Deploy as a Lambda Function URL (auth: NONE, response mode: BUFFERED).
// Frontend calls it as the iframe src:
//   https://<function-url>/?url=<encoded-target>

const BLOCKED_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'x-forwarded-for',
  'x-forwarded-proto',
  'x-forwarded-port',
  'x-amzn-trace-id',
  'x-amzn-tls-version',
  'x-amzn-tls-cipher-suite',
  'cdn-loop',
]);

const STRIPPED_RESPONSE_HEADERS = new Set([
  'x-frame-options',
  'content-security-policy',
  'content-security-policy-report-only',
  'cross-origin-opener-policy',
  'cross-origin-embedder-policy',
  'cross-origin-resource-policy',
  'content-encoding', // fetch already decompressed
  'content-length', // we may modify the body
  'transfer-encoding',
]);

export const handler = async (event) => {
  const qs = event.queryStringParameters || {};
  const target = qs.url;

  if (!target) {
    return json(400, { error: 'Missing url query parameter' });
  }

  let targetUrl;
  try {
    targetUrl = new URL(target);
  } catch {
    return json(400, { error: 'Invalid url' });
  }

  if (!/^https?:$/.test(targetUrl.protocol)) {
    return json(400, { error: 'Only http(s) protocols are allowed' });
  }

  const method = event.requestContext?.http?.method || 'GET';
  const requestHeaders = {
    'user-agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
      '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'accept-language': 'en-US,en;q=0.9',
  };
  for (const [k, v] of Object.entries(event.headers || {})) {
    const lower = k.toLowerCase();
    if (BLOCKED_REQUEST_HEADERS.has(lower)) continue;
    if (lower === 'cookie') continue;
    requestHeaders[lower] = v;
  }

  let upstream;
  try {
    upstream = await fetch(targetUrl.href, {
      method,
      headers: requestHeaders,
      redirect: 'manual',
    });
  } catch (err) {
    return json(502, { error: 'Upstream fetch failed', detail: err.message });
  }

  const responseHeaders = {};
  for (const [k, v] of upstream.headers.entries()) {
    if (STRIPPED_RESPONSE_HEADERS.has(k.toLowerCase())) continue;
    responseHeaders[k] = v;
  }

  // Rewrite redirects to keep them inside the proxy
  if (upstream.status >= 300 && upstream.status < 400) {
    const location = upstream.headers.get('location');
    if (location) {
      const absolute = new URL(location, targetUrl).toString();
      const selfBase = buildSelfBase(event);
      responseHeaders.location = `${selfBase}/?url=${encodeURIComponent(absolute)}`;
    }
  }

  const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
  const isHtml = contentType.includes('text/html');

  if (isHtml) {
    let body = await upstream.text();
    body = injectBase(body, targetUrl);
    body = relaxCors(body);
    body = proxyModuleScripts(body, targetUrl, buildSelfBase(event));
    return {
      statusCode: upstream.status,
      headers: responseHeaders,
      body,
      isBase64Encoded: false,
    };
  }

  // Binary / non-HTML — pass through base64-encoded
  const buf = Buffer.from(await upstream.arrayBuffer());
  return {
    statusCode: upstream.status,
    headers: responseHeaders,
    body: buf.toString('base64'),
    isBase64Encoded: true,
  };
};

function json(statusCode, payload) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  };
}

function buildSelfBase(event) {
  const host =
    event.requestContext?.domainName ||
    event.headers?.host ||
    event.headers?.Host ||
    '';
  const proto =
    event.headers?.['x-forwarded-proto'] ||
    event.headers?.['X-Forwarded-Proto'] ||
    'https';
  return `${proto}://${host}`;
}

// Inject a <base href> so relative URLs inside the HTML resolve against the
// real origin instead of the proxy domain.
function injectBase(body, targetUrl) {
  const baseHref = targetUrl.origin + targetUrl.pathname.replace(/[^/]*$/, '');
  const baseTag = `<base href="${baseHref}">`;
  if (/<head[^>]*>/i.test(body)) {
    return body.replace(/<head[^>]*>/i, (m) => m + baseTag);
  }
  return baseTag + body;
}

// Rewrite the `src` of <script type="module"> tags so they go through the
// proxy. ES module scripts always trigger CORS by spec, even without the
// `crossorigin` attribute — the only way around it is to make the browser
// see the script as same-origin, which means routing it through us.
//
// This is safe only for bundles without nested relative imports. With
// imports, the inner `./chunk.js` resolves relative to the script's URL
// (which has `?url=` query, dropped in resolution) and would 404.
function proxyModuleScripts(body, targetUrl, selfBase) {
  return body.replace(
    /<script\b([^>]*?)\bsrc\s*=\s*(["'])([^"']+)\2([^>]*)>/gi,
    (match, attrsBefore, _quote, src, attrsAfter) => {
      const allAttrs = `${attrsBefore} ${attrsAfter}`;
      // Only rewrite type="module" — classic scripts don't need this and
      // rewriting them might break inline ordering / globals.
      if (!/\btype\s*=\s*["']?module["']?/i.test(allAttrs)) return match;
      let absolute;
      try {
        absolute = new URL(src, targetUrl).href;
      } catch {
        return match;
      }
      const proxied = `${selfBase}/?url=${encodeURIComponent(absolute)}`;
      return `<script${attrsBefore} src="${proxied}"${attrsAfter}>`;
    }
  );
}

// Strip attributes/tags that force the browser to enforce CORS on third-party
// asset loads. Modern Vite/Webpack builds emit `<link>` / `<script>` with the
// `crossorigin` attribute; without that attribute, classic styles & scripts
// load in opaque mode without CORS checks (which is all we need to render the
// page visually in an iframe).
function relaxCors(body) {
  let out = body;
  out = out.replace(/<(script|link)\b([^>]*)>/gi, (match, tag, attrs) => {
    let cleaned = attrs
      .replace(/\s+crossorigin(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi, '')
      .replace(/\s+integrity=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    return `<${tag}${cleaned}>`;
  });
  // modulepreload hints require CORS and add no functionality once the
  // crossorigin attribute is stripped from the actual <script>; drop them.
  out = out.replace(
    /<link\b[^>]*\brel\s*=\s*["']?modulepreload["']?[^>]*>/gi,
    ''
  );
  return out;
}
