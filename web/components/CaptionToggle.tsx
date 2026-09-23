"use client";

interface CaptionToggleProps {
  label: string;
  active: boolean;
  onClick: () => void;
}

export function CaptionToggle({ label, active, onClick }: CaptionToggleProps) {
  return (
    <button
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.4rem",
        border: `1px solid ${active ? "var(--accent)" : "#333"}`,
        background: active ? "rgba(231, 166, 114, 0.15)" : "transparent",
        color: active ? "var(--accent)" : "#999",
        borderRadius: "999px",
        padding: "0.35rem 0.8rem",
        fontSize: "0.8rem",
        cursor: "pointer",
      }}
    >
      <span
        style={{
          width: "0.5rem",
          height: "0.5rem",
          borderRadius: "999px",
          background: active ? "var(--accent)" : "#555",
        }}
      />
      {label}
    </button>
  );
}
