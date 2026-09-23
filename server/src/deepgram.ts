import { DeepgramClient } from "@deepgram/sdk";

if (!process.env.DEEPGRAM_API_KEY) {
  console.warn("DEEPGRAM_API_KEY is not set — live transcription will not work.");
}

// Reads DEEPGRAM_API_KEY from the environment automatically.
const deepgram = new DeepgramClient();

export interface TranscriptResult {
  text: string;
  isFinal: boolean;
}

export interface DeepgramSession {
  sendAudio(chunk: ArrayBuffer | Buffer): void;
  close(): void;
}

export async function openDeepgramSession(
  onTranscript: (result: TranscriptResult) => void,
  onError: (error: Error) => void,
): Promise<DeepgramSession> {
  const connection = await deepgram.listen.v1.connect({
    model: "nova-3",
    language: "multi",
    encoding: "linear16",
    sample_rate: 16000,
    channels: 1,
    interim_results: "true",
    smart_format: "true",
    punctuate: "true",
  });

  connection.on("message", (data) => {
    if (data.type !== "Results") return;
    const transcript = data.channel.alternatives[0]?.transcript ?? "";
    if (!transcript) return;
    onTranscript({ text: transcript, isFinal: Boolean(data.is_final) });
  });

  connection.on("error", (err) => onError(err));

  connection.connect();
  await connection.waitForOpen();

  return {
    sendAudio: (chunk) => connection.sendMedia(chunk),
    close: () => connection.close(),
  };
}
