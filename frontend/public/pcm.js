class PCM extends AudioWorkletProcessor {
  buffer = new Int16Array(1600);
  i = 0;
  process(inputs) {
    for (const v of inputs[0]?.[0] || []) {
      this.buffer[this.i++] = Math.max(-1, Math.min(1, v)) * 32767;
      if (this.i === 1600) {
        this.port.postMessage(this.buffer);
        this.i = 0;
      }
    }
    return true;
  }
}
registerProcessor("pcm", PCM);
