const packetLength = 256;

class MicCapture extends AudioWorkletProcessor {
  packet = new Float32Array(packetLength);
  used = 0;

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (const sample of input) {
      this.packet[this.used++] = sample;
      if (this.used === this.packet.length) {
        this.port.postMessage(this.packet.buffer, [this.packet.buffer]);
        this.packet = new Float32Array(packetLength);
        this.used = 0;
      }
    }
    return true;
  }
}

class MicPlayback extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    this.startSize = processorOptions.usb ? 512 : 2048;
    this.queue = new Float32Array(processorOptions.usb ? 1536 : 6144);
    this.read = 0;
    this.size = 0;
    this.playing = false;
    this.peak = 0;
    this.frames = 0;
    this.port.onmessage = ({ data }) => {
      if (data === 'reset') {
        this.size = 0;
        this.playing = false;
        this.peak = 0;
        return;
      }
      const samples = new Float32Array(data);
      if (this.size + samples.length > this.queue.length) {
        const drop = this.size - this.startSize;
        this.read = (this.read + drop) % this.queue.length;
        this.size -= drop;
      }
      let write = (this.read + this.size) % this.queue.length;
      for (const sample of samples) {
        this.queue[write] = sample;
        write = (write + 1) % this.queue.length;
      }
      this.size += samples.length;
    };
  }

  process(_inputs, outputs) {
    const output = outputs[0][0];
    if (!this.playing && this.size >= this.startSize) this.playing = true;
    if (this.playing && this.size >= output.length) {
      for (let index = 0; index < output.length; index++) {
        output[index] = this.queue[this.read];
        this.peak = Math.max(this.peak, Math.abs(output[index]));
        this.read = (this.read + 1) % this.queue.length;
      }
      this.size -= output.length;
    } else {
      this.playing = false;
    }
    this.frames += output.length;
    if (this.frames >= sampleRate / 12) {
      this.port.postMessage(Math.min(1, this.peak));
      this.frames = 0;
      this.peak = 0;
    }
    return true;
  }
}

registerProcessor('mic-capture', MicCapture);
registerProcessor('mic-playback', MicPlayback);
