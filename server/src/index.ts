import "dotenv/config";
import http from "node:http";
import express from "express";
import cors from "cors";
import { Server } from "socket.io";
import { registerSignalingHandlers } from "./signaling.js";

const PORT = process.env.PORT ? Number(process.env.PORT) : 4000;
const CORS_ORIGIN = process.env.CORS_ORIGIN ?? "http://localhost:3000";

const app = express();
app.use(cors({ origin: CORS_ORIGIN }));
// Simple liveness check for deploy health monitoring.
app.get("/health", (_req, res) => res.json({ ok: true }));

// Hands the browser TURN credentials from Metered. The API key stays on the
// server; the client only ever sees the short-lived ICE server list.
app.get("/ice-servers", async (_req, res) => {
  const { METERED_APP, METERED_API_KEY } = process.env;
  if (!METERED_APP || !METERED_API_KEY) {
    res.status(503).json({ error: "TURN is not configured" });
    return;
  }
  try {
    // Accept either "yourname" or the full "yourname.metered.live".
    const host = METERED_APP.includes(".") ? METERED_APP : `${METERED_APP}.metered.live`;
    const url = `https://${host}/api/v1/turn/credentials?apiKey=${encodeURIComponent(METERED_API_KEY)}`;
    const upstream = await fetch(url);
    if (!upstream.ok) throw new Error(`Metered responded ${upstream.status}`);
    res.set("Cache-Control", "no-store");
    res.json(await upstream.json());
  } catch (err) {
    console.error("Failed to fetch TURN credentials:", err);
    res.status(502).json({ error: "Could not fetch TURN credentials" });
  }
});

const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: { origin: CORS_ORIGIN },
});

io.on("connection", (socket) => {
  registerSignalingHandlers(io, socket);
});

httpServer.listen(PORT, () => {
  console.log(`Signaling server listening on port ${PORT}`);
});
