"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { type AdPlacement, getAdSenseClient } from "@/lib/adsense";

declare global {
  interface Window {
    adsbygoogle?: Array<Record<string, unknown>>;
  }
}

interface AdSlotProps {
  id: string;
  placement?: AdPlacement;
  slotId?: string;
  variant?: "horizontal" | "rectangle";
  className?: string;
}

function getEnvSlotId(placement: AdPlacement): string | undefined {
  switch (placement) {
    case "top":
      return process.env.NEXT_PUBLIC_ADSENSE_SLOT_TOP;
    case "bottom":
      return process.env.NEXT_PUBLIC_ADSENSE_SLOT_BOTTOM;
    case "mid":
      return process.env.NEXT_PUBLIC_ADSENSE_SLOT_MID;
  }
}

/**
 * CLS-safe Google AdSense responsive ad unit. Renders nothing unless a valid
 * client ID and manual ad slot ID are configured. Defers mounting `<ins>`
 * until after hydration so adsbygoogle/adblockers cannot cause React #418.
 */
export function AdSlot({
  id,
  placement = "mid",
  slotId,
  variant = "horizontal",
  className = "",
}: AdSlotProps) {
  const pathname = usePathname();
  const insRef = useRef<HTMLModElement>(null);
  const [mounted, setMounted] = useState(false);

  const client = getAdSenseClient();
  const resolvedSlot = (slotId?.trim() || getEnvSlotId(placement)?.trim()) ?? "";

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || !client || !resolvedSlot) return;
    const el = insRef.current;
    if (!el) return;
    if (
      el.dataset.pushed === "true" ||
      el.getAttribute("data-adsbygoogle-status")
    ) {
      return;
    }

    try {
      el.dataset.pushed = "true";
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {
      // Ignore AdSense initialization errors when blocked by ad blockers
    }
  }, [mounted, client, resolvedSlot, pathname]);

  if (!client || !resolvedSlot || !mounted) {
    return null;
  }

  return (
    <aside
      aria-label="Advertisement"
      className={`rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-3 ${className}`}
    >
      <div id={`raily-ad-${id}`} data-ad-variant={variant}>
        <span className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
          Advertisement
        </span>
        <ins
          key={`${pathname}-${id}-${resolvedSlot}`}
          ref={insRef}
          className="adsbygoogle"
          style={{ display: "block", width: "100%", textAlign: "center" }}
          data-ad-client={client}
          data-ad-slot={resolvedSlot}
          data-ad-format="auto"
          data-full-width-responsive="true"
        />
      </div>
    </aside>
  );
}
