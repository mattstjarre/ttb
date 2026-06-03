"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { prepareImage } from "../lib/image";
import { verifyApplication } from "../lib/api";
import { StatusBadge } from "../components/Results";
import Gate from "../components/Gate";
import type { PreparedImage, Status, VerifyResult } from "../lib/types";

type ItemState = "queued" | "reading" | "verifying" | "done" | "error";
interface Item {
  id: number;
  fileName: string;
  previewUrl?: string;
  state: ItemState;
  result?: VerifyResult;
  error?: string;
}

const CONCURRENCY = 3; // gentle on the Bedrock rate quota

const STATUS_RANK: Record<string, number> = { unreadable: 0, fail: 0, warn: 1, pass: 2 };

export default function BatchPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const idRef = useRef(0);

  const done = items.filter((i) => i.state === "done" || i.state === "error").length;
  const flagged = items.filter((i) => i.result && i.result.overall !== "pass").length;
  const cleared = items.filter((i) => i.result?.overall === "pass").length;
  const needsReview = items.filter((i) => (i.result && i.result.overall !== "pass") || i.state === "error").length;

  function patch(id: number, patch: Partial<Item>) {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    const fresh: Item[] = Array.from(files).map((f) => ({
      id: idRef.current++,
      fileName: f.name,
      state: "queued" as ItemState,
    }));
    setItems((prev) => [...prev, ...fresh]);
    setRunning(true);

    const fileList = Array.from(files);
    let cursor = 0;
    async function worker() {
      while (cursor < fileList.length) {
        const i = cursor++;
        const item = fresh[i];
        const file = fileList[i];
        try {
          patch(item.id, { state: "reading" });
          const img: PreparedImage = await prepareImage(file);
          patch(item.id, { state: "verifying", previewUrl: img.previewUrl });
          const result = await verifyApplication([{ base64: img.base64, mimeType: img.mimeType }], null);
          patch(item.id, { state: "done", result });
        } catch (e) {
          patch(item.id, { state: "error", error: e instanceof Error ? e.message : "Failed" });
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    setRunning(false);
  }

  function exportCsv() {
    const header = ["file", "overall", "issues", "failed_or_review_fields"];
    const rows = items
      .filter((i) => i.result)
      .map((i) => {
        const r = i.result!;
        const flaggedFields = r.fields.filter((f) => f.status !== "pass").map((f) => `${f.label} (${f.status})`);
        return [i.fileName, r.overall, String(flaggedFields.length), flaggedFields.join("; ")];
      });
    const csv = [header, ...rows]
      .map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ttb-batch-results.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const sorted = [...items].sort((a, b) => {
    const ra = a.result ? STATUS_RANK[a.result.overall] : -1; // unfinished/flagged first
    const rb = b.result ? STATUS_RANK[b.result.overall] : -1;
    return ra - rb || a.id - b.id;
  });

  return (
    <Gate>
    <div className="container">
      <div className="page-intro">
        <h1>Batch triage</h1>
        <p>
          Screen a stack of labels against TTB labeling requirements. Clean labels are cleared
          automatically; the ones that need a human rise to the top so you can work the exceptions.
        </p>
      </div>

      <div className="banner-note">
        Batch screens each label against <b>federal labeling requirements</b> (warning, required
        elements). To match a single label against a specific application&rsquo;s claimed values, use{" "}
        <Link href="/">Review an application</Link>.
      </div>

      <div className="toolbar">
        <button className="btn btn-primary" onClick={() => inputRef.current?.click()} disabled={running} type="button">
          {running ? "Processing…" : "Upload labels"}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*,application/pdf"
          multiple
          hidden
          onChange={(e) => onFiles(e.target.files)}
        />
        <button className="btn btn-outline btn-sm" onClick={exportCsv} disabled={!items.some((i) => i.result)} type="button">
          Export CSV
        </button>
        <span className="spacer" />
        {items.length > 0 && (
          <span style={{ fontSize: "0.9rem", color: "var(--ink-muted)" }}>
            {done}/{items.length} done · <b style={{ color: flagged ? "var(--error)" : "var(--success)" }}>{flagged} flagged</b>
          </span>
        )}
      </div>

      {items.length > 0 && (
        <div className="progress" style={{ marginBottom: 18 }} aria-hidden>
          <i style={{ width: `${(done / items.length) * 100}%` }} />
        </div>
      )}

      {done > 0 && (
        <div className="triage">
          <div className="t-stat t-clear">
            <b>{cleared}</b>
            <span>cleared</span>
          </div>
          <div className="t-stat t-review">
            <b>{needsReview}</b>
            <span>need review</span>
          </div>
          <div className="t-stat">
            <b>{done}/{items.length}</b>
            <span>processed</span>
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <div className="card">
          <div className="loading" style={{ color: "var(--ink-muted)" }}>
            <div style={{ fontSize: "2.4rem" }} aria-hidden>🗂️</div>
            <div>No labels yet. Upload a set to begin.</div>
          </div>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="batch">
            <thead>
              <tr>
                <th style={{ width: 56 }}></th>
                <th>Label</th>
                <th style={{ width: 130 }}>Result</th>
                <th style={{ width: 90 }}>Issues</th>
                <th>Flagged items</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((it) => {
                const r = it.result;
                const flaggedFields = r ? r.fields.filter((f) => f.status !== "pass") : [];
                return (
                  <tr key={it.id}>
                    <td>
                      {it.previewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className="thumb" src={it.previewUrl} alt="" />
                      ) : (
                        <span aria-hidden>🏷️</span>
                      )}
                    </td>
                    <td>{it.fileName}</td>
                    <td>
                      {r ? (
                        <StatusBadge status={r.overall} />
                      ) : it.state === "error" ? (
                        <span className="badge fail"><span className="dot" />Error</span>
                      ) : (
                        <span style={{ color: "var(--ink-muted)", fontSize: "0.85rem" }}>
                          {it.state === "reading" ? "Reading…" : it.state === "verifying" ? "Verifying…" : "Queued"}
                        </span>
                      )}
                    </td>
                    <td>{r ? flaggedFields.length : it.error ? "—" : ""}</td>
                    <td style={{ fontSize: "0.85rem", color: "var(--ink-muted)" }}>
                      {it.error
                        ? it.error
                        : flaggedFields.map((f) => f.label).join(", ") || (r ? "None" : "")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
    </Gate>
  );
}
