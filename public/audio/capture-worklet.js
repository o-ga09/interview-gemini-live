// マイク入力を PCM 16bit 16kHz にして、メインスレッドへ一定の長さごとに送る AudioWorklet。
// AudioContext の sampleRate が 16kHz でない場合(Chrome 以外など)でも、線形補間で 16kHz に落とす。
// lib/live/worklets.test.ts でこのファイルを直接読み込んでテストする。

class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.targetRate = opts.targetRate || 16000;
    // 1 チャンクの長さ(サンプル数)。約 100ms
    this.chunkSize = opts.chunkSize || Math.round(this.targetRate / 10);
    this.ratio = sampleRate / this.targetRate;
    this.position = 0; // 入力側の読み取り位置(小数)
    this.carry = 0; // 前のブロックの最後のサンプル(補間用)
    this.pending = new Int16Array(this.chunkSize);
    this.filled = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    for (let i = 0; i < channel.length; i++) {
      const prev = i === 0 ? this.carry : channel[i - 1];
      const cur = channel[i];
      while (this.position < 1) {
        const v = prev + (cur - prev) * this.position;
        const clamped = Math.max(-1, Math.min(1, v));
        this.pending[this.filled++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
        if (this.filled === this.chunkSize) {
          const out = this.pending;
          this.port.postMessage(out.buffer, [out.buffer]);
          this.pending = new Int16Array(this.chunkSize);
          this.filled = 0;
        }
        this.position += this.ratio;
      }
      this.position -= 1;
    }
    this.carry = channel[channel.length - 1];
    return true;
  }
}

registerProcessor("pcm-capture", PcmCaptureProcessor);
