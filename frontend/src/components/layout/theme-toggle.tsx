"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { darkByDefault, isLightMode, setLightMode, subscribeToTheme } from "@/lib/theme";

export function ThemeToggle() {
  const light = useSyncExternalStore(subscribeToTheme, isLightMode, darkByDefault);
  function toggle() {
    const update = () => setLightMode(!isLightMode());
    if (
      document.startViewTransition &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      document.startViewTransition(update);
    } else {
      update();
    }
  }

  return (
    <button
      type="button"
      className="icon theme-toggle"
      aria-label="Light mode"
      aria-pressed={light}
      title={light ? "Switch to dark mode" : "Switch to light mode"}
      onClick={toggle}
    >
      <Sun aria-hidden="true" />
      <Moon aria-hidden="true" />
    </button>
  );
}
