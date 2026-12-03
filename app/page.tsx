import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

export default function Home() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <h1 className="text-3xl font-bold">面接練習</h1>
      <Card className="space-y-4">
        <CardTitle>コンポーネント確認</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Badge tone="primary">インディゴ</Badge>
          <Badge tone="teal">良かった点</Badge>
          <Badge tone="coral">改善点</Badge>
          <Badge tone="violet">スキル</Badge>
          <Badge tone="amber">残りわずか</Badge>
        </div>
        <Input placeholder="志望企業名" aria-label="志望企業名" />
        <div className="flex items-center gap-3">
          <Button>練習を始める</Button>
          <Button variant="secondary">戻る</Button>
          <Button variant="ghost">詳細</Button>
          <Switch aria-label="マイク" />
        </div>
      </Card>
    </main>
  );
}
