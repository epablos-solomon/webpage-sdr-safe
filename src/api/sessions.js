// Solomon v3 Sessions — POST /api/v3/sessions/create
// Mirrors SAF SessionServiceV3 (consumer-key auth, optional workspace-id).

const API_BASE = 'https://solassistantsdev.com/api/v3';

/**
 * Create a backend session and return its session_id.
 * @param {{ consumerKey: string, workspaceId?: string, title?: string }} opts
 * @returns {Promise<string>}
 */
export async function createSession({ consumerKey, workspaceId, title }) {
  const headers = {
    accept: 'application/json',
    'Content-Type': 'application/json',
    'solomon-consumer-key': consumerKey,
  };
  if (workspaceId) {
    headers['workspace-id'] = workspaceId;
  }

  const body = {};
  if (title) body.title = title;

  const response = await fetch(`${API_BASE}/sessions/create`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(
      `Failed to create session (${response.status})${detail ? `: ${detail}` : ''}`
    );
  }

  const data = await response.json();
  if (!data?.session_id) {
    throw new Error('Session create response missing session_id');
  }
  return data.session_id;
}
