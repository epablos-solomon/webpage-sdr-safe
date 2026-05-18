# webpage-sdr-safe

Demo webpage with embedded SAFE agent chat. Renders any target URL in a full-screen iframe (with an X-Frame-Options bypass proxy for dev) and overlays a Solomon Consumer chat widget connected to the SAFE WebSocket API.

## Run

```bash
npm install
npm run dev
```

Open <http://localhost:5173/>, fill in the URL, Solomon Consumer Key and Agent ID, and click the chat bubble.
