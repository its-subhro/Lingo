"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ConnectionState,
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
} from "livekit-client";
import { VideoTile } from "@/components/VideoTile";
import { CallControls } from "@/components/CallControls";
import { StatusBar } from "@/components/StatusBar";
import { CaptionCard } from "@/components/CaptionCard";
import { ErrorBanner } from "@/components/ErrorBanner";
import { LanguageSetupModal, type LanguagePrefs } from "@/components/LanguageSetupModal";
import { ChatPanel, type ChatMessage } from "@/components/ChatPanel";
import { getSocket, disconnectSocket } from "@/lib/socket";
import { ROOM_ID } from "@/lib/call";
import { startAudioCapture, type AudioCapture } from "@/lib/audioCapture";

interface JoinedRoomEvent {
  roomSize: number;
  peerLanguage: LanguagePrefs | null;
}

interface PeerTranscriptEvent {
  original: string;
  translated: string;
}

interface PipelineErrorEvent {
  message: string;
}

interface ChatMessageEvent {
  original: string;
  translated: string;
}

interface LiveKitTokenEvent {
  token: string;
  url: string;
}

type CallStatus =
  | "requesting-media"
  | "media-denied"
  | "waiting-for-peer"
  | "connecting"
  | "connected"
  | "room-full";

const PIPELINE_ERROR_DISPLAY_MS = 6000;
const LIVEKIT_RETRY_MS = 3000;
const INTERRUPTED_MESSAGE = "Connection interrupted — trying to reconnect…";

