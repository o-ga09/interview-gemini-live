"use client";

import { ResourceView } from "@/components/common/resource-view";
import { useProfile } from "@/hooks/use-profile";
import { ProfileEditor } from "./profile-editor";

/** S-2 プロフィール: 取得してから編集フォームを出す。 */
export function ProfileClient() {
  const profile = useProfile();
  return (
    <ResourceView resource={profile}>
      {(data) => <ProfileEditor profile={data} onChange={profile.mutate} />}
    </ResourceView>
  );
}
