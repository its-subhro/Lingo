// Fixed room: this app is built for exactly two known people, so there's no
// lobby/room-code flow — both sides just join the same room on load. The
// same id names the signaling room and the LiveKit room.
export const ROOM_ID = "lingo-call";
