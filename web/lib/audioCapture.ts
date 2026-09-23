// Captures raw PCM audio from a mic MediaStream for the server-side
// transcription pipeline. Runs independently of the WebRTC call itself
// (which sends its own, separately-encoded audio peer-to-peer) — this path
// only exists to feed audio to Deepgram via the server.

const TARGET_SAMPLE_RATE = 16000; // must match the server's Deepgram config
const CHUNK_INTERVAL_MS = 250;

export interface AudioCapture {
  stop(): void;
}

export async function startAudioCapture(
  stream: MediaStream,
  onChunk: (pcm: ArrayBuffer) => void,
): Promise<AudioCapture> {
  const audioContext = new AudioContext();
  await audioContext.audioWorklet.addModule("/worklets/pcm-processor.js");

  const source = audioContext.createMediaStreamSource(stream);
  const workletNode = new AudioWorkletNode(audioContext, "pcm-processor");

  let pending: Float32Array[] = [];

  workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
    pending.push(event.data);
  };

  // Not connected to audioContext.destination — we don't want to play our
  // own mic back to ourselves.
  source.connect(workletNode);

  const flushInterval = setInterval(() => {
    if (pending.length === 0) return;
    const merged = mergeFloat32(pending);
    pending = [];

    const resampled = downsample(merged, audioContext.sampleRate, TARGET_SAMPLE_RATE);
    const pcm16 = floatTo16BitPCM(resampled);
    onChunk(pcm16.buffer as ArrayBuffer);
  }, CHUNK_INTERVAL_MS);

  return {
    stop: () => {
      clearInterval(flushInterval);
      workletNode.port.onmessage = null;
      source.disconnect();
      workletNode.disconnect();
      void audioContext.close();
    },
  };
}

function mergeFloat32(chunks: Float32Array[]): Float32Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

// Simple linear-interpolation resampler — good enough for speech, and
// avoids relying on the AudioContext's native sample rate matching Deepgram's
// expected rate (which varies by browser/OS and isn't reliably settable).
function downsample(input: Float32Array, sourceRate: number, targetRate: number): Float32Array {
  if (sourceRate === targetRate) return input;

  const ratio = sourceRate / targetRate;
  const outputLength = Math.floor(input.length / ratio);
  const output = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const srcIndex = i * ratio;
    const srcIndexFloor = Math.floor(srcIndex);
    const srcIndexCeil = Math.min(srcIndexFloor + 1, input.length - 1);
    const frac = srcIndex - srcIndexFloor;
    output[i] = input[srcIndexFloor] * (1 - frac) + input[srcIndexCeil] * frac;
  }

  return output;
}

function floatTo16BitPCM(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    output[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return output;
}
