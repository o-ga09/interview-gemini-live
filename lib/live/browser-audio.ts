import { type AudioIO } from "./live-session";
import { LiveError } from "./live-error";
import { INPUT_SAMPLE_RATE, OUTPUT_SAMPLE_RATE } from "./protocol";
import { bytesToFloat32 } from "./pcm";
import { pickRecordingType } from "../recording";

const CAPTURE_WORKLET = "/audio/capture-worklet.js";
const PLAYBACK_WORKLET = "/audio/playback-worklet.js";

/**
 * ブラウザの AudioIO(マイク入力 = AudioWorklet で PCM 16kHz、再生 = AudioWorklet で PCM 24kHz)。
 * AudioContext は面接を開始する操作(クリック)の直後に作る(自動再生の制限のため)。
 */
export function createBrowserAudio(options: { record?: boolean } = {}): AudioIO {
  let stream: MediaStream | null = null;
  let captureCtx: AudioContext | null = null;
  let playbackCtx: AudioContext | null = null;
  let playback: AudioWorkletNode | null = null;
  let paused = false;
  let recorder: MediaRecorder | null = null;
  let chunks: Blob[] = [];

  /** あなたの声と面接官の声を 1 本に混ぜて録音する(再生側の AudioContext に、マイクと再生音を集める)。 */
  function startRecorder(ctx: AudioContext, playbackNode: AudioWorkletNode, mic: MediaStream) {
    const mime =
      typeof MediaRecorder === "undefined"
        ? null
        : pickRecordingType((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) return;
    const mixed = ctx.createMediaStreamDestination();
    playbackNode.connect(mixed);
    ctx.createMediaStreamSource(mic).connect(mixed);
    chunks = [];
    recorder = new MediaRecorder(mixed.stream, { mimeType: mime });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.start(1000);
  }

  /** 録音を止めて、録音した音声を返す。録音していなければ null。 */
  function finishRecorder(): Promise<Blob | null> {
    const r = recorder;
    recorder = null;
    if (!r || r.state === "inactive") return Promise.resolve(null);
    return new Promise((resolve) => {
      r.onstop = () => {
        const blob = new Blob(chunks, { type: r.mimeType });
        chunks = [];
        resolve(blob.size > 0 ? blob : null);
      };
      r.stop();
    });
  }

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
      if (options.record) startRecorder(playbackCtx, playback, stream);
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
      if (recorder?.state === "recording" && next) recorder.pause();
      else if (recorder?.state === "paused" && !next) recorder.resume();
      if (!playbackCtx) return;
      void (paused ? playbackCtx.suspend() : playbackCtx.resume());
    },
    stopRecording() {
      return finishRecorder();
    },
    close() {
      void finishRecorder();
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
