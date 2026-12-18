"use client";

import type {
  StationCrowdingDetailResult,
  StationCrowdingSnapshot,
} from "@/lib/queries/crowding";
import { StationLineExplorer } from "./StationLineExplorer";

export function StationCrowdingPanel({
  initialSnapshot,
  initialDetail = null,
  code,
  name,
  focusMinuteOfDay = null,
  compact = true,
}: {
  initialSnapshot: StationCrowdingSnapshot;
  initialDetail?: StationCrowdingDetailResult | null;
  code: string;
  name: string;
  focusMinuteOfDay?: number | null;
  compact?: boolean;
}) {
  return (
    <StationLineExplorer
      initialSnapshot={initialSnapshot}
      initialDetail={initialDetail}
      code={code}
      name={name}
      focusMinuteOfDay={focusMinuteOfDay}
      compact={compact}
    />
  );
}
