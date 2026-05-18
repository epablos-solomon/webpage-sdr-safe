import { useState } from 'react';

export default function ConfigScreen({ initialConfig, onSave, onCancel }) {
  const [url, setUrl] = useState(initialConfig.url || '');
  const [consumerKey, setConsumerKey] = useState(initialConfig.consumerKey || '');
  const [workspaceId, setWorkspaceId] = useState(initialConfig.workspaceId || '');
  const [agentId, setAgentId] = useState(initialConfig.agentId || '');
  const [useProxy, setUseProxy] = useState(initialConfig.useProxy ?? true);

  const canSave = url.trim() && consumerKey.trim() && agentId.trim();

  function handleSubmit(e) {
    e.preventDefault();
    if (!canSave) return;
    onSave({
      url: normalizeUrl(url.trim()),
      consumerKey: consumerKey.trim(),
      workspaceId: workspaceId.trim(),
      agentId: agentId.trim(),
      useProxy,
    });
  }

  return (
    <div className="config-screen">
      <form className="config-card" onSubmit={handleSubmit}>
        <h1>SAFE Demo</h1>
        <p className="subtitle">
          Configure the page to embed and the agent credentials to start the demo.
        </p>

        <div className="config-field">
          <label htmlFor="url">Website URL</label>
          <input
            id="url"
            type="text"
            placeholder="https://example.com"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            autoFocus
          />
        </div>

        <div className="config-field">
          <label htmlFor="consumerKey">Solomon Consumer Key *</label>
          <input
            id="consumerKey"
            type="text"
            placeholder="sk-..."
            value={consumerKey}
            onChange={(e) => setConsumerKey(e.target.value)}
          />
        </div>

        <div className="config-field">
          <label htmlFor="workspaceId">Workspace ID (optional)</label>
          <input
            id="workspaceId"
            type="text"
            placeholder="workspace-uuid"
            value={workspaceId}
            onChange={(e) => setWorkspaceId(e.target.value)}
          />
        </div>

        <div className="config-field">
          <label htmlFor="agentId">Agent ID *</label>
          <input
            id="agentId"
            type="text"
            placeholder="agent-uuid"
            value={agentId}
            onChange={(e) => setAgentId(e.target.value)}
          />
        </div>

        <label className="config-toggle-row">
          <input
            type="checkbox"
            checked={useProxy}
            onChange={(e) => setUseProxy(e.target.checked)}
          />
          <span>
            <strong>Use proxy to bypass X-Frame-Options</strong>
            <small>
              Required for sites that block iframes (most of them). Turn off only if the site
              allows being embedded.
            </small>
          </span>
        </label>

        <div className="config-actions">
          {onCancel && (
            <button type="button" className="btn-ghost" onClick={onCancel}>
              Cancel
            </button>
          )}
          <button type="submit" className="btn-primary" disabled={!canSave}>
            Start demo
          </button>
        </div>
      </form>
    </div>
  );
}

function normalizeUrl(url) {
  if (/^https?:\/\//i.test(url)) return url;
  return `https://${url}`;
}
