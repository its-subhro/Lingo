"use client";

import { useEffect, useRef, useState } from "react";

export interface ChatMessage {
  id: string;
  own: boolean;
  original: string;
  translated?: string;
}

interface ChatPanelProps {
  messages: ChatMessage[];
  onSend: (text: string) => void;
  onClose: () => void;
}

export function ChatPanel({ messages, onSend, onClose }: ChatPanelProps) {
  const [input, setInput] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages]);

  const handleSend = () => {
    const text = input.trim();
    if (!text) return;
    onSend(text);
    setInput("");
  };

  return (
    <div className="chat-panel">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "1rem",
          borderBottom: "1px solid #2a2a2a",
        }}
      >
        <span style={{ fontWeight: 600 }}>Chat</span>
        <button
          onClick={onClose}
          aria-label="Close chat"
          style={{
            background: "transparent",
            border: "none",
            color: "#f2f2f2",
            cursor: "pointer",
            display: "flex",
          }}
        >
          <span className="material-symbols-outlined">close</span>
        </button>
      </div>

      <div
        ref={listRef}
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "1rem",
          display: "flex",
          flexDirection: "column",
          gap: "0.6rem",
        }}
      >
        {messages.length === 0 && (
          <p style={{ opacity: 0.5, fontSize: "0.85rem", textAlign: "center" }}>No messages yet.</p>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
            style={{
              alignSelf: m.own ? "flex-end" : "flex-start",
              maxWidth: "85%",
              background: m.own ? "var(--accent)" : "#232323",
              color: m.own ? "#121212" : "#f2f2f2",
              borderRadius: "12px",
              padding: "0.5rem 0.75rem",
              fontSize: "0.9rem",
            }}
          >
            <div>{m.original}</div>
            {!m.own && m.translated && m.translated !== m.original && (
              <>
                <div style={{ borderTop: "1px solid rgba(255,255,255,0.15)", margin: "0.35rem 0" }} />
                <div style={{ color: "var(--accent)" }}>{m.translated}</div>
              </>
            )}
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: "0.5rem", padding: "1rem", borderTop: "1px solid #2a2a2a" }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleSend();
          }}
          placeholder="Type a message…"
          style={{
            flex: 1,
            background: "#1a1a1a",
            border: "1px solid #333",
            borderRadius: "999px",
            padding: "0.5rem 0.9rem",
            color: "#f2f2f2",
            fontSize: "0.9rem",
          }}
        />
        <button
          onClick={handleSend}
          aria-label="Send message"
          style={{
            width: "2.5rem",
            height: "2.5rem",
            borderRadius: "999px",
            border: "none",
            background: "var(--accent)",
            color: "#121212",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: "1.3rem" }}>
            send
          </span>
        </button>
      </div>
    </div>
  );
}
