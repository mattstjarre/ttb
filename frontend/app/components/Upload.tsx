"use client";

import { useCallback, useRef, useState } from "react";
import { prepareImage } from "../lib/image";
import type { PreparedImage } from "../lib/types";

export default function Upload({
  image,
  onImage,
  onError,
}: {
  image: PreparedImage | null;
  onImage: (img: PreparedImage | null) => void;
  onError: (msg: string) => void;
}) {
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      setBusy(true);
      onError("");
      try {
        onImage(await prepareImage(file));
      } catch (e) {
        onError(e instanceof Error ? e.message : "Could not read that file.");
        onImage(null);
      } finally {
        setBusy(false);
      }
    },
    [onImage, onError]
  );

  if (image) {
    return (
      <div className="preview">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={image.previewUrl} alt="Label preview" />
        <button className="change" onClick={() => onImage(null)} type="button">
          Replace
        </button>
      </div>
    );
  }

  return (
    <div
      className={`dropzone${drag ? " drag" : ""}`}
      role="button"
      tabIndex={0}
      onClick={() => inputRef.current?.click()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        handleFile(e.dataTransfer.files?.[0]);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*,application/pdf"
        hidden
        onChange={(e) => handleFile(e.target.files?.[0])}
      />
      <div className="icon" aria-hidden>
        {busy ? "⏳" : "🏷️"}
      </div>
      <div className="big">{busy ? "Reading file…" : "Drop a label here, or click to choose"}</div>
      <div className="sub">JPG, PNG, WEBP, or a single-page PDF</div>
    </div>
  );
}
