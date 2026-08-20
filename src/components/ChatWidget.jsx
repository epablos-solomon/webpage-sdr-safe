import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { streamChat } from '../api/chatStream.js';
import { createSession } from '../api/sessions.js';

const MARKDOWN_COMPONENTS = {
  a: ({ node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
};

export default function ChatWidget({ config }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef(null);
  const scrollRef = useRef(null);
  // Backend session_id from POST /api/v3/sessions/create (null until first send).
  const sessionIdRef = useRef(null);
  const sessionCreatePromiseRef = useRef(null);

  // Reset session when credentials change so we don't reuse a foreign session.
  useEffect(() => {
    sessionIdRef.current = null;
    sessionCreatePromiseRef.current = null;
    setMessages([]);
  }, [config.consumerKey, config.agentId, config.workspaceId]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const ensureSession = useCallback(async () => {
    if (sessionIdRef.current) return sessionIdRef.current;
    if (sessionCreatePromiseRef.current) return sessionCreatePromiseRef.current;

    sessionCreatePromiseRef.current = createSession({
      consumerKey: config.consumerKey,
      workspaceId: config.workspaceId || undefined,
      title: config.agentId ? `Demo chat (${config.agentId.slice(0, 8)})` : 'SAFE Demo chat',
    })
      .then((id) => {
        sessionIdRef.current = id;
        return id;
      })
      .finally(() => {
        sessionCreatePromiseRef.current = null;
      });

    return sessionCreatePromiseRef.current;
  }, [config.consumerKey, config.agentId, config.workspaceId]);

  async function handleSend(e) {
    e.preventDefault();
    const text = input.trim();
    if (!text || streaming) return;

    setInput('');
    const userMsg = { id: crypto.randomUUID(), role: 'user', text };
    const botId = crypto.randomUUID();
    setMessages((prev) => [...prev, userMsg, { id: botId, role: 'bot', text: '', streaming: true }]);
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const sessionId = await ensureSession();
      await streamChat({
        consumerKey: config.consumerKey,
        agentId: config.agentId,
        sessionId,
        message: text,
        signal: controller.signal,
        onChunk: (chunk) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === botId ? { ...m, text: m.text + chunk } : m))
          );
        },
      });
      setMessages((prev) => prev.map((m) => (m.id === botId ? { ...m, streaming: false } : m)));
    } catch (err) {
      if (err.name === 'AbortError') {
        setMessages((prev) => prev.map((m) => (m.id === botId ? { ...m, streaming: false } : m)));
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === botId
              ? { ...m, text: `Error: ${err.message}`, streaming: false, error: true }
              : m
          )
        );
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  }

  return (
    <>
      {open && (
        <div className="chat-panel" role="dialog" aria-label="Chat with agent">
          <div className="chat-header">
            <div>
              <h3>SAFE Assistant</h3>
              <small>Agent: {truncate(config.agentId, 14)}</small>
            </div>
            <button className="chat-close" onClick={() => setOpen(false)} aria-label="Close chat">
              ×
            </button>
          </div>
          <div className="chat-messages" ref={scrollRef}>
            {messages.length === 0 ? (
              <div className="chat-empty">Hi, how can I help you?</div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={[
                    'message',
                    m.role,
                    m.streaming && !m.text ? 'typing' : '',
                    m.error ? 'error' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {m.role === 'bot' && !m.error && m.text ? (
                    <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
                      {m.text}
                    </ReactMarkdown>
                  ) : (
                    m.text || ''
                  )}
                </div>
              ))
            )}
          </div>
          <form className="chat-input" onSubmit={handleSend}>
            <input
              type="text"
              placeholder="Type a message..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={streaming}
              autoFocus
            />
            <button
              type="submit"
              className="chat-send"
              disabled={!input.trim() || streaming}
              aria-label="Send"
            >
              <SendIcon />
            </button>
          </form>
        </div>
      )}

      <button
        className="chat-fab"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? 'Close chat' : 'Open chat'}
      >
        {open ? <CloseIcon /> : <ChatIcon />}
      </button>
    </>
  );
}

function truncate(s, n) {
  if (!s) return '—';
  return s.length <= n ? s : s.slice(0, n) + '…';
}

function ChatIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
  );
}
