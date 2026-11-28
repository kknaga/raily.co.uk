const CLASS_CARRIAGE_CAPS: Record<string, number> = {
  "Class 345": 9,
  "Class 373": 18,
  "Class 374": 16,
  "Class 390": 11,
  "Class 730": 10,
  "Class 800": 10,
  "Class 801": 10,
  "Class 802": 10,
  "Class 803": 10,
  "Class 805": 10,
  "Class 807": 10,
  "Class 810": 10,
};

const SLEEPER_OR_LOCO_CLASSES = new Set([
  "Class 66",
  "Class 67",
  "Class 73",
  "Class 92",
  "Mark 5",
  "Mk5",
]);

/**
 * Returns the maximum physically plausible passenger carriage count for a
 * given operator or rolling stock class, guarding against duplicate consist
 * allocations in upstream feeds.
 */
export function getMaxPlausibleCarriages(
  tocCode?: string | null,
  trainClass?: string | null,
): number {
  const toc = (tocCode ?? "").trim().toUpperCase();
  const cls = (trainClass ?? "").trim();

  if (toc === "ES" || cls === "Class 373" || cls === "Class 374") {
    return cls ? (CLASS_CARRIAGE_CAPS[cls] ?? 18) : 18;
  }
  if (toc === "CS" || SLEEPER_OR_LOCO_CLASSES.has(cls)) {
    return 16;
  }
  if (cls && CLASS_CARRIAGE_CAPS[cls] != null) {
    return CLASS_CARRIAGE_CAPS[cls];
  }
  return 12;
}

export function isPlausibleCarriageCount(
  carriageCount: number | null | undefined,
  tocCode?: string | null,
  trainClass?: string | null,
): boolean {
  if (
    carriageCount == null ||
    !Number.isInteger(carriageCount) ||
    carriageCount < 1
  ) {
    return false;
  }
  return carriageCount <= getMaxPlausibleCarriages(tocCode, trainClass);
}

/**
 * Checks carriage count, seating capacity, and train length against physical
 * UK passenger fleet limits so duplicated consist messages never pollute
 * train size records or rolling stock averages.
 */
export function isPlausibleFormation(input: {
  carriageCount: number | null | undefined;
  totalSeats?: number | null;
  totalLengthMm?: number | null;
  tocCode?: string | null;
  trainClass?: string | null;
}): boolean {
  if (
    !isPlausibleCarriageCount(
      input.carriageCount,
      input.tocCode,
      input.trainClass,
    )
  ) {
    return false;
  }

  const cars = input.carriageCount as number;
  const maxCars = getMaxPlausibleCarriages(input.tocCode, input.trainClass);
  const isExtendedSet = maxCars > 12;

  if (input.totalSeats != null && input.totalSeats > 0) {
    const maxSeats = isExtendedSet ? 1200 : 1250;
    if (input.totalSeats > cars * 125 || input.totalSeats > maxSeats) {
      return false;
    }
  }

  if (input.totalLengthMm != null && input.totalLengthMm > 0) {
    const maxLengthMm = isExtendedSet ? 420_000 : 300_000;
    if (input.totalLengthMm > maxLengthMm) {
      return false;
    }
  }

  return true;
}