export default function CallPage() {
  const router = useRouter();
  const [status, setStatus] = useState<CallStatus>("requesting-media");
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(false);
  const [remoteHasVideo, setRemoteHasVideo] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [showTranslation, setShowTranslation] = useState(true);
  const [showLanguageModal, setShowLanguageModal] = useState(false);
  const [peerSpokenAtJoin, setPeerSpokenAtJoin] = useState<string | null>(null);
  const [myLanguage, setMyLanguage] = useState<LanguagePrefs | null>(null);
  const [peerCaption, setPeerCaption] = useState<PeerTranscriptEvent | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [connectionBanner, setConnectionBanner] = useState<string | null>(null);
  const [pipelineBanner, setPipelineBanner] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [hasUnreadChat, setHasUnreadChat] = useState(false);

  // The call itself runs through LiveKit Cloud; the socket is only used for
  // matching, captions, chat and asking the server for a LiveKit token.
  const roomRef = useRef<Room | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const audioCaptureRef = useRef<AudioCapture | null>(null);
  const connectedAtRef = useRef<number | null>(null);
  const pipelineBannerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatOpenRef = useRef(false);
  const myLanguageRef = useRef<LanguagePrefs | null>(null);
  const cameraOnRef = useRef(false);
  // Stable per-tab id, so re-joining LiveKit replaces our own stale session
  // instead of appearing as a second participant.
  const identityRef = useRef<string>("");

  useEffect(() => {
    chatOpenRef.current = chatOpen;
    if (chatOpen) setHasUnreadChat(false);
  }, [chatOpen]);

  const showPipelineError = useCallback((message: string) => {
    setPipelineBanner(message);
    if (pipelineBannerTimeoutRef.current) clearTimeout(pipelineBannerTimeoutRef.current);
    pipelineBannerTimeoutRef.current = setTimeout(
      () => setPipelineBanner(null),
      PIPELINE_ERROR_DISPLAY_MS,
    );
  }, []);

  useEffect(() => {
    let cancelled = false;
    // Set when our socket reconnected and we're re-joining the room.
    let rejoining = false;
    let rejoinRetries = 0;
    // True when we are the one ending the LiveKit session (unmount).
    let leaving = false;
    let lkRetryTimer: ReturnType<typeof setTimeout> | null = null;
    let remoteKey = "";

    if (!identityRef.current) identityRef.current = crypto.randomUUID();

    // Rebuilds what we show for the other person from LiveKit's state. Called
    // on every event that can change it, so the UI never drifts from the room.
    function syncRemote(room: Room) {
      const remote = Array.from(room.remoteParticipants.values())[0];
      if (!remote) {
        remoteKey = "";
        setRemoteStream(null);
        setRemoteHasVideo(false);
        setPeerCaption(null);
        setStatus((s) => (s === "connected" || s === "connecting" ? "waiting-for-peer" : s));
        return;
      }

      const tracks: MediaStreamTrack[] = [];
      let hasAudio = false;
      let hasVideo = false;
      remote.trackPublications.forEach((pub) => {
        if (!pub.track || !pub.isSubscribed) return;
        if (pub.kind === Track.Kind.Video) {
          if (pub.isMuted) return;
          hasVideo = true;
        } else {
          hasAudio = true;
        }
        tracks.push(pub.track.mediaStreamTrack);
      });

      setRemoteHasVideo(hasVideo);
      const key = tracks.map((t) => t.id).join("|");
      if (key !== remoteKey) {
        remoteKey = key;
        setRemoteStream(tracks.length > 0 ? new MediaStream(tracks) : null);
      }

      if (hasAudio || hasVideo) {
        setStatus((s) => (s === "room-full" || s === "media-denied" ? s : "connected"));
        if (connectedAtRef.current === null) connectedAtRef.current = Date.now();
      } else {
        setStatus((s) => (s === "waiting-for-peer" || s === "connected" ? "connecting" : s));
      }
    }

    function ensureRoom(): Room {
      if (roomRef.current) return roomRef.current;

      const room = new Room({
        // The <video> element is fed from a MediaStream rather than attached
        // through LiveKit, so don't let it pause streams it thinks are hidden.
        adaptiveStream: false,
        dynacast: true,
        videoCaptureDefaults: { resolution: VideoPresets.h360 },
        publishDefaults: {
          videoEncoding: { maxBitrate: 600_000, maxFramerate: 24 },
          dtx: true,
          red: true,
        },
      });

      const resync = () => syncRemote(room);
      room
        .on(RoomEvent.ParticipantConnected, resync)
        .on(RoomEvent.ParticipantDisconnected, resync)
        .on(RoomEvent.TrackSubscribed, resync)
        .on(RoomEvent.TrackUnsubscribed, resync)
        .on(RoomEvent.TrackMuted, resync)
        .on(RoomEvent.TrackUnmuted, resync)
        .on(RoomEvent.Reconnecting, () => setConnectionBanner(INTERRUPTED_MESSAGE))
        .on(RoomEvent.Reconnected, () => {
          setConnectionBanner(null);
          resync();
        })
        .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
          resync();
          if (leaving || cancelled) return;
          if (reason === DisconnectReason.DUPLICATE_IDENTITY) {
            setConnectionBanner("This call was opened in another tab.");
            return;
          }
          // LiveKit gave up on its own recovery; start over with a new token.
          setConnectionBanner(INTERRUPTED_MESSAGE);
          scheduleLiveKitRetry();
        });

      roomRef.current = room;
      return room;
    }

    function requestLiveKitToken() {
      const room = roomRef.current;
      if (
        room &&
        (room.state === ConnectionState.Connected || room.state === ConnectionState.Reconnecting)
      ) {
        return;
      }
      getSocket().emit("request-livekit-token", { identity: identityRef.current });
    }

    function scheduleLiveKitRetry() {
      if (lkRetryTimer) clearTimeout(lkRetryTimer);
      lkRetryTimer = setTimeout(() => {
        lkRetryTimer = null;
        if (!cancelled && !leaving) requestLiveKitToken();
      }, LIVEKIT_RETRY_MS);
    }

    async function connectLiveKit({ token, url }: LiveKitTokenEvent) {
      const room = ensureRoom();
      if (room.state === ConnectionState.Connected) return;
      try {
        await room.connect(url, token);
        if (cancelled) return;

        // LiveKit stops any track it publishes when the session ends, so it
        // gets a clone and our own mic stream (which also feeds captions)
        // survives a reconnect.
        const mic = localStreamRef.current?.getAudioTracks()[0];
        if (mic && !room.localParticipant.getTrackPublication(Track.Source.Microphone)) {
          const pub = await room.localParticipant.publishTrack(mic.clone(), {
            source: Track.Source.Microphone,
            name: "microphone",
          });
          if (!mic.enabled) await pub.mute();
        }

        // Rejoining after a drop: the camera was ended with the old session.
        if (cameraOnRef.current) {
          const camPub = await room.localParticipant.setCameraEnabled(true);
          const camTrack = camPub?.track?.mediaStreamTrack;
          if (camTrack) setCameraStream(new MediaStream([camTrack]));
        }

        setConnectionBanner(null);
        syncRemote(room);
      } catch (err) {
        console.warn("LiveKit connect failed:", err);
        if (cancelled) return;
        setConnectionBanner(INTERRUPTED_MESSAGE);
        scheduleLiveKitRetry();
      }
    }

    async function init() {
      let stream: MediaStream;
      try {
        // Camera starts off — this is an audio call by default. The video
        // track is only requested when the user enables the camera toggle.
        stream = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: true,
        });
      } catch {
        if (!cancelled) setStatus("media-denied");
        return;
      }
      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      localStreamRef.current = stream;
      setLocalStream(stream);
      setStatus("waiting-for-peer");

      const socket = getSocket();
      socket.connect();

      // On every (re)connect the server sees a brand-new socket: it has no
      // room membership, no transcription session and no language prefs for
      // us. So redo all of that here. The call itself is unaffected: LiveKit
      // keeps its own connection.
      socket.on("connect", () => {
        if (!roomRef.current || roomRef.current.state === ConnectionState.Connected) {
          setConnectionBanner(null);
        }
        rejoining = roomRef.current !== null;
        socket.emit("start-transcription");
        if (myLanguageRef.current) socket.emit("set-language", myLanguageRef.current);
        socket.emit("join-room", { roomId: ROOM_ID });
      });
      socket.on("disconnect", () =>
        setConnectionBanner("Lost connection to server — trying to reconnect…"),
      );
      socket.on("connect_error", () =>
        setConnectionBanner("Lost connection to server — trying to reconnect…"),
      );

      socket.on("pipeline-error", ({ message }: PipelineErrorEvent) => showPipelineError(message));

      socket.on("livekit-token", (payload: LiveKitTokenEvent) => {
        void connectLiveKit(payload);
      });
      socket.on("livekit-error", ({ message }: PipelineErrorEvent) => {
        setConnectionBanner(message);
        scheduleLiveKitRetry();
      });

      // Transcription runs off your own mic independent of the call
      // connection — no need to wait for a peer to join. (Started from the
      // "connect" handler above; only the mic capture is set up here.)
      const capture = await startAudioCapture(stream, (pcm) => {
        socket.emit("audio-chunk", pcm);
      });
      if (cancelled) {
        capture.stop();
      } else {
        audioCaptureRef.current = capture;
      }

      socket.on("room-full", () => {
        // After a reconnect the server may not have noticed our old socket
        // is gone yet (it can take up to ~45s), so it still counts as a
        // member. Retry for a while instead of declaring the room full.
        if (rejoining && rejoinRetries < 15) {
          rejoinRetries++;
          setTimeout(() => {
            if (!cancelled) socket.emit("join-room", { roomId: ROOM_ID });
          }, 3000);
          return;
        }
        setStatus("room-full");
      });

      socket.on("joined-room", ({ peerLanguage }: JoinedRoomEvent) => {
        rejoining = false;
        rejoinRetries = 0;
        setPeerSpokenAtJoin(peerLanguage?.spoken ?? null);
        // Already picked a language earlier in this call (we just
        // reconnected)? Don't ask again.
        if (!myLanguageRef.current) setShowLanguageModal(true);
        // The server now knows we belong to this room, so it will give us a
        // token for it. A no-op if LiveKit is already connected.
        requestLiveKitToken();
      });

      socket.on("peer-transcript", (event: PeerTranscriptEvent) => setPeerCaption(event));

      socket.on("chat-message", ({ original, translated }: ChatMessageEvent) => {
        setChatMessages((msgs) => [
          ...msgs,
          { id: crypto.randomUUID(), own: false, original, translated },
        ]);
        if (!chatOpenRef.current) setHasUnreadChat(true);
      });

      socket.on("peer-left", () => setPeerCaption(null));

      // join-room itself is emitted from the "connect" handler above.
    }

    init();

    const timer = setInterval(() => {
      if (connectedAtRef.current !== null) {
        setElapsedSeconds(Math.floor((Date.now() - connectedAtRef.current) / 1000));
      }
    }, 1000);

    return () => {
      cancelled = true;
      leaving = true;
      clearInterval(timer);
      if (lkRetryTimer) clearTimeout(lkRetryTimer);
      if (pipelineBannerTimeoutRef.current) clearTimeout(pipelineBannerTimeoutRef.current);
      const socket = getSocket();
      socket.off("connect");
      socket.off("disconnect");
      socket.off("connect_error");
      socket.off("pipeline-error");
      socket.off("livekit-token");
      socket.off("livekit-error");
      socket.off("room-full");
      socket.off("peer-left");
      socket.off("joined-room");
      socket.off("peer-transcript");
      socket.off("chat-message");
      void roomRef.current?.disconnect();
      roomRef.current = null;
      audioCaptureRef.current?.stop();
      audioCaptureRef.current = null;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      disconnectSocket();
    };
  }, [showPipelineError]);

  const toggleMic = () => {
    const next = !micOn;
    // Our own track feeds captions, so it is silenced too: nothing is
    // transcribed while muted. The published clone is muted through LiveKit
    // so the other side sees the state.
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    const pub = roomRef.current?.localParticipant.getTrackPublication(Track.Source.Microphone);
    void (next ? pub?.unmute() : pub?.mute());
    setMicOn(next);
  };

  const toggleCamera = async () => {
    const room = roomRef.current;
    if (!room || room.state !== ConnectionState.Connected) return;

    if (cameraOn) {
      await room.localParticipant.setCameraEnabled(false).catch(() => {});
      cameraOnRef.current = false;
      setCameraStream(null);
      setCameraOn(false);
      return;
    }

    try {
      const pub = await room.localParticipant.setCameraEnabled(true);
      const track = pub?.track?.mediaStreamTrack;
      if (track) setCameraStream(new MediaStream([track]));
      cameraOnRef.current = true;
      setCameraOn(true);
    } catch {
      // Camera permission denied or unavailable — stay in audio-only mode.
    }
  };

  const handleSendMessage = (text: string) => {
    setChatMessages((msgs) => [...msgs, { id: crypto.randomUUID(), own: true, original: text }]);
    getSocket().emit("chat-message", { text });
  };

  const handleLanguageSubmit = (prefs: LanguagePrefs) => {
    setMyLanguage(prefs);
    myLanguageRef.current = prefs;
    setShowLanguageModal(false);
    getSocket().emit("set-language", prefs);
  };

  const endCall = () => router.push("/");

  if (status === "media-denied") {
    return (
      <CenteredMessage>
        Microphone access is required for the call. Please allow permissions
        and reload the page.
      </CenteredMessage>
    );
  }

  if (status === "room-full") {
    return <CenteredMessage>This call already has two people in it.</CenteredMessage>;
  }

  const statusText =
    status === "requesting-media"
      ? "Requesting microphone…"
      : status === "waiting-for-peer"
        ? "Waiting for the other person to join…"
        : status === "connecting"
          ? "Connecting…"
          : "Connected";

  const isSolo = !remoteStream;

  return (
    <main
      style={{
        height: "100vh",
        display: "flex",
        flexDirection: "column",
        padding: "1rem",
        gap: "0.75rem",
      }}
    >
      <StatusBar
        statusText={statusText}
        elapsedSeconds={elapsedSeconds}
        myLanguage={myLanguage}
        showTranslation={showTranslation}
        onToggleTranslation={() => setShowTranslation((v) => !v)}
      />

      {connectionBanner ? (
        <ErrorBanner message={connectionBanner} />
      ) : (
        pipelineBanner && <ErrorBanner message={pipelineBanner} />
      )}

      <div className={`video-stage${isSolo ? " solo" : ""}`}>
        {remoteStream && (
          <VideoTile
            stream={remoteStream}
            showVideo={remoteHasVideo}
            label="Peer"
            className="video-remote"
          />
        )}
        <VideoTile
          stream={cameraStream ?? localStream}
          showVideo={cameraOn}
          muted
          label="You"
          className="video-local"
        />
      </div>

      {peerCaption && (
        <CaptionCard
          original={peerCaption.original}
          translated={peerCaption.translated}
          showCaptions={showCaptions}
          showTranslation={showTranslation}
        />
      )}

      <CallControls
        micOn={micOn}
        cameraOn={cameraOn}
        captionsOn={showCaptions}
        chatOpen={chatOpen}
        hasUnreadChat={hasUnreadChat}
        onToggleMic={toggleMic}
        onToggleCamera={toggleCamera}
        onToggleCaptions={() => setShowCaptions((v) => !v)}
        onToggleChat={() => setChatOpen((v) => !v)}
        onEndCall={endCall}
      />

      {showLanguageModal && (
        <LanguageSetupModal peerSpokenLanguage={peerSpokenAtJoin} onSubmit={handleLanguageSubmit} />
      )}

      {chatOpen && (
        <ChatPanel
          messages={chatMessages}
          onSend={handleSendMessage}
          onClose={() => setChatOpen(false)}
        />
      )}
    </main>
  );
}

function CenteredMessage({ children }: { children: React.ReactNode }) {
  return (
    <main
      style={{
        height: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "2rem",
        textAlign: "center",
      }}
    >
      {children}
    </main>
  );
}
