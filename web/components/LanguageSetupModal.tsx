"use client";

import { useState } from "react";
import { LANGUAGE_OPTIONS, complementLanguageCode, getLanguageLabel } from "@/lib/languages";

export interface LanguagePrefs {
  spoken: string;
  translation: string;
}

interface LanguageSetupModalProps {
  // The peer's chosen spoken language, if they'd already set it by the time
  // we joined — lets us skip straight to the one-question flow. Null if
  // we're first, or the peer just hasn't chosen yet.
  peerSpokenLanguage: string | null;
  onSubmit: (prefs: LanguagePrefs) => void;
}

const selectStyle: React.CSSProperties = {
  background: "#1a1a1a",
  color: "#f2f2f2",
  border: "1px solid #333",
  borderRadius: "8px",
  padding: "0.5rem 0.75rem",
  fontSize: "1rem",
};

export function LanguageSetupModal({ peerSpokenLanguage, onSubmit }: LanguageSetupModalProps) {
  // Your own spoken language and the language you want translations shown in
  // are independent choices, but in the common case they're the *same*
  // language (a English speaker usually wants to read translations in
  // English too) — so both default to that one shared value, not opposites.
  const defaultLanguage = peerSpokenLanguage
    ? complementLanguageCode(peerSpokenLanguage)
    : LANGUAGE_OPTIONS[0].code;

  const [spoken, setSpoken] = useState(defaultLanguage);
  const [translation, setTranslation] = useState(defaultLanguage);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.7)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
        zIndex: 10,
      }}
    >
      <div
        style={{
          background: "#161616",
          border: "1px solid #2a2a2a",
          borderRadius: "16px",
          padding: "1.5rem",
          maxWidth: "360px",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          gap: "1rem",
        }}
      >
        <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Set up captions</h2>

        {peerSpokenLanguage ? (
          <p style={{ margin: 0, opacity: 0.8, fontSize: "0.9rem" }}>
            The other person will speak in {getLanguageLabel(peerSpokenLanguage)}.
          </p>
        ) : (
          <label style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
            I will speak:
            <select
              value={spoken}
              onChange={(e) => setSpoken(e.target.value)}
              style={selectStyle}
            >
              {LANGUAGE_OPTIONS.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </label>
        )}

        <label style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
          I want to read translations in:
          <select
            value={translation}
            onChange={(e) => setTranslation(e.target.value)}
            style={selectStyle}
          >
            {LANGUAGE_OPTIONS.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </label>

        <button
          onClick={() => onSubmit({ spoken, translation })}
          style={{
            background: "var(--accent)",
            color: "#121212",
            border: "none",
            borderRadius: "999px",
            padding: "0.65rem",
            fontWeight: 600,
            fontSize: "1rem",
            cursor: "pointer",
          }}
        >
          Continue
        </button>
      </div>
    </div>
  );
}
