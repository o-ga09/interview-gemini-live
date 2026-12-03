"use client";

import { type ButtonHTMLAttributes, useState } from "react";
import { cn } from "@/lib/cn";

export type SwitchProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> & {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
};

/** アクセシブルなスイッチ(role="switch")。ラベルは aria-label か <label> で付けること。 */
export function Switch({
  checked,
  defaultChecked = false,
  onCheckedChange,
  className,
  onClick,
  ...props
}: SwitchProps) {
  const [inner, setInner] = useState(defaultChecked);
  const isOn = checked ?? inner;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOn}
      className={cn(
        "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border-[1.5px] border-main-500",
        "transition-colors duration-150 ease-in-out disabled:cursor-not-allowed disabled:opacity-50",
        isOn ? "bg-switch-active-track border-primary" : "bg-main-300",
        className,
      )}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return;
        if (checked === undefined) setInner(!isOn);
        onCheckedChange?.(!isOn);
      }}
      {...props}
    >
      <span
        aria-hidden
        className={cn(
          "block size-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-spring",
          isOn ? "translate-x-[1.375rem]" : "translate-x-0.5",
        )}
      />
    </button>
  );
}
