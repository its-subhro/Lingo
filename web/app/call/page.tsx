"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { VideoTile } from "@/components/VideoTile";
import { CallControls } from "@/components/CallControls";
import { StatusBar } from "@/components/StatusBar";
import { CaptionCard } from "@/components/CaptionCard";
import { ErrorBanner } from "@/components/ErrorBanner";
import { LanguageSetupModal, type LanguagePrefs } from "@/components/LanguageSetupModal";
import { ChatPanel, type ChatMessage } from "@/components/ChatPanel";
import { getSocket, disconnectSocket } from "@/lib/socket";
import { capVideoIfRelayed, createPeerConnection, loadIceServers, ROOM_ID } from "@/lib/webrtc";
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

type CallStatus =
  | "requesting-media"
  | "media-denied"
  | "waiting-for-peer"
  | "connecting"
  | "connected"
  | "room-full";

const PIPELINE_ERROR_DISPLAY_MS = 6000;

export default function CallPage() {
  const router = useRouter();
  const [status, setStatus] = useState<CallStatus>("requesting-media");
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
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

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingIceCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const audioCaptureRef = useRef<AudioCapture | null>(null);
  const connectedAtRef = useRef<number | null>(null);
  const pipelineBannerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatOpenRef = useRef(false);
  // "Perfect negotiation" roles, to resolve glare when both sides renegotiate
  // at once (e.g. both toggle their camera around the same time). The first
  // joiner is impolite (wins collisions, ignores the other's colliding
  // offer); the second joiner is polite (yields — rolls back its own offer
  // and accepts theirs instead). Set once from the initial room-size ack.
  const isPoliteRef = useRef(false);
  const makingOfferRef = useRef(false);
  // True while an incoming offer/answer is being applied. ICE candidates that
  // arrive in that window must be queued: during an ICE restart the *old*
  // remoteDescription still exists, so applying them immediately would be
  // rejected (wrong ufrag) and lost.
  const applyingRemoteRef = useRef(false);
  const myLanguageRef = useRef<LanguagePrefs | null>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearRecoveryTimers = useCallback(() => {
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
    bannerTimerRef.current = null;
    restartTimerRef.current = null;
  }, []);

  // Tears down the current peer connection and all per-connection state, so
  // the next offer starts from a clean slate (used on peer-left and when our
  // own signaling socket reconnects and re-joins the room).
  const resetPeerConnection = useCallback(() => {
    clearRecoveryTimers();
    pcRef.current?.close();
    pcRef.current = null;
    pendingIceCandidatesRef.current = [];
    makingOfferRef.current = false;
    applyingRemoteRef.current = false;
    setRemoteStream(null);
    setRemoteHasVideo(false);
    setPeerCaption(null);
    setConnectionBanner(null);
  }, [clearRecoveryTimers]);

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

  // renegotiate is declared below ensurePeerConnection, so reach it via a ref.
  const renegotiateRef = useRef<(() => Promise<void>) | null>(null);

  const ensurePeerConnection = useCallback(() => {
    if (pcRef.current) return pcRef.current;

    const pc = createPeerConnection();
    const socket = getSocket();

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit("ice-candidate", { roomId: ROOM_ID, data: event.candidate });
      }
    };

    pc.ontrack = (event) => {
      setRemoteStream(event.streams[0] ?? null);
      if (event.track.kind === "video") {
        setRemoteHasVideo(!event.track.muted);
        // A remote track stopping via renegotiation fires "mute" (readyState
        // stays "live", it just stops receiving media) — not "ended", which
        // only fires if the transceiver itself is stopped. Without reacting
        // to this, the <video> element just freezes on the last frame
        // instead of clearing, since browsers don't blank it on their own.
        event.track.addEventListener("mute", () => setRemoteHasVideo(false));
        event.track.addEventListener("unmute", () => setRemoteHasVideo(true));
      }
    };

    // Re-check after every renegotiation too, since turning the camera on
    // creates a new video sender that starts uncapped.
    pc.onsignalingstatechange = () => {
      if (pc.signalingState === "stable" && pc.connectionState === "connected") {
        capVideoIfRelayed(pc).catch(() => {});
      }
    };

    // Keeps trying an ICE restart every 8s until the connection recovers.
    // Only the impolite side restarts, to avoid competing offers; the role is
    // read at fire time since it's assigned per peer connection.
    const attemptIceRestart = () => {
      if (pcRef.current !== pc) return;
      if (pc.connectionState === "connected" || pc.connectionState === "closed") return;
      if (!isPoliteRef.current) {
        pc.restartIce();
        renegotiateRef.current?.().catch(() => {});
      }
      restartTimerRef.current = setTimeout(attemptIceRestart, 8000);
    };

    pc.onconnectionstatechange = () => {
      if (pcRef.current !== pc) return;
      const state = pc.connectionState;
      if (state === "connected") {
        clearRecoveryTimers();
        capVideoIfRelayed(pc).catch(() => {});
        setStatus("connected");
        setConnectionBanner(null);
        if (connectedAtRef.current === null) connectedAtRef.current = Date.now();
      } else if (state === "disconnected" || state === "failed") {
        const message = "Connection interrupted — trying to reconnect…";
        // "disconnected" often heals itself within seconds, so don't flash the
        // banner (or force a restart) immediately; "failed" is definitive.
        if (state === "failed") {
          setConnectionBanner(message);
        } else if (!bannerTimerRef.current) {
          bannerTimerRef.current = setTimeout(() => {
            bannerTimerRef.current = null;
            if (pcRef.current === pc && pc.connectionState !== "connected") {
              setConnectionBanner(message);
            }
          }, 3000);
        }
        if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
        restartTimerRef.current = setTimeout(attemptIceRestart, state === "failed" ? 0 : 4000);
      }
    };

    localStreamRef.current
      ?.getTracks()
      .forEach((track) => pc.addTrack(track, localStreamRef.current!));

    pcRef.current = pc;
    return pc;
  }, [clearRecoveryTimers]);

  // Creates and sends a fresh offer over the existing connection. Used both
  // for the initial handshake and whenever local tracks change later (e.g.
  // the camera is switched on/off), since adding/removing a track requires
  // renegotiating.
  const renegotiate = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc) return;
    try {
      makingOfferRef.current = true;
      const offer = await pc.createOffer();
      // The peer connection's state can shift while createOffer() is
      // in-flight (e.g. an incoming offer just landed) — bail rather than
      // send a now-stale offer.
      if (pc.signalingState !== "stable") return;
      await pc.setLocalDescription(offer);
      getSocket().emit("offer", { roomId: ROOM_ID, data: offer });
    } finally {
      makingOfferRef.current = false;
    }
  }, []);
  renegotiateRef.current = renegotiate;

  // Adds or removes the local video track (pass null to remove) and
  // renegotiates so the peer sees the change.
  const setVideoTrack = useCallback(
    async (newTrack: MediaStreamTrack | null) => {
      const stream = localStreamRef.current;
      if (!stream) return;
      const pc = pcRef.current;

      const existingTrack = stream.getVideoTracks()[0];
      const sender = pc?.getSenders().find((s) => s.track?.kind === "video");

      if (existingTrack) {
        existingTrack.stop();
        stream.removeTrack(existingTrack);
      }
      if (sender) pc?.removeTrack(sender);

      if (newTrack) {
        stream.addTrack(newTrack);
        pc?.addTrack(newTrack, stream);
      }

      await renegotiate();
    },
    [renegotiate],
  );

  useEffect(() => {
    let cancelled = false;
    // Set when our socket reconnected and we're re-joining the room.
    let rejoining = false;
    let rejoinRetries = 0;

    // Drains the queue (including candidates that arrive mid-drain). One bad
    // candidate must not abort the offer/answer handler that called this.
    async function flushPendingIceCandidates(pc: RTCPeerConnection) {
      const queue = pendingIceCandidatesRef.current;
      while (queue.length > 0) {
        const candidate = queue.shift()!;
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (err) {
          console.warn("Failed to add queued ICE candidate:", err);
        }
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

      await loadIceServers();
      if (cancelled) return;

      const socket = getSocket();
      socket.connect();

      // On every (re)connect the server sees a brand-new socket: it has no
      // room membership, no transcription session and no language prefs for
      // us, and the peer was told we left. So redo all of that here.
      let hasConnectedBefore = false;
      socket.on("connect", () => {
        setConnectionBanner(null);
        if (hasConnectedBefore) {
          rejoining = true;
          resetPeerConnection();
          setStatus("waiting-for-peer");
        }
        hasConnectedBefore = true;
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

      // Transcription runs off your own mic independent of the WebRTC call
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

      socket.on("joined-room", ({ roomSize, peerLanguage }: JoinedRoomEvent) => {
        rejoining = false;
        rejoinRetries = 0;
        // Roles are per peer connection: whoever joins an occupied room is
        // polite; the existing member becomes impolite in "peer-joined".
        // (Set from the current room state each time, never left stale.)
        isPoliteRef.current = roomSize === 2;
        setPeerSpokenAtJoin(peerLanguage?.spoken ?? null);
        // Already picked a language earlier in this call (we just
        // reconnected)? Don't ask again.
        if (!myLanguageRef.current) setShowLanguageModal(true);
      });

      socket.on("peer-transcript", (event: PeerTranscriptEvent) => setPeerCaption(event));

      socket.on("chat-message", ({ original, translated }: ChatMessageEvent) => {
        setChatMessages((msgs) => [
          ...msgs,
          { id: crypto.randomUUID(), own: false, original, translated },
        ]);
        if (!chatOpenRef.current) setHasUnreadChat(true);
      });

      socket.on("peer-joined", async () => {
        // A (re)joining peer always starts a fresh connection. Drop any stale
        // one (e.g. we missed a peer-left) and take the impolite role.
        resetPeerConnection();
        isPoliteRef.current = false;
        setStatus("connecting");
        ensurePeerConnection();
        await renegotiate();
      });

      socket.on("offer", async (offer: RTCSessionDescriptionInit) => {
        const pc = ensurePeerConnection();
        // Renegotiation offers (e.g. from a camera toggle) fire this same
        // event on an already-connected call — only show "connecting" for
        // the genuine initial handshake.
        if (pc.connectionState !== "connected") setStatus("connecting");

        // Glare: both sides tried to renegotiate at once. The impolite peer
        // ignores the incoming offer (its own will win); the polite peer
        // rolls back its own in-flight offer and accepts theirs instead.
        const offerCollision = makingOfferRef.current || pc.signalingState !== "stable";
        if (offerCollision && !isPoliteRef.current) return;

        applyingRemoteRef.current = true;
        try {
          if (offerCollision) {
            await pc.setLocalDescription({ type: "rollback" });
          }
          await pc.setRemoteDescription(new RTCSessionDescription(offer));
          await flushPendingIceCandidates(pc);
        } finally {
          applyingRemoteRef.current = false;
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("answer", { roomId: ROOM_ID, data: answer });
      });

      socket.on("answer", async (answer: RTCSessionDescriptionInit) => {
        const pc = ensurePeerConnection();
        // A stale answer can arrive after a rollback (we ignored/rolled back
        // the offer it was replying to) — only apply it if we're actually
        // still waiting on one.
        if (pc.signalingState !== "have-local-offer") return;
        applyingRemoteRef.current = true;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(answer));
          await flushPendingIceCandidates(pc);
        } finally {
          applyingRemoteRef.current = false;
        }
      });

      socket.on("ice-candidate", async (candidate: RTCIceCandidateInit) => {
        const pc = pcRef.current;
        if (pc?.remoteDescription && !applyingRemoteRef.current) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          } catch (err) {
            console.warn("Failed to add ICE candidate:", err);
          }
        } else {
          pendingIceCandidatesRef.current.push(candidate);
        }
      });

      socket.on("peer-left", () => {
        resetPeerConnection();
        setStatus("waiting-for-peer");
      });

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
      clearInterval(timer);
      if (pipelineBannerTimeoutRef.current) clearTimeout(pipelineBannerTimeoutRef.current);
      const socket = getSocket();
      socket.off("connect");
      socket.off("disconnect");
      socket.off("connect_error");
      socket.off("pipeline-error");
      socket.off("room-full");
      socket.off("peer-joined");
      socket.off("offer");
      socket.off("answer");
      socket.off("ice-candidate");
      socket.off("peer-left");
      socket.off("joined-room");
      socket.off("peer-transcript");
      socket.off("chat-message");
      clearRecoveryTimers();
      pcRef.current?.close();
      pcRef.current = null;
      audioCaptureRef.current?.stop();
      audioCaptureRef.current = null;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      disconnectSocket();
    };
  }, [
    ensurePeerConnection,
    renegotiate,
    showPipelineError,
    resetPeerConnection,
    clearRecoveryTimers,
  ]);

  const toggleMic = () => {
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !t.enabled;
    });
    setMicOn((on) => !on);
  };

  const toggleCamera = async () => {
    if (cameraOn) {
      await setVideoTrack(null);
      setCameraOn(false);
      return;
    }

    try {
      const camStream = await navigator.mediaDevices.getUserMedia({ video: true });
      await setVideoTrack(camStream.getVideoTracks()[0]);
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
          stream={localStream}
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
