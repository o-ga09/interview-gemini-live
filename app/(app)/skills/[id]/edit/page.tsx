import { SkillEditClient } from "../../_components/skill-edit-client";

export const metadata = { title: "スキルを編集" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SkillEditClient sourceId={id} mode="update" />;
}
