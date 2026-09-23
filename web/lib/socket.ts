import { io, type Socket } from "socket.io-client";

const SIGNALING_URL =
  process.env.NEXT_PUBLIC_SIGNALING_URL ?? "http://localhost:4000";

let socket: Socket | null = null;

// Lazily create a single shared socket connection for the app. Call
// disconnectSocket() when leaving a call so the next call starts clean.
export function getSocket(): Socket {
  if (!socket) {
    socket = io(SIGNALING_URL, { autoConnect: false });
  }
  return socket;
}

export function disconnectSocket(): void {
  socket?.disconnect();
  socket = null;
}
