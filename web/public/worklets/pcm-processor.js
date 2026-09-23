// Runs on the audio rendering thread. Buffers incoming 128-sample render
// quanta and posts them to the main thread in slightly larger batches, to
// keep the postMessage traffic reasonable.
const BATCH_SIZE = 2048;

class PCMProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = new Float32Array(BATCH_SIZE);
    this._offset = 0;
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;

    for (let i = 0; i < input.length; i++) {
      this._buffer[this._offset++] = input[i];
      if (this._offset === BATCH_SIZE) {
        this.port.postMessage(this._buffer.slice(0));
        this._offset = 0;
      }
    }

    return true;
  }
}

registerProcessor("pcm-processor", PCMProcessor);
