"use client";

interface CallControlsProps {
  micOn: boolean;
  cameraOn: boolean;
  captionsOn: boolean;
  screenShareOn: boolean;
  chatOpen: boolean;
  hasUnreadChat: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleCaptions: () => void;
  onToggleScreenShare: () => void;
  onToggleChat: () => void;
  onEndCall: () => void;
}

function Icon({ name }: { name: string }) {
  return (
    <span className="material-symbols-outlined" style={{ fontSize: "1.5rem" }}>
      {name}
    </span>
  );
}

export function CallControls({
  micOn,
  cameraOn,
  captionsOn,
  screenShareOn,
  chatOpen,
  hasUnreadChat,
  onToggleMic,
  onToggleCamera,
  onToggleCaptions,
  onToggleScreenShare,
  onToggleChat,
  onEndCall,
}: CallControlsProps) {
  const buttonStyle: React.CSSProperties = {
    width: "3rem",
    height: "3rem",
    borderRadius: "999px",
    border: "none",
    fontSize: "1.25rem",
    cursor: "pointer",
  };

  const neutralStyle = { ...buttonStyle, background: "#2a2a2a", color: "#fff" };
  const offStyle = { ...buttonStyle, background: "#e74c3c", color: "#fff" };
  const activeStyle = { ...buttonStyle, background: "var(--accent)", color: "#121212" };

  return (
    <div style={{ display: "flex", gap: "1rem", justifyContent: "center" }}>
      <button
        onClick={onToggleMic}
        style={micOn ? neutralStyle : offStyle}
        className="control-button"
        aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
      >
        <Icon name={micOn ? "mic" : "mic_off"} />
      </button>
      <button
        onClick={onToggleCaptions}
        style={captionsOn ? activeStyle : neutralStyle}
        className="control-button"
        aria-label={captionsOn ? "Hide captions" : "Show captions"}
      >
        <Icon name={captionsOn ? "closed_caption" : "closed_caption_off"} />
      </button>
      <button
        onClick={onToggleCamera}
        style={cameraOn ? neutralStyle : offStyle}
        className="control-button"
        aria-label={cameraOn ? "Turn camera off" : "Turn camera on"}
      >
        <Icon name={cameraOn ? "videocam" : "videocam_off"} />
      </button>
      <button
        onClick={onToggleScreenShare}
        style={screenShareOn ? activeStyle : neutralStyle}
        className="control-button screen-share-button"
        aria-label={screenShareOn ? "Stop screen share" : "Share screen"}
      >
        <Icon name={screenShareOn ? "stop_screen_share" : "screen_share"} />
      </button>
      <button
        onClick={onToggleChat}
        style={chatOpen ? activeStyle : neutralStyle}
        className="control-button"
        aria-label={chatOpen ? "Close chat" : "Open chat"}
      >
        <Icon name={hasUnreadChat && !chatOpen ? "mark_chat_unread" : "chat"} />
      </button>
      <button onClick={onEndCall} style={offStyle} className="control-button" aria-label="End call">
        <Icon name="call_end" />
      </button>
    </div>
  );
}
