let started = false;

/**
 * Conditionally loads Popover and Interest Invoker polyfills only when native
 * browser support is missing. Popover is loaded first so `showPopover` and
 * `hidePopover` exist before `interestfor` invokes them.
 */
export function ensurePinPopoverSupport(): void {
  if (
    started ||
    typeof window === "undefined" ||
    typeof HTMLElement === "undefined"
  ) {
    return;
  }
  started = true;

  void (async () => {
    try {
      if (!Object.hasOwn(HTMLElement.prototype, "popover")) {
        await import("@oddbird/popover-polyfill");
      }
      if (
        typeof HTMLButtonElement !== "undefined" &&
        !("interestForElement" in HTMLButtonElement.prototype)
      ) {
        await import("interestfor");
      }
    } catch {
      // Keep the pin button interactive even if polyfill loading fails.
    }
  })();
}
