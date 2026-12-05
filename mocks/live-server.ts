// Gemini Live API(BidiGenerateContentConstrained)を再現したテスト用の WebSocket サーバー。
// 実 API キーなしで、音声クライアント(lib/live)の接続・再接続・GoAway・文字起こしを検証するために使う。
// 起動: `pnpm mock:live`(既定 ws://localhost:8787)。アプリは NEXT_PUBLIC_LIVE_ENDPOINT=ws://localhost:8787 で接続する。
//
// 再現する範囲: access_token の確認、setup → setupComplete、sessionResumptionUpdate(再開ハンドル)、
// ハンドルでの再開、realtimeInput の音声受信、面接官の応答(文字起こしの断片 + 24kHz PCM の音声 + turnComplete)、
// goAway、interrupted。実際の応答内容・音声・VAD・課金は再現しない。
//
// トークンの文字列でシナリオを切り替える(エフェメラルトークンは実際には不透明な文字列):
//   auth_tokens/mock-goaway   最初の接続で goAway を送り、少しして切断する
//   auth_tokens/mock-drop     最初の接続を突然切断する(再開で続けられる)
//   auth_tokens/mock-dropall  接続しても必ずすぐ切断する(再接続が尽きる)
//   auth_tokens/invalid       認証エラーで閉じる
// 画面から使うトークンは固定できないため、`GET /__scenario?name=goaway|drop|dropall` で「次に始まるセッション」のシナリオも指定できる。
import { createServer, type Server } from "node:http";
import { pathToFileURL } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";

export const INTERVIEWER_LINES = [
  "本日はよろしくお願いします。まず、自己紹介と志望動機を簡単にお話しください。",
  "ありがとうございます。決済系で特に力を入れたことは何ですか?",
  "では、これまでで一番成果を出せたプロジェクトについて、あなたの役割を中心に教えてください。",
  "移行で一番苦労した点と、どう乗り越えたかを教えてください。",
];

export const USER_LINES = [
  "よろしくお願いします。バックエンドエンジニアとして 5 年間、決済系のサービスを担当してきました。",
  "障害時の復旧手順を整理し、対応時間を短くしました。",
  "決済基盤の移行です。設計から切り替えまでを主導しました。",
];

export type MockLiveOptions = {
  port?: number;
  /** 1 つの応答の中で、断片を送る間隔(ms) */
  chunkIntervalMs?: number;
  /** ユーザーの発話とみなすまでに受け取る音声チャンク数 */
  chunksPerUserTurn?: number;
  /** 再開(ハンドル付き)の接続で setupComplete を返すまでの待ち(ms)。画面で「再接続中」を確認できるようにする */
  resumeDelayMs?: number;
};

export type MockLiveStats = {
  /** 受け取った setup(再開ハンドルの確認用) */
  setups: Array<{ model: string; handle: string | null; compression: boolean }>;
  audioChunks: number;
  audioStreamEnds: number;
  /** 受け取った音声チャンクの MIME タイプ(重複なし) */
  mimeTypes: string[];
  connections: number;
};

type Scenario = "goaway" | "drop" | "dropall" | null;
type SessionState = {
  handle: string;
  turn: number;
  userChunks: number;
  speaking: boolean;
  scenario: Scenario;
};

const scenarioOfToken = (token: string): Scenario =>
  token === "auth_tokens/mock-goaway"
    ? "goaway"
    : token === "auth_tokens/mock-drop"
      ? "drop"
      : token === "auth_tokens/mock-dropall"
        ? "dropall"
        : null;

export type MockLiveServer = {
  url: string;
  stats: MockLiveStats;
  /** すべての接続を突然切断する(ネットワーク断の再現) */
  dropAll(): void;
  close(): Promise<void>;
};

const OUTPUT_RATE = 24000;

/** 24kHz PCM16 の短い音(440Hz)を Base64 にして返す。 */
function toneBase64(ms: number): string {
  const n = Math.round((OUTPUT_RATE * ms) / 1000);
  const buf = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(
      Math.round(Math.sin((2 * Math.PI * 440 * i) / OUTPUT_RATE) * 0.15 * 0x7fff),
      i * 2,
    );
  }
  return buf.toString("base64");
}

