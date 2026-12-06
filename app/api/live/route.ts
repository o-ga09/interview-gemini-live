import { consoleLiveLog, safeText } from "@/lib/live/diagnostics";
import { upgradeWebSocket } from "@vercel/functions";
import WebSocket from "ws";
import {
  fetchLiveSetup,
  LiveSetupError,
  parseConnectParams,
  withResumeHandle,
} from "@/lib/live/proxy";
import { relay } from "@/lib/live/relay";

/**
 * GET /api/live?ticket=<POST /api/sessions の token>[&resume=<セッション再開ハンドル>]
 *
 * ブラウザ ⇔ Vertex AI の Live API の WebSocket プロキシ(OpenAPI の対象外)。
 * Go Route Handler は WebSocket の upgrade に対応していないため、ここだけ TypeScript で実装する(ADR-0005)。
 *
 * - 接続チケットは Go の内部 API(/api/internal/live-setup)で検証する。システムインストラクションと
 *   Google のアクセストークンはこのサーバー内でだけ使い、ブラウザへは渡さない。
 * - 接続は Vercel の関数の最大実行時間で閉じられる。クライアントが `resume` に再開ハンドルを付けて再接続する。
 * - ログイン(Auth.js)は proxy.ts が確認する。チケット・Cookie・トークンはログに出さない。
 */

/** 音声チャンクは小さいので、1 フレームの上限は絞る */
const MAX_PAYLOAD_BYTES = 1 << 20;

const ERRORS = {
  400: { code: "invalid_request", message: "接続チケットが必要です。" },
  401: { code: "unauthorized", message: "接続チケットが無効か、期限が切れています。" },
  404: { code: "not_found", message: "指定されたセッションが見つかりません。" },
  409: { code: "conflict", message: "すでに終了したセッションです。" },
  500: { code: "internal_error", message: "サーバーでエラーが発生しました。" },
  502: {
    code: "upstream_error",
    message: "面接官への接続に失敗しました。時間をおいて再試行してください。",
  },
} as const;

/** 接続先のホスト名だけ(ログ用。パス・クエリ・トークンは含めない) */
function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "invalid-url";
  }
}

function errorResponse(status: keyof typeof ERRORS): Response {
  return Response.json(ERRORS[status], { status, headers: { "cache-control": "no-store" } });
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const log = consoleLiveLog(request.headers.get("x-vercel-id"));
  const params = parseConnectParams(url);
  if (!params) {
    log("live connect rejected", { status: 400 });
    return errorResponse(400);
  }

  let live;
  try {
    live = await fetchLiveSetup({
      origin: url.origin,
      ticket: params.ticket,
      secret: process.env.LIVE_TICKET_SECRET,
      bypassSecret: process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
    });
  } catch (err) {
    const status = err instanceof LiveSetupError ? err.status : 502;
    log("live setup failed", { status, error: safeText(err) });
    return errorResponse(status);
  }

  log("live setup ok", { resume: params.resumeHandle !== null });
  const setupMessage = JSON.stringify(withResumeHandle(live.setup, params.resumeHandle));
  const upstreamHost = hostOf(live.url);
  try {
    return await upgradeWebSocket(
      async (client) => {
        log("live handler reached", {
          upstream_host: upstreamHost,
          resume: params.resumeHandle !== null,
        });
        let upstream: WebSocket;
        try {
          upstream = new WebSocket(live.url, {
            headers: { Authorization: `Bearer ${live.accessToken}` },
            maxPayload: MAX_PAYLOAD_BYTES * 8,
          });
        } catch (err) {
          log("live upstream dial failed", { error: safeText(err), upstream_host: upstreamHost });
          client.close(1011);
          return;
        }
        // 接続の間は関数を生かしておく(ハンドラが戻ると関数が終わり、ソケットが閉じる恐れがあるため)
        await relay({ client, upstream, setupMessage, log });
        log("live relay finished");
      },
      { maxPayload: MAX_PAYLOAD_BYTES },
    );
  } catch (err) {
    // このランタイムが WebSocket の upgrade に対応していない、upgrade 前に切れた、ハンドラが例外を投げた、など
    log("live upgrade failed", {
      error: safeText(err),
      error_name: err instanceof Error ? err.name : "",
    });
    return errorResponse(500);
  }
}
