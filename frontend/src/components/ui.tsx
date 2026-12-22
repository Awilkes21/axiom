"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { X, ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

export function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link className="brand" href={href} aria-label="Axiom home">
      <svg width="35" height="30" viewBox="0 0 34 29" aria-hidden="true">
        <path d="M0 28 15 1H23L8 28ZM13 28 24 9 34 28H26L24 23 21 28Z" fill="currentColor" />
      </svg>
      AXIOM
    </Link>
  );
}
export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <span />
      {label}
    </div>
  );
}
export function Problem({ text, retry }: { text?: string; retry?: () => void }) {
  return text ? (
    <div role="alert" className="problem">
      {text === "Failed to fetch"
        ? "Couldn’t reach Axiom. Check your connection and try again."
        : text}
      {retry && (
        <button type="button" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  ) : null;
}
export function Empty({
  children,
  href,
  action,
}: {
  children: ReactNode;
  href?: string;
  action?: string;
}) {
  return (
    <div className="empty">
      {children}
      {href && (
        <Link className="link" href={href}>
          {action}
          <ArrowUpRight />
        </Link>
      )}
    </div>
  );
}
export function Title({
  title,
  children,
  hint,
}: {
  title: ReactNode;
  children?: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="titlebar">
      <div>
        {hint && <div className="overline">{hint}</div>}
        <h1>{title}</h1>
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className={wide ? "wide" : ""}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal-body">
        <div className="between">
          <h2 id={id}>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close} type="button">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Pager({ label, move }: { label: string; move: (delta: number) => void }) {
  return (
    <div className="pager">
      <button aria-label={"Previous " + label} onClick={() => move(-1)}>
        <ChevronLeft />
      </button>
      <button onClick={() => move(0)}>Today</button>
      <button aria-label={"Next " + label} onClick={() => move(1)}>
        <ChevronRight />
      </button>
    </div>
  );
}
export function Status({ value, label }: { value: string; label?: string }) {
  return <span className={"status " + value}>{label ?? value}</span>;
}
export function Monogram({ name }: { name: string }) {
  return (
    <span className="monogram" aria-hidden="true">
      {name
        .trim()
        .split(/\s+/)
        .map((s) => s[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()}
    </span>
  );
}
