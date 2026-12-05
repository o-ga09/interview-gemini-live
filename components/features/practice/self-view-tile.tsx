import { Badge } from "@/components/ui/badge";
import { UserIcon } from "@/components/ui/icons";

/** 自分側のタイル(面接官ステージの右上)。マイク状態は文言でも示す。 */
export function SelfViewTile({ micOn }: { micOn: boolean }) {
  return (
    <div className="flex h-31 w-50 flex-col items-center justify-center gap-1.5 rounded-2xl border border-main-300 bg-main-100">
      <div
        aria-hidden="true"
        className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-text"
      >
        <UserIcon size={24} />
      </div>
      <div className="text-[0.8125rem] font-bold">あなた</div>
      <Badge tone={micOn ? "danger" : "neutral"}>
        {micOn ? "● 録音中・マイク ON" : "ミュート中"}
      </Badge>
    </div>
  );
}
