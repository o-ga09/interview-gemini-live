"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  SETTINGS_STORAGE_KEY,
  type Settings,
  parseSettings,
  serializeSettings,
} from "@/lib/settings";

const CHANGE_EVENT = "interview-settings-change";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/** 練習の設定(このブラウザの localStorage に保存)。 */
export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => window.localStorage.getItem(SETTINGS_STORAGE_KEY),
    () => null,
  );
  const settings = useMemo(() => parseSettings(raw), [raw]);

  const update = useCallback(
    (patch: Partial<Settings>) => {
      const next = { ...settings, ...patch };
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, serializeSettings(next));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    },
    [settings],
  );

  return [settings, update];
}
