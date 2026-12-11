const CLASS_CARRIAGE_CAPS: Record<string, number> = {
  "Class 67": 5,
  "Class 68": 5,
  "Class 91": 11,
  "Class 139": 1,
  "Class 170": 6,
  "Class 185": 6,
  "Class 220": 10,
  "Class 221": 10,
  "Class 222": 10,
  "Class 231": 4,
  "Class 320": 6,
  "Class 323": 6,
  "Class 345": 9,
  "Class 373": 20,
  "Class 374": 16,
  "Class 390": 11,
  "Class 484": 2,
  "Class 700": 12,
  "Class 701": 10,
  "Class 717": 6,
  "Class 720": 10,
  "Class 730": 10,
  "Class 745": 12,
  "Class 800": 10,
  "Class 801": 10,
  "Class 802": 10,
  "Class 803": 10,
  "Class 805": 10,
  "Class 807": 7,
  "Class 810": 10,
};

const CLASS_VALID_CARRIAGE_COUNTS: Record<string, ReadonlySet<number>> = {
  "Class 185": new Set([3, 6]),
  "Class 231": new Set([4]),
  "Class 320": new Set([3, 6]),
  "Class 323": new Set([3, 6]),
  "Class 345": new Set([9]),
  "Class 484": new Set([2]),
  "Class 717": new Set([6]),
  "Class 745": new Set([12]),
  "Class 807": new Set([7]),
};

const CLASS_MIN_CARRIAGES: Record<string, number> = {
  "Class 57": 2,
  "Class 67": 2,
  "Class 68": 2,
  "Class 91": 2,
};

const CLASS_MIN_SEATS_PER_CAR: Record<string, number> = {
  "Class 158": 55,
  "Class 166": 60,
  "Class 170": 48,
  "Class 450": 55,
  "Class 458": 48,
};

const LOW_SEAT_DENSITY_EXEMPT_CLASSES = new Set([
  "class 139",
  "class 755",
  "class 756",
  "class 231",
  "class 57",
  "class 66",
  "class 67",
  "class 73",
  "class 92",
  "mark 5",
  "mk5",
]);

const SLEEPER_OR_LOCO_CLASSES = new Set([
  "class 66",
  "class 73",
  "class 92",
  "mark 5",
  "mk5",
]);

/**
 * Returns the maximum physically plausible vehicle/carriage count for a
 * given operator or rolling stock class, guarding against duplicate consist
 * allocations in upstream feeds.
 */
export function getMaxPlausibleCarriages(
  tocCode?: string | null,
  trainClass?: string | null,
): number {
  const toc = (tocCode ?? "").trim().toUpperCase();
  const cls = (trainClass ?? "").trim();
  const clsLower = cls.toLowerCase();

  if (toc === "ES" || cls === "Class 373" || cls === "Class 374") {
    return cls ? (CLASS_CARRIAGE_CAPS[cls] ?? 20) : 20;
  }
  if (toc === "CS" || SLEEPER_OR_LOCO_CLASSES.has(clsLower)) {
    return 18;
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
  const cls = (trainClass ?? "").trim();
  const minCars = cls ? (CLASS_MIN_CARRIAGES[cls] ?? 1) : 1;
  if (
    carriageCount == null ||
    !Number.isInteger(carriageCount) ||
    carriageCount < minCars
  ) {
    return false;
  }
  const validSet = cls ? CLASS_VALID_CARRIAGE_COUNTS[cls] : undefined;
  if (validSet && !validSet.has(carriageCount)) {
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
  allowExtendedUnjoined?: boolean;
}): boolean {
  const toc = (input.tocCode ?? "").trim().toUpperCase();
  const cls = (input.trainClass ?? "").trim();
  const useExtendedUnjoined =
    Boolean(input.allowExtendedUnjoined) &&
    !toc &&
    (!cls || SLEEPER_OR_LOCO_CLASSES.has(cls.toLowerCase()) || cls === "Class 373" || cls === "Class 374");

  const maxCars = useExtendedUnjoined
    ? 20
    : getMaxPlausibleCarriages(input.tocCode, input.trainClass);
  const minCars = cls ? (CLASS_MIN_CARRIAGES[cls] ?? 1) : 1;

  if (
    input.carriageCount == null ||
    !Number.isInteger(input.carriageCount) ||
    input.carriageCount < minCars ||
    input.carriageCount > maxCars
  ) {
    return false;
  }
  const validSet = cls ? CLASS_VALID_CARRIAGE_COUNTS[cls] : undefined;
  if (validSet && !validSet.has(input.carriageCount)) {
    return false;
  }

  const cars = input.carriageCount;
  const isExtendedSet = maxCars > 12;

  if (input.totalSeats != null && input.totalSeats > 0) {
    const maxSeats = isExtendedSet ? 1400 : 1250;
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

/**
 * Checks that reported seats reflect the full train rather than partial
 * first-class-only or single-unit seating records in GEMINI/Consist.
 */
export function isPlausibleSeatCount(input: {
  carriageCount: number | null | undefined;
  totalSeats: number | null | undefined;
  tocCode?: string | null;
  trainClass?: string | null;
  allowExtendedUnjoined?: boolean;
}): boolean {
  if (
    input.totalSeats == null ||
    !Number.isFinite(input.totalSeats) ||
    input.totalSeats <= 0
  ) {
    return false;
  }
  if (
    !isPlausibleFormation({
      carriageCount: input.carriageCount,
      totalSeats: input.totalSeats,
      tocCode: input.tocCode,
      trainClass: input.trainClass,
      allowExtendedUnjoined: input.allowExtendedUnjoined,
    })
  ) {
    return false;
  }

  const toc = (input.tocCode ?? "").trim().toUpperCase();
  const cls = (input.trainClass ?? "").trim();
  if (toc === "CS" || LOW_SEAT_DENSITY_EXEMPT_CLASSES.has(cls.toLowerCase())) {
    return true;
  }

  const cars = input.carriageCount!;
  const minPerCar =
    cls && CLASS_MIN_SEATS_PER_CAR[cls] != null
      ? CLASS_MIN_SEATS_PER_CAR[cls]
      : cars >= 2
        ? 35
        : 15;
  return input.totalSeats >= cars * minPerCar;
}
