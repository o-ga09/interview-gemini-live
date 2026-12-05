"use client";

import { Button } from "@/components/ui/button";
import {
  HandIcon,
  MicIcon,
  MicOffIcon,
  PauseIcon,
  PhoneOffIcon,
  PlayIcon,
} from "@/components/ui/icons";

export type PracticeControlsProps = {
  micOn: boolean;
  /** 一時停止中。ボタンは「再開」になる */
  paused?: boolean;
  /** 終了処理中などで操作できない */
  disabled?: boolean;
  onToggleMic: () => void;
  onInterrupt: () => void;
  onPause: () => void;
  onEnd: () => void;
};

/** 面接中の操作バー(マイク・発話を遮る・一時停止・終了)。ミュートは色だけでなく文言とアイコンでも示す。 */
export function PracticeControls({
  micOn,
  paused = false,
  disabled = false,
  onToggleMic,
  onInterrupt,
  onPause,
  onEnd,
}: PracticeControlsProps) {
  return (
    <div
      role="toolbar"
      aria-label="面接の操作"
      className="flex flex-wrap items-center justify-center gap-3 px-6 pt-4 pb-6"
    >
      <Button
        size="xl"
        variant={micOn ? "secondary" : "danger-outline"}
        aria-pressed={micOn}
        disabled={disabled}
        onClick={onToggleMic}
      >
        {micOn ? <MicIcon size={22} /> : <MicOffIcon size={22} />}
        {micOn ? "マイク ON" : "ミュート中"}
      </Button>
      <Button size="xl" variant="secondary" disabled={disabled} onClick={onInterrupt}>
        <HandIcon size={22} />
        発話を遮る
      </Button>
      <Button size="xl" variant="secondary" disabled={disabled} onClick={onPause}>
        {paused ? <PlayIcon size={22} /> : <PauseIcon size={22} />}
        {paused ? "再開" : "一時停止"}
      </Button>
      <Button size="xl" variant="danger" disabled={disabled} onClick={onEnd}>
        <PhoneOffIcon size={22} />
        面接を終了
      </Button>
    </div>
  );
}
