/** 応募書類の取り込み(F-11)。サーバーの上限(docs/api/openapi.yaml の importProfile)と揃える。 */
export const IMPORT_MAX_BYTES = 2.5 * 1024 * 1024;

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
};

export type ImportFileCheck = { ok: true; mimeType: string } | { ok: false; message: string };

/** 選んだファイルを送れるか確かめる(形式は拡張子で判断する。ブラウザの MIME は空のことがあるため)。 */
export function checkImportFile(file: { name: string; size: number }): ImportFileCheck {
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  const mimeType = TYPES[ext];
  if (!mimeType) {
    return { ok: false, message: "PDF・テキスト(.txt)・Markdown(.md)のファイルを選んでください。" };
  }
  if (file.size === 0) return { ok: false, message: "ファイルが空です。" };
  if (file.size > IMPORT_MAX_BYTES) {
    return { ok: false, message: "ファイルが大きすぎます(2.5 MB まで)。" };
  }
  return { ok: true, mimeType };
}

/** バイト列を base64 にする(大きい配列でも引数の上限に当たらないよう、小分けにして変換する)。 */
export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}
