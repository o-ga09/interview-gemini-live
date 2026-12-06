/** 練習の設定。保存先の API が無いため、このブラウザの localStorage に持つ。 */
export type Settings = {
  /** 文字起こしを保存する(opt-in。仕様 §7)。オフのとき、保存されるのは評価の結果と面接の記録(日時・スキル)のみ */
  saveTranscript: boolean;
  /** 練習音声を録音して保存する(F-12。要否は仕様 §9 Q7 で未確定) */
  recordAudio: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  // opt-in(仕様 §7)。既定はオフ。S-8 のデザイン(Artifact)は文字起こしの保存を前提にしているため、
  // 既定をオンにするかはオーナー確認待ち(仕様 §9)。
  saveTranscript: false,
  recordAudio: false,
};

export const SETTINGS_STORAGE_KEY = "interview-settings";

/** 保存された文字列を設定にする。壊れていれば既定値。 */
export function parseSettings(raw: string | null): Settings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const v = JSON.parse(raw) as Record<string, unknown> | null;
    if (!v || typeof v !== "object") return DEFAULT_SETTINGS;
    return {
      saveTranscript: v.saveTranscript === true,
      recordAudio: v.recordAudio === true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function serializeSettings(s: Settings): string {
  return JSON.stringify(s);
}
