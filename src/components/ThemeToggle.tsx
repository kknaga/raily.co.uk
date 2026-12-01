"use client";

import { useEffect } from "react";
import { Moon, Sun } from "lucide-react";

const STORAGE_KEY = "color-scheme";

function getSystemScheme(): "light" | "dark" {
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function applyMetaScheme(value: "light" | "dark" | "light dark"): void {
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]',
  );
  if (meta) {
    meta.content = value;
  }
}

export function ThemeToggle() {
  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key !== STORAGE_KEY) return;
      const next =
        event.newValue === "light" || event.newValue === "dark"
          ? event.newValue
          : "light dark";
      applyMetaScheme(next);
    }

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  function handleToggle() {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {
      stored = null;
    }

    const systemPref = getSystemScheme();
    const currentlyRendered =
      stored === "light" || stored === "dark" ? stored : systemPref;
    const target: "light" | "dark" =
      currentlyRendered === "dark" ? "light" : "dark";

    if (target === systemPref) {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage restrictions
      }
      applyMetaScheme("light dark");
    } else {
      try {
        localStorage.setItem(STORAGE_KEY, target);
      } catch {
        // Ignore storage restrictions
      }
      applyMetaScheme(target);
    }
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label="Toggle light and dark colour scheme"
      className="inline-flex h-10 w-10 items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-control)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:h-9 sm:w-9"
    >
      <span className="inline-flex items-center dark:hidden">
        <Moon className="h-4 w-4" aria-hidden="true" />
        <span className="sr-only">Switch to dark theme</span>
      </span>
      <span className="hidden items-center dark:inline-flex">
        <Sun className="h-4 w-4" aria-hidden="true" />
        <span className="sr-only">Switch to light theme</span>
      </span>
    </button>
  );
}
