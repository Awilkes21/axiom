"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { localClock, type ClockFormat } from "@/lib/schedule";

type Clock = ReturnType<typeof localClock> & {
  setFormat: (format: ClockFormat) => void;
};

const ClockContext = createContext<Clock | null>(null);

// The workspace mounts after sign-in. Keep the presentation preference separate
// for each account on a shared device. The time zone always follows the device.
export function LocalClock({ accountId, children }: { accountId?: number; children: ReactNode }) {
  const key = "axiom.clock." + (accountId ?? "guest");
  const [format, select] = useState<ClockFormat>(() =>
    typeof window !== "undefined" && localStorage.getItem(key) === "24h" ? "24h" : "12h",
  );
  const clock = useMemo(
    () => ({
      ...localClock(format),
      setFormat(next: ClockFormat) {
        localStorage.setItem(key, next);
        select(next);
      },
    }),
    [format, key],
  );
  return <ClockContext.Provider value={clock}>{children}</ClockContext.Provider>;
}

export function useClock() {
  return useContext(ClockContext)!;
}
