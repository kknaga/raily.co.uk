"use client";

import { useEffect, useRef } from "react";
import {
  recordRailVisit,
  savedItemKey,
  type SavedRailItem,
} from "@/lib/saved-rail";

export function RecordVisit({ item }: { item: SavedRailItem }) {
  const recordedKeyRef = useRef<string | null>(null);
  const itemKey = savedItemKey(item);

  useEffect(() => {
    if (recordedKeyRef.current === itemKey) return;
    recordedKeyRef.current = itemKey;
    recordRailVisit(item);
  }, [item, itemKey]);

  return null;
}
