// Solomon v3 Chat — WebSocket protocol on /api/v3/chat/ws
//
// Protocol (mirrors SAF/sol_assistants_front/src/services/v3/ChatServiceV3.ts):
//
//   client → server (single message after onopen):
//     {
//       type: "chat_message",
//       solomon_consumer_key: "...",
//       agent_id: "...",
//       session_id: "...",
//       message: "...",
//       attachments?: [...]
//     }
//
//   server → client (multiple typed frames):
//     {type: "text_delta",        data: "..."}        // streamed text chunk
//     {type: "reasoning_delta",   data: "..."}        // model reasoning
//     {type: "tool_call",         name, arguments}    // tool invocation
//     {type: "tool_output",       name, output}       // tool result
//     {type: "guardrail_triggered", guardrail_type, data}
//     {type: "done"}                                  // turn complete, server closes
//     {type: "error",             data: "..."}

const WS_BASE = 'wss://solassistantsdev.com';
const WS_PATH = '/api/v3/chat/ws';

export function generateSessionId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'sess-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/**
 * Send one chat turn over a fresh WebSocket. Resolves when the server emits
 * `{type:"done"}` (or closes the socket cleanly). Calls onChunk for each
 * text_delta. Optional onToolCall / onToolOutput for visibility into agent
 * tool usage.
 */
export function streamChat({
  consumerKey,
  agentId,
  sessionId,
  message,
  signal,
  onChunk,
  onToolCall,
  onToolOutput,
  onReasoning,
}) {
  return new Promise((resolve, reject) => {
    const url = `${WS_BASE}${WS_PATH}`;
    const ws = new WebSocket(url);
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      try { ws.close(1000); } catch {}
      resolve();
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      try { ws.close(1000); } catch {}
      reject(err);
    };

    if (signal) {
      if (signal.aborted) {
        fail(new DOMException('Aborted', 'AbortError'));
        return;
      }
      signal.addEventListener('abort', () => {
        fail(new DOMException('Aborted', 'AbortError'));
      });
    }

    ws.onopen = () => {
      const payload = {
        type: 'chat_message',
        solomon_consumer_key: consumerKey,
        agent_id: agentId,
        session_id: sessionId,
        message,
      };
      try {
        ws.send(JSON.stringify(payload));
      } catch (err) {
        fail(err);
      }
    };

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      switch (msg.type) {
        case 'text_delta':
          if (msg.data) onChunk?.(msg.data);
          break;
        case 'reasoning_delta':
          if (msg.data) onReasoning?.(msg.data);
          break;
        case 'tool_call':
          onToolCall?.({ name: msg.name, arguments: msg.arguments });
          break;
        case 'tool_output':
          onToolOutput?.({ name: msg.name, output: msg.output });
          break;
        case 'guardrail_triggered':
          fail(new Error(`Guardrail (${msg.guardrail_type || 'input'}): ${msg.data || ''}`));
          break;
        case 'done':
          finish();
          break;
        case 'error':
          fail(new Error(msg.data || 'Server error'));
          break;
        default:
          // ignore unknown frames
          break;
      }
    };

    ws.onerror = () => {
      fail(new Error('WebSocket connection error'));
    };

    ws.onclose = (event) => {
      if (settled) return;
      if (event.code === 1000 || event.code === 1005) {
        finish();
      } else {
        fail(new Error(`WebSocket closed (${event.code}) ${event.reason || ''}`.trim()));
      }
    };
  });
}
