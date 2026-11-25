import type { Server, Socket } from "socket.io";
import { AccessToken } from "livekit-server-sdk";
import { openDeepgramSession, type DeepgramSession } from "./deepgram.js";
import { translateText } from "./translate.js";

const MAX_PEERS_PER_ROOM = 2;

interface JoinRoomPayload {
  roomId: string;
}

interface LanguagePrefs {
  spoken: string; // the language this user speaks
  translation: string; // the language this user wants the OTHER person's captions translated into
}

// roomId -> set of socket ids currently in that room
const rooms = new Map<string, Set<string>>();

// socket id -> its own Deepgram live-transcription session. One per
// connected user; runs continuously once started, independent of any
// caption/translation UI toggles.
const transcriptionSessions = new Map<string, DeepgramSession>();

// socket id -> the language preferences that socket chose at call setup.
const languagePrefs = new Map<string, LanguagePrefs>();

function getRoomSize(roomId: string): number {
  return rooms.get(roomId)?.size ?? 0;
}

function getPeerSocketId(roomId: string, socketId: string): string | undefined {
  const room = rooms.get(roomId);
  if (!room) return undefined;
  for (const id of room) {
    if (id !== socketId) return id;
  }
  return undefined;
}

export function registerSignalingHandlers(io: Server, socket: Socket): void {
  socket.on("join-room", ({ roomId }: JoinRoomPayload) => {
    if (!roomId) return;

    const currentSize = getRoomSize(roomId);
    if (currentSize >= MAX_PEERS_PER_ROOM) {
      socket.emit("room-full");
      return;
    }

    socket.join(roomId);
    if (!rooms.has(roomId)) rooms.set(roomId, new Set());
    rooms.get(roomId)!.add(socket.id);
    socket.data.roomId = roomId;

    const roomSize = getRoomSize(roomId);
    const peerId = getPeerSocketId(roomId, socket.id);
    const peerLanguage = peerId ? (languagePrefs.get(peerId) ?? null) : null;
    socket.emit("joined-room", { roomSize, peerLanguage });

    // Tell the peer already in the room that someone new arrived.
    if (roomSize === MAX_PEERS_PER_ROOM) {
      socket.to(roomId).emit("peer-joined");
    }
  });

  socket.on("set-language", ({ spoken, translation }: LanguagePrefs) => {
    if (!spoken || !translation) return;
    languagePrefs.set(socket.id, { spoken, translation });
  });

  // Media no longer flows peer-to-peer: both users connect to LiveKit Cloud.
  // The server only vouches for who may join which LiveKit room, by issuing a
  // short-lived token — and only to a socket that is a member of that room
  // here, so nobody can obtain a token for a call they weren't matched into.
  socket.on("request-livekit-token", async ({ identity }: { identity?: string } = {}) => {
    const roomId = socket.data.roomId as string | undefined;
    if (!roomId || !rooms.get(roomId)?.has(socket.id)) return;

    const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
    if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
      console.error("LiveKit is not configured (LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET).");
      socket.emit("livekit-error", { message: "Call service is not configured." });
      return;
    }

    // A stable per-tab identity lets a re-join replace its own stale session
    // in LiveKit instead of showing up as a second participant.
    const participantId =
      typeof identity === "string" && /^[\w-]{1,64}$/.test(identity) ? identity : socket.id;

    try {
      const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
        identity: participantId,
        ttl: "10m",
      });
      token.addGrant({
        roomJoin: true,
        room: roomId,
        canPublish: true,
        canSubscribe: true,
        canPublishData: false,
      });
      socket.emit("livekit-token", { token: await token.toJwt(), url: LIVEKIT_URL });
    } catch (error) {
      console.error(`Failed to create LiveKit token for socket ${socket.id}:`, error);
      socket.emit("livekit-error", { message: "Could not start the call connection." });
    }
  });

  socket.on("start-transcription", async () => {
    if (transcriptionSessions.has(socket.id)) return;

    try {
      const session = await openDeepgramSession(
        (result) => {
          if (result.isFinal) {
            void forwardTranslatedTranscript(io, socket, result.text);
          }
        },
        (error) => {
          console.error(`Deepgram error for socket ${socket.id}:`, error);
          socket.emit("pipeline-error", { message: "Live captions temporarily unavailable." });
        },
      );
      transcriptionSessions.set(socket.id, session);
    } catch (error) {
      console.error(`Failed to open Deepgram session for socket ${socket.id}:`, error);
      socket.emit("pipeline-error", { message: "Live captions temporarily unavailable." });
    }
  });

  socket.on("audio-chunk", (chunk: ArrayBuffer) => {
    transcriptionSessions.get(socket.id)?.sendAudio(chunk);
  });

  socket.on("chat-message", async ({ text }: { text: string }) => {
    if (!text?.trim()) return;

    const roomId = socket.data.roomId as string | undefined;
    if (!roomId) return;
    const peerId = getPeerSocketId(roomId, socket.id);
    if (!peerId) return;

    const peerPrefs = languagePrefs.get(peerId);
    let translated = text;
    if (peerPrefs) {
      try {
        translated = await translateText(
          text,
          languagePrefs.get(socket.id)?.spoken ?? "",
          peerPrefs.translation,
        );
      } catch (error) {
        console.error(`Translation failed for chat message from ${socket.id}:`, error);
        socket.emit("pipeline-error", { message: "Message translation unavailable — sent as-is." });
      }
    }

    io.to(peerId).emit("chat-message", { original: text, translated });
  });

  socket.on("disconnect", () => {
    transcriptionSessions.get(socket.id)?.close();
    transcriptionSessions.delete(socket.id);
    languagePrefs.delete(socket.id);

    const roomId = socket.data.roomId as string | undefined;
    if (!roomId) return;

    const room = rooms.get(roomId);
    room?.delete(socket.id);
    if (room && room.size === 0) rooms.delete(roomId);

    socket.to(roomId).emit("peer-left");
  });
}

// Translates a finalized transcript into the peer's chosen language and
// forwards both the original and translated text to them. Silently skips if
// there's no peer yet, or the peer hasn't chosen a language yet — the
// transcript is simply not forwarded that round; nothing is queued or
// retried, since the next finalized segment will try again moments later.
async function forwardTranslatedTranscript(
  io: Server,
  socket: Socket,
  text: string,
): Promise<void> {
  const roomId = socket.data.roomId as string | undefined;
  if (!roomId) return;

  const peerId = getPeerSocketId(roomId, socket.id);
  if (!peerId) return;

  const peerPrefs = languagePrefs.get(peerId);
  if (!peerPrefs) return;

  try {
    const translated = await translateText(
      text,
      languagePrefs.get(socket.id)?.spoken ?? "",
      peerPrefs.translation,
    );
    io.to(peerId).emit("peer-transcript", { original: text, translated });
  } catch (error) {
    console.error(`Translation failed for socket ${socket.id}:`, error);
    // Both providers failed: still show what was said, untranslated.
    io.to(peerId).emit("peer-transcript", { original: text, translated: text });
    socket.emit("pipeline-error", { message: "Translation temporarily unavailable." });
  }
}
