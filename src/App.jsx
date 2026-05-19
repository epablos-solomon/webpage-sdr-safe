import { useState } from 'react';
import { useConfig } from './hooks/useConfig.js';
import ConfigScreen from './components/ConfigScreen.jsx';
import ChatWidget from './components/ChatWidget.jsx';

export default function App() {
  const { config, saveConfig, isConfigured } = useConfig();
  const [editing, setEditing] = useState(false);

  if (!isConfigured || editing) {
    return (
      <ConfigScreen
        initialConfig={config}
        onSave={(next) => {
          saveConfig(next);
          setEditing(false);
        }}
        onCancel={editing ? () => setEditing(false) : undefined}
      />
    );
  }

  // In dev, Vite serves /iframe-proxy via the middleware in vite.config.js.
  // In production (Amplify Hosting), set VITE_IFRAME_PROXY_URL to the Lambda
  // Function URL deployed from lambda/iframe-proxy. Both endpoints accept
  // ?url=<encoded-target>.
  const proxyBase = (import.meta.env.VITE_IFRAME_PROXY_URL || '/iframe-proxy').replace(/\/$/, '');
  const iframeSrc = config.useProxy
    ? `${proxyBase}${proxyBase.startsWith('http') ? '/' : ''}?url=${encodeURIComponent(config.url)}`
    : config.url;

  return (
    <div className="iframe-view">
      <iframe
        src={iframeSrc}
        title="Demo site"
        sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-modals allow-downloads allow-pointer-lock allow-presentation"
        referrerPolicy="no-referrer-when-downgrade"
      />
      <button className="config-toggle" onClick={() => setEditing(true)}>
        Settings
      </button>
      <ChatWidget config={config} />
    </div>
  );
}
