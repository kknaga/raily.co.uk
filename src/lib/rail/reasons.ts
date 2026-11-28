import darwinReasonsJson from "@/data/darwin-reasons.json";

const REASON_TABLES = darwinReasonsJson as {
  late: Record<string, string>;
  cancel: Record<string, string>;
};

/**
 * Resolves an official National Rail Darwin PushPort LateRunningReason or
 * CancellationReason code (RDG RSPS5051) to a concise human-readable cause.
 */
export function resolveReason(
  code: number | null | undefined,
  kind?: "late" | "cancel",
): string | null {
  if (code == null || !Number.isFinite(code)) {
    return null;
  }
  const key = String(Math.trunc(code));
  if (kind === "cancel") {
    return REASON_TABLES.cancel[key] ?? REASON_TABLES.late[key] ?? null;
  }
  return REASON_TABLES.late[key] ?? REASON_TABLES.cancel[key] ?? null;
}
