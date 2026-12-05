// 応答音声(PCM 24kHz の Float32)を順にためて再生する AudioWorklet。
// "push" で追加し、"clear" で破棄する(割り込み時にキューを空にする)。
// AudioContext の sampleRate が 24kHz でない場合は、線形補間で合わせる。
// lib/live/worklets.test.ts でこのファイルを直接読み込んでテストする。

class PcmPlaybackProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.sourceRate = opts.sourceRate || 24000;
    this.step = this.sourceRate / sampleRate; // 出力 1 サンプルあたりの入力の進み
    this.queue = []; // Float32Array の列
    this.index = 0; // 先頭チャンク内の読み取り位置(小数)
    this.port.onmessage = (e) => {
      const msg = e.data;
      if (msg.type === "push") this.queue.push(msg.samples);
      else if (msg.type === "clear") {
        this.queue = [];
        this.index = 0;
      }
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0][0];
    for (let i = 0; i < out.length; i++) {
      const head = this.queue[0];
      if (!head) {
        out[i] = 0;
        continue;
      }
      const pos = Math.floor(this.index);
      const next =
        pos + 1 < head.length ? head[pos + 1] : this.queue[1] ? this.queue[1][0] : head[pos];
      const frac = this.index - pos;
      out[i] = head[pos] + (next - head[pos]) * frac;
      this.index += this.step;
      while (this.queue[0] && this.index >= this.queue[0].length) {
        this.index -= this.queue[0].length;
        this.queue.shift();
      }
    }
    // 出力のチャンネルが複数なら複製する
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    return true;
  }
}

registerProcessor("pcm-playback", PcmPlaybackProcessor);
