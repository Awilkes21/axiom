import { useEffect, useState } from "react";

export function useProviderRedirect() {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    // The browser may restore a frozen page when a player goes Back at the provider.
    function reset() {
      setLeaving(false);
    }
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  function visit({ url }: { url: string }) {
    setLeaving(true);
    location.assign(url);
  }
  return { leaving, visit };
}