export function startMockLiveServer(opts: MockLiveOptions = {}): Promise<MockLiveServer> {
  const chunkInterval = opts.chunkIntervalMs ?? 30;
  const chunksPerUserTurn = opts.chunksPerUserTurn ?? 4;
  const resumeDelayMs = opts.resumeDelayMs ?? 0;
  const stats: MockLiveStats = {
    setups: [],
    audioChunks: 0,
    audioStreamEnds: 0,
    mimeTypes: [],
    connections: 0,
  };
  const sessions = new Map<string, SessionState>();
  // /__scenario で指定された、次の新しいセッションのシナリオ
  let pendingScenario: Scenario = null;
  const sockets = new Set<WebSocket>();
  let handleSeq = 0;

  const http: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/__scenario") {
      const name = url.searchParams.get("name");
      pendingScenario = name === "goaway" || name === "drop" || name === "dropall" ? name : null;
    }
    res.end("ok");
  });
  const wss = new WebSocketServer({ server: http });

  wss.on("connection", (ws, req) => {
    stats.connections++;
    sockets.add(ws);
    ws.on("close", () => sockets.delete(ws));
    const url = new URL(req.url ?? "/", "http://localhost");
    const token = url.searchParams.get("access_token") ?? "";
    if (token === "" || token === "auth_tokens/invalid") {
      ws.close(1008, "invalid token");
      return;
    }
    let state: SessionState | null = null;

    const send = (msg: unknown) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    };

    const speak = async (text: string) => {
      if (!state) return;
      const s = state;
      s.speaking = true;
      s.turn++; // 割り込まれても 1 ターンとして数える
      const parts = text.match(/.{1,12}/g) ?? [];
      for (const part of parts) {
        if (ws.readyState !== ws.OPEN) return;
        send({
          serverContent: {
            modelTurn: {
              parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: toneBase64(120) } }],
            },
          },
        });
        send({ serverContent: { outputTranscription: { text: part } } });
        await new Promise((r) => setTimeout(r, chunkInterval));
        // 割り込まれたら、残りは送らない
        if (!s.speaking) return;
      }
      send({ serverContent: { generationComplete: true } });
      send({ serverContent: { turnComplete: true } });
      send({ sessionResumptionUpdate: { newHandle: s.handle, resumable: true } });
      s.speaking = false;
      s.userChunks = 0;
    };

    ws.on("message", (raw) => {
      let msg: Record<string, any>;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        ws.close(1007, "invalid json");
        return;
      }

      if (msg.setup) {
        const handle: string | null = msg.setup.sessionResumption?.handle ?? null;
        stats.setups.push({
          model: msg.setup.model,
          handle,
          compression: Boolean(msg.setup.contextWindowCompression),
        });
        if (handle) {
          state = sessions.get(handle) ?? null;
          if (!state) {
            ws.close(1007, "unknown session handle");
            return;
          }
        } else {
          state = {
            handle: `mock-handle-${++handleSeq}`,
            turn: 0,
            userChunks: 0,
            speaking: false,
            scenario: pendingScenario ?? scenarioOfToken(token),
          };
          pendingScenario = null;
          sessions.set(state.handle, state);
        }
        const live = state;
        const ready = () => {
          send({ setupComplete: {} });
          send({ sessionResumptionUpdate: { newHandle: live.handle, resumable: true } });
        };
        // 再開の接続は、ネットワークの遅れを模して少し待ってから応答する
        if (handle && resumeDelayMs > 0) setTimeout(ready, resumeDelayMs);
        else ready();

        const first = !handle;
        if (state.scenario === "dropall") {
          setTimeout(() => ws.terminate(), 100);
        } else if (state.scenario === "drop" && first) {
          setTimeout(() => ws.terminate(), 800);
        } else if (state.scenario === "goaway" && first) {
          setTimeout(() => send({ goAway: { timeLeft: "2s" } }), 800);
          setTimeout(() => ws.close(1000, "goaway"), 2500);
        }
        if (first) void speak(INTERVIEWER_LINES[0]);
        return;
      }

      const input = msg.realtimeInput;
      if (!input || !state) return;
      if (input.audioStreamEnd) stats.audioStreamEnds++;
      if (input.audio) {
        stats.audioChunks++;
        const mime: string = input.audio.mimeType;
        if (!stats.mimeTypes.includes(mime)) stats.mimeTypes.push(mime);
        const s = state;
        if (s.speaking) {
          // 面接官が話している最中に話し始めたら割り込み
          send({ serverContent: { interrupted: true } });
          send({ serverContent: { turnComplete: true } });
          s.speaking = false;
          return;
        }
        s.userChunks++;
        if (s.userChunks === chunksPerUserTurn) {
          const user = USER_LINES[(s.turn - 1) % USER_LINES.length] ?? USER_LINES[0];
          for (const part of user.match(/.{1,14}/g) ?? [])
            send({ serverContent: { inputTranscription: { text: part } } });
          void speak(INTERVIEWER_LINES[Math.min(s.turn, INTERVIEWER_LINES.length - 1)]);
        }
      }
    });
  });

  return new Promise((resolve) => {
    http.listen(opts.port ?? 0, "127.0.0.1", () => {
      const addr = http.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({
        url: `ws://127.0.0.1:${port}`,
        stats,
        dropAll: () => sockets.forEach((s) => s.terminate()),
        close: () =>
          new Promise<void>((done) => {
            sockets.forEach((s) => s.terminate());
            wss.close(() => http.close(() => done()));
          }),
      });
    });
  });
}

// `node mocks/live-server.ts [port]` で単体起動する
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] ?? process.env.PORT ?? 8787);
  const server = await startMockLiveServer({ port, resumeDelayMs: 2000 });
  console.log(`mock Live API server: ${server.url}  (NEXT_PUBLIC_LIVE_ENDPOINT=${server.url})`);
}
