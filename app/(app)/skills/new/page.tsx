import { SkillEditClient } from "../_components/skill-edit-client";

export const metadata = { title: "スキルを作成" };

export default async function Page({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  // from があれば、そのスキルを複製して作る
  return <SkillEditClient sourceId={from ?? null} mode={from ? "duplicate" : "create"} />;
}
