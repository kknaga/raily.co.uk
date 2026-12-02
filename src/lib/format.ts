export function formatDuration(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return "-";
  const m = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(m / 60);
  const rem = m % 60;
  if (hrs === 0) return `${rem}m`;
  return `${hrs}h ${String(rem).padStart(2, "0")}m`;
}

export function formatTimeHm(iso: string | null | undefined): string {
  if (!iso) return "-";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "-";
  return dt.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });
}

export function formatLengthMeters(mm: number | null | undefined): string {
  if (mm == null || mm <= 0) return "-";
  return `${Math.round(mm / 1000)} m`;
}

export function trainClassToSlug(trainClass: string): string {
  return trainClass
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function formatTrainClassSubtitle(
  trainClass: string | null | undefined,
): string | null {
  const clean = trainClass?.trim();
  if (clean === "Class 253") return "HST (Class 43 + Mk3)";
  if (clean === "Class 91") return "InterCity 225 (Mk4)";
  return null;
}

export function formatRelativeTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const diffMin = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}
