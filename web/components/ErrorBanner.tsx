"use client";

interface ErrorBannerProps {
  message: string;
}

export function ErrorBanner({ message }: ErrorBannerProps) {
  return (
    <div
      style={{
        background: "rgba(231, 76, 60, 0.15)",
        border: "1px solid rgba(231, 76, 60, 0.4)",
        color: "#ff9c92",
        borderRadius: "10px",
        padding: "0.5rem 0.9rem",
        fontSize: "0.85rem",
        textAlign: "center",
      }}
    >
      {message}
    </div>
  );
}
