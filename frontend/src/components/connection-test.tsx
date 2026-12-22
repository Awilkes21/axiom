"use client";
import { useState } from "react";
import { apiFetch } from "@/lib/api/client";

export function ConnectionTest() {
  const [state, set] = useState<"idle" | "checking" | "ok" | "error">("idle");
  async function check() {
    set("checking");
    const result = await apiFetch<{ status: string }>("/ready", {
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    set(result.data?.status === "ready" ? "ok" : "error");
  }
  return (
    <div className="connection-test">
      <button className="secondary" type="button" onClick={check} disabled={state === "checking"}>
        {state === "checking"
          ? "Checking…"
          : state === "idle"
            ? "Check connection"
            : "Check again"}
      </button>
      <p role="status">
        {state === "ok"
          ? "Axiom and its database responded."
          : state === "error"
            ? "Couldn’t reach the service. Check your network or try again later."
            : ""}
      </p>
    </div>
  );
}
