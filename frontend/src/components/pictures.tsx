"use client";

import Image from "next/image";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { apiBaseUrl, apiFetch } from "@/lib/api/client";
import { Monogram } from "@/components/ui";
import "./pictures.css";

type Kind = "team" | "player";
export type Owner = { kind: Kind; id: number; name: string };
type Entry = { revision: number; version?: string | null; listeners: Set<() => void> };

// One registry per signed-in workspace. Batch visible owners (including missing
// pictures), and discard entries when their last consumer unmounts.
function createRegistry() {
  const entries = new Map<string, Entry>();
  const queue = new Map<string, Entry>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  function update(entry: Entry, version: string | null) {
    entry.revision++;
    entry.version = version;
    entry.listeners.forEach((notify) => notify());
  }
  async function load(batch: [string, Entry][]) {
    const revisions = batch.map(([, entry]) => entry.revision);
    const players: number[] = [],
      teams: number[] = [];
    for (const [key] of batch) {
      const [kind, id] = key.split(":");
      (kind === "player" ? players : teams).push(Number(id));
    }
    const { data } = await apiFetch<{ versions: Record<string, string> }>("/pictures/lookup", {
      method: "POST",
      body: JSON.stringify({ players, teams }),
    });
    batch.forEach(([key, entry], index) => {
      if (entries.get(key) === entry && entry.revision === revisions[index] && data)
        update(entry, data.versions[key] ?? null);
    });
  }
  function flush() {
    timer = undefined;
    const pending = Array.from(queue);
    queue.clear();
    for (let i = 0; i < pending.length; i += 100) void load(pending.slice(i, i + 100));
  }
  function enqueue(key: string, entry: Entry) {
    queue.set(key, entry);
    timer ??= setTimeout(flush, 0);
  }
  return {
    get: (key: string) => entries.get(key)?.version,
    set(key: string, version: string | null) {
      const entry = entries.get(key);
      if (entry) update(entry, version);
    },
    subscribe(key: string, listener: () => void) {
      let entry = entries.get(key);
      if (!entry) {
        entry = { revision: 0, listeners: new Set() };
        entries.set(key, entry);
        enqueue(key, entry);
      }
      entry.listeners.add(listener);
      return () => {
        entry.listeners.delete(listener);
        if (!entry.listeners.size) {
          entries.delete(key);
          queue.delete(key);
        }
      };
    },
    refresh() {
      entries.forEach((entry, key) => {
        entry.revision++;
        enqueue(key, entry);
      });
    },
  };
}
const Registry = createContext<ReturnType<typeof createRegistry> | null>(null);
export function Pictures({ children }: { children: ReactNode }) {
  const [store] = useState(createRegistry);
  useEffect(() => {
    window.addEventListener("focus", store.refresh);
    return () => window.removeEventListener("focus", store.refresh);
  }, [store]);
  return <Registry.Provider value={store}>{children}</Registry.Provider>;
}
export function usePicture({ kind, id }: Owner) {
  const store = useContext(Registry)!;
  const key = kind + ":" + id;
  const subscribe = useCallback((fn: () => void) => store.subscribe(key, fn), [store, key]);
  const version = useSyncExternalStore(
    subscribe,
    () => store.get(key),
    () => undefined,
  );
  return { version, publish: (v: string | null) => store.set(key, v) };
}
export function Avatar({
  size = 36,
  fallback,
  ...owner
}: Owner & { size?: number; fallback?: ReactNode }) {
  const { version } = usePicture(owner);
  const [failed, fail] = useState("");
  if (!version || failed === version)
    return fallback === undefined ? <Monogram name={owner.name} /> : <>{fallback}</>;
  return (
    <Image
      className={"avatar " + owner.kind}
      alt=""
      unoptimized
      width={size}
      height={size}
      src={apiBaseUrl + "/pictures/" + version + (size > 36 ? "/portrait" : "/thumbnail")}
      onError={() => fail(version)}
    />
  );
}
