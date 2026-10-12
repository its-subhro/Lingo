// Fixed room: this app is built for exactly two known people, so there's no
// lobby/room-code flow — both sides just join the same room on load.
export const ROOM_ID = "lingo-call";

const SIGNALING_URL = process.env.SIGNALING_URL ?? "http://localhost:4000";

const STUN_FALLBACK: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];

let iceServers: RTCIceServer[] = STUN_FALLBACK;

// Fetches STUN/TURN servers from the backend (which holds the Metered key).
// Must finish before the first createPeerConnection(); on any failure the
// call still works with STUN only, just without the relay fallback.
export async function loadIceServers(): Promise<void> {
  try {
    const res = await fetch(`${SIGNALING_URL}/ice-servers`);
    if (!res.ok) throw new Error(`status ${res.status}`);
    const servers = (await res.json()) as RTCIceServer[];
    if (Array.isArray(servers) && servers.length > 0) {
      iceServers = [...STUN_FALLBACK, ...servers];
    }
  } catch (err) {
    console.warn("Could not load TURN servers, falling back to STUN only:", err);
  }
}

export function createPeerConnection(): RTCPeerConnection {
  return new RTCPeerConnection({ iceServers });
}

// Metered's free tier is a small monthly GB quota, and relayed video is what
// eats it. When the selected path goes through a TURN relay, cap outgoing
// video; direct (free) connections are left at full quality. Audio is cheap
// and is never touched.
const RELAYED_VIDEO_MAX_BITRATE = 300_000; // bits per second

export async function capVideoIfRelayed(pc: RTCPeerConnection): Promise<void> {
  const stats = await pc.getStats();
  let selectedPairId: string | undefined;
  stats.forEach((report) => {
    if (report.type === "transport" && report.selectedCandidatePairId) {
      selectedPairId = report.selectedCandidatePairId;
    }
  });
  if (!selectedPairId) return;

  const pair = stats.get(selectedPairId);
  const local = pair && stats.get(pair.localCandidateId);
  const remote = pair && stats.get(pair.remoteCandidateId);
  const relayed = local?.candidateType === "relay" || remote?.candidateType === "relay";
  if (!relayed) return;

  for (const sender of pc.getSenders()) {
    if (sender.track?.kind !== "video") continue;
    const params = sender.getParameters();
    if (!params.encodings?.length) params.encodings = [{}];
    params.encodings[0].maxBitrate = RELAYED_VIDEO_MAX_BITRATE;
    await sender.setParameters(params).catch(() => {});
  }
}
