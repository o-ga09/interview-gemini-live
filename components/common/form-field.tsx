import type { LabelHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

export type FormFieldProps = Omit<LabelHTMLAttributes<HTMLLabelElement>, "children"> & {
  label: ReactNode;
  /** 補足の説明。ラベルの下に小さく表示する */
  hint?: ReactNode;
  /** エラー文言。色だけでなく文字でも伝える */
  error?: ReactNode;
  children: ReactNode;
};

/** ラベル + 入力部品。<label> で包むため、入力部品に id / htmlFor は不要。 */
export function FormField({ label, hint, error, className, children, ...props }: FormFieldProps) {
  return (
    <label className={cn("flex flex-col gap-1.5 text-sm font-bold", className)} {...props}>
      {label}
      {children}
      {hint ? (
        <span className="text-[0.8125rem] font-normal text-main-body-lighter">{hint}</span>
      ) : null}
      {error ? <span className="text-[0.8125rem] font-bold text-danger">{error}</span> : null}
    </label>
  );
}
