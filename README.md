# Lingo

Private 1:1 video call with live speech translation captions.

## Structure

- `web/` — Next.js frontend (deploy to Vercel)
- `server/` — Node + Socket.io signaling server (deploy to Railway/Render — needs a persistent process, not serverless)

## Local development

### 1. Signaling server

```bash
cd server
cp .env.example .env
npm install
npm run dev
```

Runs on `http://localhost:4000` by default. Add your Deepgram, Groq and LiveKit keys to `server/.env` (see `server/.env.example`) — all gitignored and never sent to the frontend.

### 2. Frontend

```bash
cd web
cp .env.local.example .env.local
npm install
npm run dev
```

Runs on `http://localhost:3000`.

### 3. Test the call

Open `http://localhost:3000` in two separate browser tabs (or one normal + one incognito window, since a fixed room is used), click "Join call" in both, and allow mic access. Each tab shows a language setup modal on join — the first tab picks the language it'll speak and the language it wants translations shown in; the second tab is told what language the first will speak and just picks its own translation-reading language. Once both submit, you should see and hear each other and see the other person's speech translated live below their video. Resize the window below ~768px to see the mobile layout (full-bleed remote video + camera PiP, toggle row below the status bar, 4 controls); above that you get the desktop layout (side-by-side video tiles, inline toggle, 5th screen-share control).

## Phases

- **Phase 1**: 1:1 video/audio call through LiveKit Cloud (Socket.io for matching, captions and chat). ✅
- **Phase 2**: Live speech-to-text via Deepgram (own transcript was dev-only, since replaced by the caption card). ✅
- **Phase 3**: Cross-translate finalized transcripts via Groq (gpt-oss-20b, then gpt-oss-120b, then Qwen as the last fallback), shown as two-line caption cards on the other person's screen. ✅
- **Phase 4**: Independent captions/translation toggles, responsive mobile/desktop UI, screen share, error handling. ✅
- **Text chat**: translated chat panel (chat icon in the controls), same translation/language-prefs pipeline as the captions — original + translated line for received messages, unread indicator when closed. ✅
