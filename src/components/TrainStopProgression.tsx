"use client";

import type { SegmentStopCrowding } from "@/lib/queries/crowding";
import { RouteStopSpine } from "./RouteStopSpine";

export function TrainStopProgression({
  stops,
  defaultScope,
  showCarriages = true,
}: {
  stops: SegmentStopCrowding[];
  defaultScope?: "segment" | "all";
  showCarriages?: boolean;
}) {
  return (
    <RouteStopSpine
      stops={stops}
      defaultScope={defaultScope}
      showCarriages={showCarriages}
    />
  );
}
