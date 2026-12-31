import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LAZY_INTERSECTION_SETTLE_MS,
  getInitialViewportVisibilityRatio,
  isSlotEligibleForPush,
  resolveLazyRootMargin,
} from "./adViewability";

describe("adViewability", () => {
  it("resolves asymmetric rootMargin with top always 0px", () => {
    const mobileMid = resolveLazyRootMargin({ isMobile: true, slotPosition: "mid" });
    assert.equal(mobileMid.rootMargin, "0px 0px 120px 0px");
    assert.equal(mobileMid.bottomLookaheadPx, 120);

    const desktopMid = resolveLazyRootMargin({ isMobile: false, slotPosition: "mid" });
    assert.equal(desktopMid.rootMargin, "0px 0px 200px 0px");

    const mobileBottom = resolveLazyRootMargin({ isMobile: true, slotPosition: "bottom" });
    assert.equal(mobileBottom.rootMargin, "0px 0px 0px 0px");
    assert.equal(mobileBottom.isBottomSlot, true);

    const desktopBottom = resolveLazyRootMargin({ isMobile: false, slotPosition: "bottom" });
    assert.equal(desktopBottom.rootMargin, "0px 0px 50px 0px");
  });

  it("blocks pushing slots already scrolled above the viewport", () => {
    const eligible = isSlotEligibleForPush({
      rect: { top: -300, bottom: -50, height: 250 },
      viewportHeight: 800,
      scrollY: 600,
      isLazy: true,
      bottomLookaheadPx: 200,
    });
    assert.equal(eligible, false);
  });

  it("requires >=50% visibility at scrollY=0 for lazy slots", () => {
    assert.equal(
      getInitialViewportVisibilityRatio({ top: 700, bottom: 950, height: 250 }, 800),
      0.4,
    );
    assert.equal(
      isSlotEligibleForPush({
        rect: { top: 700, bottom: 950, height: 250 },
        viewportHeight: 800,
        scrollY: 0,
        isLazy: true,
        bottomLookaheadPx: 200,
      }),
      false,
    );
    assert.equal(
      isSlotEligibleForPush({
        rect: { top: 650, bottom: 900, height: 250 },
        viewportHeight: 800,
        scrollY: 0,
        isLazy: true,
        bottomLookaheadPx: 200,
      }),
      true,
    );
  });

  it("uses 120ms settle delay for flick-scroll protection", () => {
    assert.equal(LAZY_INTERSECTION_SETTLE_MS, 120);
  });
});
