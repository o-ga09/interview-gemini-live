import { Stack } from "./stack";

/** 読み込み中の枠(画面の骨組み)。スクリーンリーダーには「読み込み中」と伝える。 */
export function PageSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" aria-label="読み込み中">
      <Stack gap="md">
        <div className="h-8 w-60 animate-pulse rounded-input bg-main-100 motion-reduce:animate-none" />
        {Array.from({ length: rows }, (_, i) => (
          <div
            key={i}
            className="h-28 animate-pulse rounded-2xl bg-main-100 motion-reduce:animate-none"
          />
        ))}
      </Stack>
    </div>
  );
}
