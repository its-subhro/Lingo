// Fixed room: this app is built for exactly two known people, so there's no
// lobby/room-code flow — both sides just join the same room on load.
export const ROOM_ID = "lingo-call";

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
];

export function createPeerConnection(): RTCPeerConnection {
  return new RTCPeerConnection({ iceServers: ICE_SERVERS });
  
}
