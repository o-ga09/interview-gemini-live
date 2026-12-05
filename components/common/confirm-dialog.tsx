"use client";

import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";

export type ConfirmDialogProps = {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** 削除など元に戻せない操作は "danger"(既定) */
  tone?: "danger" | "primary";
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * 破壊的操作の確認ダイアログ(role="alertdialog")。
 * ネイティブ <dialog> の showModal() を使うため、フォーカストラップ・Esc・背景の不活性化はブラウザが担う。
 * 誤操作を避けるため、初期フォーカスは「キャンセル」に置く。
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "削除する",
  cancelLabel = "キャンセル",
  tone = "danger",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
      // Esc は親の状態(open)を正として閉じる
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      // 背景(::backdrop)のクリックで閉じる
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
      className="m-auto w-[calc(100%-3rem)] max-w-110 rounded-card bg-sheet-bg p-0 text-main-body shadow-md backdrop:bg-main-900/60"
    >
      <div className="flex flex-col gap-3.5 p-7">
        <h2 id={titleId} className="text-xl font-bold">
          {title}
        </h2>
        <p id={descId} className="text-sm text-main-body-lighter">
          {description}
        </p>
        <div className="mt-1.5 flex flex-wrap justify-end gap-2.5">
          <Button variant="secondary" autoFocus onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant={tone === "danger" ? "danger" : "primary"} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
