"use client";
import { useEffect, useRef, useState } from "react";
import type { ApiResponse } from "@/types/api";

// Only publish a response for the current resource. Refreshes keep its content mounted.
export function useRequest<T>(
  key: string | null,
  fetcher: () => Promise<ApiResponse<T>>,
  delay = 0,
) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ key: string; data: T | null; error?: string }>();
  const latest = useRef(fetcher);
  useEffect(() => {
    latest.current = fetcher;
  });
  useEffect(() => {
    if (!key) return;
    let active = true;
    const timer = setTimeout(async () => {
      const result = await latest.current();
      if (active) setState({ key, data: result.data, error: result.error?.message });
    }, delay);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [key, revision, delay]);
  const current = key === state?.key ? state : null;
  return {
    data: current?.data,
    error: current?.error,
    loading: !!key && !current,
    refresh: () => setRevision((n) => n + 1),
  };
}

export function useAction() {
  const [busy, setBusy] = useState(false),
    [error, fail] = useState("");
  const lock = useRef(false);
  async function run<T>(request: () => Promise<ApiResponse<T>>, done: (data: T) => void) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    fail("");
    try {
      const response = await request();
      if (response.error || !response.data) fail(response.error?.message ?? "Please try again.");
      else done(response.data);
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return { busy, error, fail, run };
}
