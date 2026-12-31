export type AdSlotPosition = "top" | "mid" | "bottom";

/**
 * Brief settle window before mounting/pushing a scroll-triggered lazy ad slot
 * so high-velocity flick-scrolling past a slot does not fire dead 0s impressions.
 */
export const LAZY_INTERSECTION_SETTLE_MS = 120;

/**
 * Below this scroll offset the visitor has not scrolled yet; lazy slots must be
 * meaningfully above the fold (>=50% visible) to push immediately rather than
 * pre-firing just because they fall within the lookahead margin.
 */
export const INITIAL_SCROLL_GATE_PX = 24;

export interface VerticalRect {
  top: number;
  bottom: number;
  height: number;
}

export interface ResolvedLazyMargin {
  rootMargin: string;
  bottomLookaheadPx: number;
  isBottomSlot: boolean;
}

/**
 * Resolves an asymmetric, device- and position-aware IntersectionObserver
 * rootMargin. Top margin is always 0px so slots already scrolled past never
 * trigger from above the viewport.
 */
export function resolveLazyRootMargin(params: {
  isMobile: boolean;
  slotPosition?: AdSlotPosition;
  rootMargin?: string;
}): ResolvedLazyMargin {
  const { isMobile, slotPosition = "mid", rootMargin } = params;
  const isBottomSlot = slotPosition === "bottom";
  const trimmed = rootMargin?.trim();

  if (trimmed && trimmed !== "auto") {
    const parts = trimmed.split(/\s+/);
    const rawBottom =
      parts.length === 1
        ? parts[0]
        : parts.length === 2
          ? parts[0]
          : parts[2];
    const parsed = Number.parseFloat(rawBottom || "0");
    return {
      rootMargin: trimmed,
      bottomLookaheadPx: Number.isFinite(parsed) && parsed > 0 ? parsed : 0,
      isBottomSlot,
    };
  }

  const bottomLookaheadPx = isBottomSlot
    ? isMobile
      ? 0
      : 50
    : isMobile
      ? 120
      : 200;

  return {
    rootMargin: `0px 0px ${bottomLookaheadPx}px 0px`,
    bottomLookaheadPx,
    isBottomSlot,
  };
}

/**
 * Fraction [0, 1] of an ad slot's reserved height currently visible inside the
 * unobstructed viewport.
 */
export function getInitialViewportVisibilityRatio(
  rect: VerticalRect,
  viewportHeight: number,
  bottomObstructionPx = 0,
): number {
  if (
    !Number.isFinite(viewportHeight) ||
    viewportHeight <= 0 ||
    !Number.isFinite(rect.height) ||
    rect.height <= 0
  ) {
    return 0;
  }
  const effectiveH = Math.max(
    0,
    viewportHeight - Math.max(0, bottomObstructionPx),
  );
  if (effectiveH <= 0) return 0;
  const visibleTop = Math.max(0, rect.top);
  const visibleBottom = Math.min(effectiveH, rect.bottom);
  const visiblePx = Math.max(0, visibleBottom - visibleTop);
  return Math.min(1, visiblePx / rect.height);
}

/**
 * Final viewport gate right before calling `adsbygoogle.push({})`.
 * Prevents pushing slots already scrolled above the top edge while
 * `adsbygoogle.js` was loading, or lazy slots still outside their trigger zone.
 */
export function isSlotEligibleForPush(params: {
  rect: VerticalRect;
  viewportHeight: number;
  scrollY: number;
  isLazy: boolean;
  bottomLookaheadPx: number;
  bottomObstructionPx?: number;
}): boolean {
  const {
    rect,
    viewportHeight,
    scrollY,
    isLazy,
    bottomLookaheadPx,
    bottomObstructionPx = 0,
  } = params;

  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) return true;

  // Never push an in-flow slot the visitor has already scrolled past
  if (rect.bottom <= 0) {
    return false;
  }

  if (isLazy) {
    if (scrollY < INITIAL_SCROLL_GATE_PX) {
      return (
        getInitialViewportVisibilityRatio(
          rect,
          viewportHeight,
          bottomObstructionPx,
        ) >= 0.5
      );
    }
    return rect.top <= viewportHeight + Math.max(0, bottomLookaheadPx);
  }

  return rect.top <= viewportHeight + Math.max(bottomLookaheadPx, 200);
}
