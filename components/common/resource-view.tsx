"use client";

import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { Resource } from "@/hooks/use-resource";
import { PageSkeleton } from "./skeleton";

export type ResourceViewProps<T> = {
  resource: Resource<T>;
  children: (data: T) => ReactNode;
  /** 読み込み中の表示。省略時は汎用の骨組み */
  skeleton?: ReactNode;
};

/** 読み込み中・エラー(再試行つき)・成功の 3 状態を出し分ける。0 件の表示は children 側で行う。 */
export function ResourceView<T>({ resource, children, skeleton }: ResourceViewProps<T>) {
  if (resource.error) {
    return (
      <Alert
        tone="danger"
        title="読み込めませんでした。"
        action={
          <Button variant="danger-outline" onClick={resource.reload}>
            再試行
          </Button>
        }
      >
        {resource.error.message}
      </Alert>
    );
  }
  if (resource.data === undefined) return <>{skeleton ?? <PageSkeleton />}</>;
  return <>{children(resource.data)}</>;
}
