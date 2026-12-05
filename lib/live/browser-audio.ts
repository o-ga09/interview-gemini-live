import { type AudioIO } from "./live-session";
import { LiveError } from "./live-error";
import { INPUT_SAMPLE_RATE, OUTPUT_SAMPLE_RATE } from "./protocol";
import { bytesToFloat32 } from "./pcm";

const CAPTURE_WORKLET = "/audio/capture-worklet.js";
const PLAYBACK_WORKLET = "/audio/playback-worklet.js";

/**
 * ブラウザの AudioIO(マイク入力 = AudioWorklet で PCM 16kHz、再生 = AudioWorklet で PCM 24kHz)。
 * AudioContext は面接を開始する操作(クリック)の直後に作る(自動再生の制限のため)。
 */
export function createBrowserAudio(): AudioIO {
  let stream: MediaStream | null = null;
  let captureCtx: AudioContext | null = null;
  let playbackCtx: AudioContext | null = null;
  let playback: AudioWorkletNode | null = null;
  let paused = false;

  return {
    async start(onChunk, onMicEnded) {
      if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === "undefined") {
        throw new LiveError("unsupported");
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (e) {
        const name = e instanceof DOMException ? e.name : "";
        throw new LiveError(
          name === "NotFoundError" || name === "OverconstrainedError"
            ? "mic-unavailable"
            : "mic-denied",
        );
      }
      // マイクが途中で外れたら(例: USB マイクを抜いた)知らせる
      for (const t of stream.getAudioTracks()) t.addEventListener("ended", onMicEnded);
      captureCtx = new AudioContext({ sampleRate: INPUT_SAMPLE_RATE });
      playbackCtx = new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE });
      await Promise.all([
        captureCtx.audioWorklet.addModule(CAPTURE_WORKLET),
        playbackCtx.audioWorklet.addModule(PLAYBACK_WORKLET),
      ]);

      const capture = new AudioWorkletNode(captureCtx, "pcm-capture", {
        processorOptions: { targetRate: INPUT_SAMPLE_RATE },
      });
      capture.port.onmessage = (e: MessageEvent<ArrayBuffer>) => onChunk(new Int16Array(e.data));
      captureCtx.createMediaStreamSource(stream).connect(capture);

      playback = new AudioWorkletNode(playbackCtx, "pcm-playback", {
        outputChannelCount: [1],
        processorOptions: { sourceRate: OUTPUT_SAMPLE_RATE },
      });
      playback.connect(playbackCtx.destination);
      await Promise.all([captureCtx.resume(), playbackCtx.resume()]);
    },
    play(pcm) {
      if (!playback) return;
      const samples = bytesToFloat32(pcm);
      playback.port.postMessage({ type: "push", samples }, [samples.buffer]);
    },
    clearPlayback() {
      playback?.port.postMessage({ type: "clear" });
    },
    setMicEnabled(enabled) {
      for (const t of stream?.getAudioTracks() ?? []) t.enabled = enabled;
    },
    setPaused(next) {
      paused = next;
      if (!playbackCtx) return;
      void (paused ? playbackCtx.suspend() : playbackCtx.resume());
    },
    close() {
      for (const t of stream?.getTracks() ?? []) t.stop();
      stream = null;
      playback?.disconnect();
      playback = null;
      void captureCtx?.close();
      void playbackCtx?.close();
      captureCtx = playbackCtx = null;
    },
  };
}
