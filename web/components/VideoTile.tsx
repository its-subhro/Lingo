"use client";

import { useEffect, useRef } from "react";

interface VideoTileProps {
  stream: MediaStream | null;
  muted?: boolean;
  label?: string;
  className?: string;
  style?: React.CSSProperties;
}

export function VideoTile({ stream, muted, label, className, style }: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

  return (
    <div className={className} style={style}>
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={muted}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          background: "#1a1a1a",
          borderRadius: "12px",
        }}
      />
      {label && (
        <span
          style={{
            position: "absolute",
            bottom: "0.5rem",
            left: "0.5rem",
            fontSize: "0.75rem",
            padding: "0.15rem 0.5rem",
            borderRadius: "999px",
            background: "rgba(0,0,0,0.5)",
          }}
        >
          {label}
        </span>
      )}
    </div>
  );
}
