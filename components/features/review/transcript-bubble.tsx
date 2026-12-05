import { cn } from "@/lib/cn";

export type Speaker = "interviewer" | "user";

export type TranscriptBubbleProps = {
  speaker: Speaker;
  text: string;
};

const labels: Record<Speaker, string> = { interviewer: "面接官", user: "あなた" };

/** 文字起こしの吹き出し。面接官は左・淡色、あなたは右・主色。ライト/ダークどちらでもトークンで切り替わる。 */
export function TranscriptBubble({ speaker, text }: TranscriptBubbleProps) {
  const mine = speaker === "user";
  return (
    <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm",
          mine ? "bg-primary text-primary-text" : "bg-primary-bg text-main-body",
        )}
      >
        <div className="mb-0.5 text-xs font-bold">{labels[speaker]}</div>
        {text}
      </div>
    </div>
  );
}
