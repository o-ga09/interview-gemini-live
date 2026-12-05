import type { ReactNode } from "react";

export type InterviewerStageProps = {
  /** 例: 面接官(人事担当) */
  name: string;
  /** 例: 話しています… / 聞いています… */
  status: string;
  /** 面接官が今話している質問の字幕 */
  caption?: string;
  /** 右上に置く自分側のタイル */
  selfView?: ReactNode;
};

/** 面接官のステージ(アバター・状態・字幕)。音声の波形をモチーフにしたアバター。 */
export function InterviewerStage({ name, status, caption, selfView }: InterviewerStageProps) {
  return (
    <section
      aria-label="面接官"
      className="relative min-h-130 min-w-0 flex-1 overflow-hidden rounded-3xl border border-main-150 bg-sheet-bg"
    >
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-4.5 pb-22">
        <div
          aria-hidden="true"
          className="flex size-50 items-center justify-center rounded-full border-[3px] border-primary-lighter bg-primary-bg-darker text-primary-ink ring-10 ring-primary-bg"
        >
          <svg width="96" height="64" viewBox="0 0 96 64" fill="currentColor">
            <rect x="4" y="24" width="8" height="16" rx="4" />
            <rect x="20" y="14" width="8" height="36" rx="4" />
            <rect x="36" y="4" width="8" height="56" rx="4" />
            <rect x="52" y="18" width="8" height="28" rx="4" />
            <rect x="68" y="10" width="8" height="44" rx="4" />
            <rect x="84" y="26" width="8" height="12" rx="4" />
          </svg>
        </div>
        <div className="text-center">
          <div className="text-lg font-bold">{name}</div>
          <div className="text-sm font-bold text-success">{status}</div>
        </div>
      </div>
      {caption ? (
        <div className="absolute inset-x-5 bottom-5 flex justify-center">
          <p className="max-w-160 rounded-2xl border border-main-150 bg-main-bg px-4 py-2.5 text-center text-base">
            {caption}
          </p>
        </div>
      ) : null}
      {selfView ? <div className="absolute top-5 right-5">{selfView}</div> : null}
    </section>
  );
}
