"use client";

interface CaptionCardProps {
  original: string;
  translated: string;
  showCaptions: boolean;
  showTranslation: boolean;
}

export function CaptionCard({
  original,
  translated,
  showCaptions,
  showTranslation,
}: CaptionCardProps) {
  if (!showCaptions && !showTranslation) return null;

  return (
    <div
      className="caption-card"
      style={{
        background: "rgba(0,0,0,0.55)",
        borderRadius: "12px",
        padding: "0.75rem 1rem",
        fontSize: "1.1rem",
        lineHeight: 1.4,
      }}
    >
      {showCaptions && <div>{original}</div>}
      {showCaptions && showTranslation && (
        <div style={{ borderTop: "1px solid rgba(255,255,255,0.15)", margin: "0.5rem 0" }} />
      )}
      {showTranslation && <div style={{ color: "var(--accent)" }}>{translated}</div>}
    </div>
  );
}
