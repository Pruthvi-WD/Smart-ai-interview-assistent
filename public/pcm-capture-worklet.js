/**
 * Off-main-thread AudioWorkletProcessor that batches mono mic audio into
 * low-latency (~64ms at 16kHz–48kHz) Float32 frames and posts them to the main thread.
 */
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._chunkSize = Math.max(512, Math.round(sampleRate * 0.064));
    this._buffer = new Float32Array(this._chunkSize);
    this._offset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const channel = input[0];
    if (!channel || channel.length === 0) return true;

    let readIndex = 0;
    while (readIndex < channel.length) {
      const remainingSpace = this._chunkSize - this._offset;
      const toCopy = Math.min(remainingSpace, channel.length - readIndex);
      this._buffer.set(channel.subarray(readIndex, readIndex + toCopy), this._offset);
      this._offset += toCopy;
      readIndex += toCopy;

      if (this._offset >= this._chunkSize) {
        const frame = this._buffer;
        this.port.postMessage(frame, [frame.buffer]);
        this._buffer = new Float32Array(this._chunkSize);
        this._offset = 0;
      }
    }
    return true;
  }
}

registerProcessor("pcm-capture-processor", PcmCaptureProcessor);
