# webpage-sdr-safe

Demo webpage with embedded SAFE agent chat. Renders any target URL in a
full-screen iframe (with an X-Frame-Options bypass proxy) and overlays a
Solomon Consumer chat widget connected to the SAFE WebSocket API.

## Local development

```bash
npm install
npm run dev
```

Open <http://localhost:5173/>. Fill in the URL, Solomon Consumer Key and
Agent ID, then click the chat bubble. In dev, the iframe proxy runs as a
Vite middleware in `vite.config.js`.

## Deploy to AWS Amplify Hosting

### 1. Deploy the iframe proxy Lambda

The static Amplify build cannot run Node middleware. The proxy that strips
`X-Frame-Options` from third-party sites is packaged as a standalone Lambda
in `lambda/iframe-proxy/`.

```bash
cd lambda/iframe-proxy
AWS_REGION=us-east-1 ./deploy.sh
```

The script creates (or updates) a Lambda function and a public Function URL,
and prints the URL at the end.

### 2. Configure Amplify

In Amplify Hosting → App settings → Environment variables, add:

```
VITE_IFRAME_PROXY_URL = https://<the-function-url-from-step-1>
```

Redeploy the Amplify build (or push to `main`). The frontend will use this
URL as the iframe source when the "Use proxy" toggle is on.

## Architecture

- **Frontend** — Vite + React, deployed as static assets to Amplify Hosting.
- **Chat** — WebSocket directly to `wss://solassistantsdev.com/api/v3/chat/ws`
  (no backend proxy needed; auth travels inside the JSON payload).
- **Iframe proxy** — API Gateway HTTP API → Lambda. Strips
  `X-Frame-Options`, `Content-Security-Policy`, COOP/COEP from upstream
  responses and injects `<base href>` so relative asset URLs resolve.
  API Gateway is used instead of Lambda Function URLs because some AWS
  Organizations SCPs block Function URLs with `AuthType=NONE`.
