import type { ReactNode } from "react";

export type PageHeaderProps = {
  title: ReactNode;
  description?: ReactNode;
  /** タイトルの上に置く戻るリンク(例: 「← 履歴に戻る」) */
  back?: ReactNode;
  /** 右側(狭い幅では下)の操作ボタン群 */
  actions?: ReactNode;
};

export function PageHeader({ title, description, back, actions }: PageHeaderProps) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1.5">
        {back}
        <h1 className="text-[1.75rem] font-bold">{title}</h1>
        {description ? <p className="text-main-body-lighter">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2.5">{actions}</div> : null}
    </header>
  );
}
