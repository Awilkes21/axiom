"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api/client";
import { Problem } from "@/components/ui";
import "./google-button.css";

type GoogleIdentity = {
  initialize: (config: {
    client_id: string;
    nonce: string;
    callback: (response: { credential: string }) => void;
  }) => void;
  renderButton: (
    host: HTMLElement,
    options: { theme: string; text: string; size: string; width: number },
  ) => void;
};
type Purpose = "signin" | "link" | "confirm";
type Challenge = { clientId: null } | { clientId: string; nonce: string };

let loading: Promise<GoogleIdentity> | undefined;
function loadGoogle() {
  if (loading) return loading;
  loading = new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.referrerPolicy = "strict-origin-when-cross-origin";
    const failed = () => {
      loading = undefined;
      script.remove();
      reject(new Error("Google unavailable"));
    };
    script.onerror = failed;
    script.onload = () => {
      const id = (window as Window & { google?: { accounts?: { id?: GoogleIdentity } } }).google
        ?.accounts?.id;
      if (id) resolve(id);
      else failed();
    };
    document.head.appendChild(script);
  });
  return loading;
}

export function GoogleButton({
  purpose,
  disabled,
  onCredential,
}: {
  purpose: Purpose;
  disabled: boolean;
  onCredential: (credential: string) => Promise<void>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const action = useRef(onCredential);
  useEffect(() => {
    action.current = onCredential;
  });
  const [attempt, retry] = useState(0);
  const [state, setState] = useState<"hidden" | "ready" | "error">("hidden");
  useEffect(() => {
    const target = host.current;
    if (!target) return;
    let active = true;
    let handled = false;
    async function prepare(container: HTMLDivElement) {
      const result = await apiFetch<Challenge>("/auth/google/challenge", {
        method: "POST",
        body: JSON.stringify({ purpose }),
      });
      if (!active) return;
      if (!result.data?.clientId) {
        if (result.error || purpose !== "signin") setState("error");
        return;
      }
      const { clientId, nonce } = result.data;
      const google = await loadGoogle();
      if (!active) return;
      google.initialize({
        client_id: clientId,
        nonce,
        callback: async ({ credential }) => {
          if (!active || handled) return;
          handled = true;
          await action.current(credential);
          // A submitted challenge is single-use, including on account conflicts.
          if (active) retry((n) => n + 1);
        },
      });
      google.renderButton(container, {
        theme: "outline",
        text: "continue_with",
        size: "large",
        width: Math.min(400, Math.floor(container.getBoundingClientRect().width)),
      });
      setState("ready");
    }
    const timer = setTimeout(() => {
      void prepare(target).catch(() => {
        if (active) setState("error");
      });
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
      target.replaceChildren();
    };
  }, [purpose, attempt]);
  return (
    <div className="google-option" data-state={state}>
      <div ref={host} className="google-button" inert={disabled} />
      {state === "error" && (
        <Problem
          text="Google sign-in is unavailable."
          retry={() => {
            setState("hidden");
            retry((n) => n + 1);
          }}
        />
      )}
      {purpose === "signin" && state !== "hidden" && (
        <div className="google-divider">or use email</div>
      )}
    </div>
  );
}
