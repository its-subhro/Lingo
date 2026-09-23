"use client";

import { CaptionToggle } from "./CaptionToggle";
import type { LanguagePrefs } from "./LanguageSetupModal";

interface StatusBarProps {
  statusText: string;
  elapsedSeconds: number;
  myLanguage: LanguagePrefs | null;
  showTranslation: boolean;
  onToggleTranslation: () => void;
}

function formatElapsed(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function StatusBar({
  statusText,
  elapsedSeconds,
  myLanguage,
  showTranslation,
  onToggleTranslation,
}: StatusBarProps) {
  return (
    <div className="status-bar">
      <div className="status-bar-info">
        <span>Lingo Call</span>
        <span>{formatElapsed(elapsedSeconds)}</span>
        <span>{statusText}</span>
        {myLanguage && (
          <span
            style={{
              border: "1px solid var(--accent)",
              color: "var(--accent)",
              borderRadius: "999px",
              padding: "0.1rem 0.55rem",
              fontSize: "0.75rem",
            }}
          >
            {myLanguage.spoken.toUpperCase()} → {myLanguage.translation.toUpperCase()}
          </span>
        )}
      </div>

      <div className="status-bar-toggle">
        <CaptionToggle label="Translation" active={showTranslation} onClick={onToggleTranslation} />
      </div>
    </div>
  );
}
