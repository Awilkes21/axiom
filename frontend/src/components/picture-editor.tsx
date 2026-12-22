"use client";

import { useEffect, useRef, useState } from "react";
import { apiBaseUrl, apiFetch } from "@/lib/api/client";
import { providerNames, type Identity } from "@/lib/identities";
import { Avatar, usePicture, type Owner } from "./pictures";
import { Modal, Problem } from "./ui";

const types = ["image/jpeg", "image/png", "image/webp"];
const clamp = (n: number) => Math.max(0, Math.min(1, n));

async function importPhoto(provider: string) {
  const response = await fetch(apiBaseUrl + "/profile/picture/import/" + provider, {
    method: "POST",
    headers: { "X-Axiom-Client": "web" },
    credentials: "include",
  });
  if (!response.ok) throw Error((await response.json()).message);
  return response.blob();
}

export function PictureEditor({
  identities = [],
  ...owner
}: Owner & { identities?: Identity[] }) {
  const { version, publish } = usePicture(owner);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [photo, setPhoto] = useState<ImageBitmap | null>(null);
  const [remove, setRemove] = useState(false);
  const profile = owner.kind === "player";
  const label = profile ? "Profile picture" : "Team logo";
  const path = profile ? "/profile/picture" : "/teams/" + owner.id + "/picture";
  useEffect(() => () => photo?.close(), [photo]);
  async function choose(source: Blob | string) {
    setError("");
    setBusy(true);
    try {
      const blob = typeof source === "string" ? await importPhoto(source) : source;
      if (!types.includes(blob.type) || blob.size > 8 * 1024 * 1024)
        throw Error("Choose a JPEG, PNG or WebP file up to 8 MB.");
      const image = await createImageBitmap(blob).catch(() => null);
      if (
        !image ||
        Math.min(image.width, image.height) < 32 ||
        image.width * image.height > 32000000
      ) {
        image?.close();
        throw Error(
          "Choose a valid image at least 32 pixels on each side and up to 32 megapixels.",
        );
      }
      setPhoto(image);
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : "Couldn’t open this photo. Try another image.",
      );
    } finally {
      setBusy(false);
    }
  }
  function close() {
    setPhoto(null);
    setRemove(false);
    setError("");
  }
  async function save(canvas?: HTMLCanvasElement) {
    setBusy(true);
    setError("");
    try {
      const blob = canvas
        ? await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.92))
        : null;
      if (canvas && !blob) throw Error("Couldn’t prepare this picture. Try another file.");
      const result = await apiFetch<{ version: string | null }>(
        path,
        blob
          ? { method: "PUT", headers: { "Content-Type": blob.type }, body: blob }
          : { method: "DELETE" },
      );
      if (!result.data) throw Error(result.error?.message);
      publish(result.data.version);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save your changes. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className={"picture-editor " + owner.kind}>
        <Avatar {...owner} size={68} />
        <div>
          <b>{label}</b>
          <input
            ref={file}
            aria-label={label + " file"}
            type="file"
            hidden
            accept={types.join(",")}
            onChange={(e) => {
              const image = e.target.files?.[0];
              e.target.value = "";
              if (image) void choose(image);
            }}
          />
          <div className="inline">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => file.current?.click()}
            >
              {busy && !photo && !remove ? "Loading…" : version ? "Change" : "Upload"}
            </button>
            {profile &&
              identities
                .filter((i) => i.hasPicture && ["google", "discord"].includes(i.provider))
                .map((i) => (
                  <button
                    type="button"
                    key={i.provider}
                    className="link"
                    disabled={busy}
                    onClick={() => void choose(i.provider)}
                  >
                    Use {providerNames[i.provider]} photo
                  </button>
                ))}
            {version && (
              <button
                className="link"
                type="button"
                disabled={busy}
                onClick={() => {
                  setError("");
                  setRemove(true);
                }}
              >
                Remove
              </button>
            )}
          </div>
        </div>
      </div>
      {photo || remove ? (
        <Modal
          title={(remove ? "Remove " : "Adjust ") + label.toLowerCase() + (remove ? "?" : "")}
          close={() => {
            if (!busy) close();
          }}
        >
          <div className="stack picture-controls">
            {photo ? (
              <Crop image={photo} owner={owner} busy={busy} save={save} close={close} />
            ) : (
              <div className="inline">
                <button type="button" className="secondary" disabled={busy} onClick={close}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  onClick={() => void save()}
                >
                  {busy ? "Removing…" : "Remove " + label.toLowerCase()}
                </button>
              </div>
            )}
            <Problem text={error} />
          </div>
        </Modal>
      ) : (
        <Problem text={error} />
      )}
    </>
  );
}

function Crop({
  image,
  owner,
  busy,
  save,
  close,
}: {
  image: ImageBitmap;
  owner: Owner;
  busy: boolean;
  save: (canvas: HTMLCanvasElement) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(1);
  const [x, setX] = useState(0.5),
    [y, setY] = useState(0.5);
  const edge = Math.min(image.width, image.height) / zoom;
  const dx = image.width - edge,
    dy = image.height - edge;
  const drag = useRef({ left: 0, top: 0, x: 0, y: 0 });
  useEffect(() => {
    const ctx = ref.current!.getContext("2d")!;
    ctx.clearRect(0, 0, 512, 512);
    ctx.save();
    if (owner.kind === "player") {
      // Never upload corners hidden by the circular preview.
      ctx.beginPath();
      ctx.arc(256, 256, 256, 0, Math.PI * 2);
      ctx.clip();
    }
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, x * dx, y * dy, edge, edge, 0, 0, 512, 512);
    ctx.restore();
  }, [image, edge, x, y, dx, dy, owner.kind]);
  return (
    <>
      <canvas
        ref={ref}
        className={"picture-crop " + owner.kind}
        width={512}
        height={512}
        aria-label="Crop preview"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { left: event.clientX, top: event.clientY, x, y };
        }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const factor = edge / event.currentTarget.clientWidth;
          const start = drag.current;
          if (dx) setX(clamp(start.x + ((start.left - event.clientX) * factor) / dx));
          if (dy) setY(clamp(start.y + ((start.top - event.clientY) * factor) / dy));
        }}
      />
      <div>
        <label>
          Zoom
          <input
            type="range"
            min={1}
            max={4}
            step={0.01}
            value={zoom}
            onChange={(e) => setZoom(+e.target.value)}
          />
        </label>
        {dx > 0 && (
          <label>
            Horizontal
            <input
              type="range"
              min={0}
              max={1}
              step={0.001}
              value={x}
              onChange={(e) => setX(+e.target.value)}
            />
          </label>
        )}
        {dy > 0 && (
          <label>
            Vertical
            <input
              type="range"
              min={0}
              max={1}
              step={0.001}
              value={y}
              onChange={(e) => setY(+e.target.value)}
            />
          </label>
        )}
      </div>
      <p className="muted">
        {owner.kind === "player"
          ? "Visible on your rosters and messages."
          : "Shown on your team page, messages and public scrim listings."}{" "}
        Drag to reposition.
      </p>
      <div className="inline">
        <button className="secondary" type="button" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          className="primary"
          type="button"
          disabled={busy}
          onClick={() => save(ref.current!)}
        >
          {busy ? "Saving…" : owner.kind === "player" ? "Save picture" : "Save logo"}
        </button>
      </div>
    </>
  );
}
